// Compilación y despliegue de Monopolygon.sol. Lo usan las pruebas y el
// comando `npm run contract:deploy`; nunca se ejecuta desde el navegador.

import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import solc from "solc";
import { ContractFactory, JsonRpcProvider, Wallet, parseEther } from "ethers";
import { ADMIN_EMAIL } from "../js/mundos.js";

export const CONTRACT_FILE = fileURLToPath(new URL("../contracts/Monopolygon.sol", import.meta.url));
export const MINING_CONTRACT_FILE = fileURLToPath(
  new URL("../contracts/MonopolygonMining.sol", import.meta.url)
);
export const MINING_V2_CONTRACT_FILE = fileURLToPath(
  new URL("../contracts/MonopolygonMiningV2.sol", import.meta.url)
);
export const LIQUIDITY_LOCK_FILE = fileURLToPath(
  new URL("../contracts/LiquidityLock.sol", import.meta.url)
);

async function compileSolidity(file, contractName, { evmVersion } = {}) {
  const source = await fs.readFile(file, "utf8");
  const input = {
    language: "Solidity",
    sources: { [contractName]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      ...(evmVersion ? { evmVersion } : {}),
      outputSelection: {
        "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] },
      },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter((entry) => entry.severity === "error");
  if (errors.length) throw new Error(errors.map((entry) => entry.formattedMessage).join("\n"));
  const contract = output.contracts[contractName][contractName];
  return {
    source,
    abi: contract.abi,
    bytecode: contract.evm.bytecode.object,
    deployedBytecode: contract.evm.deployedBytecode.object,
    warnings: (output.errors || []).filter((entry) => entry.severity === "warning"),
    solcVersion: solc.version(),
  };
}

export async function compileContract(options = {}) {
  return compileSolidity(CONTRACT_FILE, "Monopolygon", options);
}

export async function compileMiningContract(options = {}) {
  return compileSolidity(MINING_CONTRACT_FILE, "MonopolygonMining", options);
}

export async function compileMiningV2Contract(options = {}) {
  return compileSolidity(MINING_V2_CONTRACT_FILE, "MonopolygonMiningV2", options);
}

export async function compileLiquidityLock(options = {}) {
  return compileSolidity(LIQUIDITY_LOCK_FILE, "LiquidityLock", options);
}

const PRIVATE_KEY_RE = /^0x[0-9a-fA-F]{64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function parseDeployConfig(env = process.env) {
  const rpcUrl = String(env.MPOLY_RPC_URL || "").trim();
  const privateKey = String(env.MPOLY_PRIVATE_KEY || "").trim();
  const initialSupply = String(env.MPOLY_INITIAL_SUPPLY || "0").trim();
  const adminEmail = String(env.MPOLY_ADMIN_EMAIL || ADMIN_EMAIL).trim().toLowerCase();
  const output = String(env.MPOLY_DEPLOYMENT_OUT || "contracts/deployment.json").trim();

  const problems = [];
  if (!/^https?:\/\//.test(rpcUrl)) problems.push("MPOLY_RPC_URL debe ser una URL http(s)");
  if (!PRIVATE_KEY_RE.test(privateKey)) problems.push("MPOLY_PRIVATE_KEY debe ser una clave 0x + 64 hex");
  if (!/^\d+(\.\d+)?$/.test(initialSupply)) problems.push("MPOLY_INITIAL_SUPPLY debe ser un número");
  if (!EMAIL_RE.test(adminEmail)) problems.push("MPOLY_ADMIN_EMAIL no es un correo válido");
  if (problems.length) throw new Error(problems.join("; "));

  return { rpcUrl, privateKey, initialSupply, adminEmail, output };
}

export async function deployContract({
  rpcUrl,
  privateKey,
  initialSupply = "0",
  adminEmail = ADMIN_EMAIL,
  abi,
  bytecode,
  provider = null,
}) {
  if (!abi || !bytecode) {
    const compiled = await compileContract();
    abi = compiled.abi;
    bytecode = compiled.bytecode;
  }
  const connection = provider || new JsonRpcProvider(rpcUrl);
  const wallet = new Wallet(privateKey, connection);
  const factory = new ContractFactory(abi, bytecode, wallet);
  const contract = await factory.deploy(parseEther(initialSupply));
  const transaction = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  let adminEmailTx = null;
  if (adminEmail.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    const update = await contract.setAdminEmail(adminEmail);
    await update.wait();
    adminEmailTx = update.hash;
  }

  return {
    address,
    chainId: Number((await connection.getNetwork()).chainId),
    transactionHash: transaction?.hash || null,
    adminEmail,
    adminEmailTx,
    deployer: wallet.address,
    initialSupply,
    deployedAt: new Date().toISOString(),
  };
}
