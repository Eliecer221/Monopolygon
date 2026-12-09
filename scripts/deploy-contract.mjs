// Lanza el contrato $MPOLY en la red que indique MPOLY_RPC_URL.
//
//   MPOLY_RPC_URL="https://rpc-amoy.polygon.technology" \
//   MPOLY_PRIVATE_KEY="0x..." \
//   MPOLY_ADMIN_EMAIL="eliecerdepablos@gmail.com" \
//   npm run contract:deploy
//
// `--dry-run` compila y muestra el resumen sin enviar ninguna transacción.

import fs from "node:fs/promises";
import path from "node:path";
import { ADMIN_EMAIL } from "../js/mundos.js";
import { loadEnv } from "../server/load-env.mjs";
import { compileContract, deployContract, parseDeployConfig } from "./contract-lib.mjs";

loadEnv();

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const outFlag = args.find((arg) => arg.startsWith("--out="));
const outOverride = outFlag ? outFlag.slice("--out=".length) : "";

function fail(message) {
  console.error(`✗ ${message}`);
  process.exitCode = 1;
}

function summarize(compiled) {
  const functions = compiled.abi.filter((item) => item.type === "function").map((item) => item.name);
  const size = compiled.deployedBytecode.length / 2;
  console.log(`✓ Compila con solc ${compiled.solcVersion}`);
  console.log(`✓ Bytecode desplegable: ${size} bytes`);
  console.log(`✓ Funciones: ${functions.join(", ")}`);
  console.log(`✓ Correo de administración por defecto: ${ADMIN_EMAIL}`);
}

try {
  const compiled = await compileContract();

  if (dryRun) {
    summarize(compiled);
    console.log("\n✅ Dry-run correcto: no se envió ninguna transacción.");
    process.exit(0);
  }

  const config = parseDeployConfig();
  if (outOverride) config.output = outOverride;
  summarize(compiled);
  console.log(`\nDesplegando en ${config.rpcUrl} …`);
  const result = await deployContract({ ...config, ...compiled });
  const target = path.resolve(config.output);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(result, null, 2)}\n`);

  console.log(`\n✅ Contrato desplegado en ${result.address}`);
  console.log(`   Red: ${result.chainId}`);
  console.log(`   Transacción: ${result.transactionHash}`);
  console.log(`   Administrador: ${result.deployer}`);
  console.log(`   Correo admin: ${result.adminEmail}`);
  console.log(`   Metadatos: ${target}`);
  console.log("\nPara conectarlo a la web, define en el servidor:");
  console.log(`   MPOLY_CONTRACT_ADDRESS=${result.address}`);
  console.log(`   MPOLY_CHAIN_ID=${result.chainId}`);
  console.log("   MPOLY_EXPLORER_URL=https://amoy.polygonscan.com");
} catch (error) {
  fail(error.message);
}
