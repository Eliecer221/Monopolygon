// Genera lanzar.html con el bytecode y los argumentos del constructor del
// contrato de minería. Se ejecuta con `npm run contract:page`.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbiCoder, Wallet, formatEther, parseEther } from "ethers";
import { ADMIN_EMAIL } from "../js/mundos.js";
import { loadEnv } from "../server/load-env.mjs";
import { compileMiningContract } from "./contract-lib.mjs";

loadEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templatePath = path.join(root, "scripts", "mining-launch-template.html");
const outputPath = path.join(root, "lanzar.html");

const signerKey = String(process.env.REPORT_SIGNER_KEY || "").trim();
const signerAddress = signerKey
  ? new Wallet(signerKey).address
  : String(process.env.REPORT_SIGNER_ADDRESS || "").trim();
if (!signerAddress) {
  throw new Error("Falta REPORT_SIGNER_KEY o REPORT_SIGNER_ADDRESS en .env");
}

const initialSupplyTokens = String(process.env.INITIAL_SUPPLY || "1000000");
const halvingDays = Number.parseInt(process.env.HALVING_DAYS || "365", 10);
const rewardFactor = BigInt(process.env.REWARD_FACTOR || "1000000000000000");
const annualCapTokens = String(process.env.ANNUAL_MINT_CAP || "1000000");
if (!Number.isFinite(halvingDays) || halvingDays <= 0) {
  throw new Error("HALVING_DAYS inválido");
}

const compiled = await compileMiningContract();
const args = AbiCoder.defaultAbiCoder()
  .encode(
    ["address", "uint256", "uint256", "uint256", "uint256"],
    [
      signerAddress,
      parseEther(initialSupplyTokens),
      BigInt(halvingDays) * 24n * 60n * 60n,
      rewardFactor,
      parseEther(annualCapTokens),
    ]
  )
  .slice(2);
const deployData = `0x${compiled.bytecode}${args}`;

const template = await fs.readFile(templatePath, "utf8");
const html = template
  .replaceAll("__DEPLOY_DATA__", deployData)
  .replaceAll("__REPORT_SIGNER__", signerAddress)
  .replaceAll("__INITIAL_SUPPLY__", Number(initialSupplyTokens).toLocaleString("es"))
  .replaceAll("__HALVING_DAYS__", String(halvingDays))
  .replaceAll("__REWARD_FACTOR__", `${formatEther(rewardFactor)} MPOLY`)
  .replaceAll("__ANNUAL_CAP__", Number(annualCapTokens).toLocaleString("es"))
  .replaceAll("__BYTECODE_SIZE__", String(compiled.deployedBytecode.length / 2))
  .replaceAll("__SOLC_VERSION__", compiled.solcVersion)
  .replaceAll("__ADMIN_EMAIL__", ADMIN_EMAIL);

await fs.writeFile(outputPath, html);
console.log(`✓ lanzar.html generado para monopolygon (mpoly)`);
console.log(`  Firmante: ${signerAddress}`);
console.log(`  Fondo inicial: ${initialSupplyTokens} MPOLY`);
console.log(`  Halving: ${halvingDays} días`);
console.log(`  Factor: ${formatEther(rewardFactor)} MPOLY por punto`);
console.log(`  Tope anual: ${annualCapTokens} MPOLY`);
