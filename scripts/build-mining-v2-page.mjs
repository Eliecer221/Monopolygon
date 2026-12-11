// Genera lanzar.html para MonopolygonMiningV2: 21M de suministro y una
// asignación de liquidez para la wallet que despliega.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet, formatEther, parseEther } from "ethers";
import { ADMIN_EMAIL } from "../js/mundos.js";
import { loadEnv } from "../server/load-env.mjs";
import { compileMiningV2Contract } from "./contract-lib.mjs";

loadEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templatePath = path.join(root, "scripts", "mining-v2-launch-template.html");
const outputPath = path.join(root, "lanzar.html");

const signerKey = String(process.env.REPORT_SIGNER_KEY || "").trim();
const signerAddress = signerKey
  ? new Wallet(signerKey).address
  : String(process.env.REPORT_SIGNER_ADDRESS || "").trim();
if (!signerAddress) throw new Error("Falta REPORT_SIGNER_KEY o REPORT_SIGNER_ADDRESS en .env");

const totalSupplyTokens = String(process.env.TOTAL_SUPPLY || "21000000");
const liquidityBps = Number.parseInt(process.env.LIQUIDITY_BPS || "1000", 10);
const halvingDays = Number.parseInt(process.env.HALVING_DAYS || "365", 10);
const rewardFactor = BigInt(process.env.REWARD_FACTOR || "1000000000000000");
const annualCapTokens = String(process.env.ANNUAL_MINT_CAP || "2100000");

if (!Number.isInteger(liquidityBps) || liquidityBps < 0 || liquidityBps > 5000) {
  throw new Error("LIQUIDITY_BPS debe estar entre 0 y 5000");
}
if (!Number.isFinite(halvingDays) || halvingDays <= 0) throw new Error("HALVING_DAYS inválido");

const totalWei = parseEther(totalSupplyTokens);
const liquidityWei = (totalWei * BigInt(liquidityBps)) / 10000n;
const rewardWei = totalWei - liquidityWei;
const annualCapWei = parseEther(annualCapTokens);
if (annualCapWei > rewardWei) throw new Error("ANNUAL_MINT_CAP no puede superar el fondo de recompensas");

const compiled = await compileMiningV2Contract();
const template = await fs.readFile(templatePath, "utf8");
const human = (value) => Number(value).toLocaleString("es");

const html = template
  .replaceAll("__BYTECODE__", `0x${compiled.bytecode}`)
  .replaceAll("__REPORT_SIGNER__", signerAddress)
  .replaceAll("__TOTAL_SUPPLY_WEI__", totalSupplyTokens)
  .replaceAll("__TOTAL_SUPPLY__", human(totalSupplyTokens))
  .replaceAll("__LIQUIDITY_BPS__", String(liquidityBps))
  .replaceAll("__LIQUIDITY_BPS_LABEL__", `${liquidityBps / 100}%`)
  .replaceAll("__LIQUIDITY_AMOUNT__", human(Number(liquidityWei) / 1e18))
  .replaceAll("__REWARD_POOL__", human(Number(rewardWei) / 1e18))
  .replaceAll("__HALVING_DAYS__", String(halvingDays))
  .replaceAll("__HALVING_SECONDS__", String(BigInt(halvingDays) * 86400n))
  .replaceAll("__REWARD_FACTOR__", formatEther(rewardFactor))
  .replaceAll("__REWARD_FACTOR_WEI__", rewardFactor.toString())
  .replaceAll("__ANNUAL_CAP__", human(annualCapTokens))
  .replaceAll("__ANNUAL_CAP_WEI__", annualCapTokens)
  .replaceAll("__BYTECODE_SIZE__", String(compiled.deployedBytecode.length / 2))
  .replaceAll("__SOLC_VERSION__", compiled.solcVersion)
  .replaceAll("__ADMIN_EMAIL__", ADMIN_EMAIL);

await fs.writeFile(outputPath, html);
console.log("✓ lanzar.html generado para MonopolygonMiningV2");
console.log(`  Firmante: ${signerAddress}`);
console.log(`  Suministro: ${human(totalSupplyTokens)} MPOLY`);
console.log(`  Liquidez: ${human(Number(liquidityWei) / 1e18)} MPOLY (${liquidityBps / 100}%)`);
console.log(`  Fondo: ${human(Number(rewardWei) / 1e18)} MPOLY`);
console.log(`  Tope anual: ${human(annualCapTokens)} MPOLY`);
