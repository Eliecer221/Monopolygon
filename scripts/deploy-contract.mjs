// Despliega Monopolygon en Polygon Amoy (o en la red que indique RPC_URL).
// Uso:
//   PRIVATE_KEY=0x... INITIAL_SUPPLY=1000000 npm run deploy:contract
// No guarda ni imprime la clave privada.
import fs from "node:fs/promises";
import path from "node:path";
import solc from "solc";
import { ethers } from "ethers";

const rpcUrl = process.env.RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com";
const privateKey = process.env.PRIVATE_KEY;
const initialSupply = process.env.INITIAL_SUPPLY || "0";
const outputFile = process.env.OUTPUT_FILE || "deployments/amoy.json";

if (!privateKey) {
  console.error("Falta PRIVATE_KEY. Usa una wallet de prueba con POL de faucet; nunca una clave de mainnet en el repositorio.");
  process.exit(1);
}

const source = await fs.readFile(new URL("../contracts/Monopolygon.sol", import.meta.url), "utf8");
const input = {
  language: "Solidity",
  sources: { "Monopolygon.sol": { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === "error");
if (errors.length) {
  console.error(errors.map((e) => e.formattedMessage).join("\n"));
  process.exit(1);
}
const { abi, evm } = output.contracts["Monopolygon.sol"].Monopolygon;

const provider = new ethers.JsonRpcProvider(rpcUrl);
const wallet = new ethers.Wallet(privateKey, provider);
const network = await provider.getNetwork();
console.log(`Red: ${network.name} (chainId ${network.chainId})`);
console.log(`Desplegando desde: ${wallet.address}`);

const factory = new ethers.ContractFactory(abi, evm.bytecode.object, wallet);
const contract = await factory.deploy(ethers.parseEther(initialSupply));
const tx = contract.deploymentTransaction();
console.log(`Transacción: ${tx.hash}`);
await contract.waitForDeployment();
const address = await contract.getAddress();

const deployment = {
  contract: "Monopolygon",
  address,
  transactionHash: tx.hash,
  chainId: Number(network.chainId),
  deployer: wallet.address,
  initialSupply,
  compiler: solc.version(),
  deployedAt: new Date().toISOString(),
};
await fs.mkdir(path.dirname(outputFile), { recursive: true });
await fs.writeFile(outputFile, JSON.stringify(deployment, null, 2) + "\n");
console.log(`Contrato: ${address}`);
console.log(`Guardado en: ${outputFile}`);
