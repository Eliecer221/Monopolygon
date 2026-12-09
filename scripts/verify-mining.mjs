// Verifica un despliegue real de MonopolygonMining contra la red configurada.
// Lee el contrato, comprueba el firmante, firma un vale y simula el cobro con
// eth_call. No envía transacciones ni imprime claves.

import assert from "node:assert/strict";
import { Contract, JsonRpcProvider, Wallet, formatUnits, getBytes, verifyMessage } from "ethers";
import { loadEnv } from "../server/load-env.mjs";
import { voucherConfigFromEnv } from "../server/voucher.mjs";
import { reportHashFor, signVoucher } from "../server/voucher.mjs";
import { compileMiningV2Contract } from "./contract-lib.mjs";

loadEnv();

const config = voucherConfigFromEnv();
if (!config.configured) {
  console.error("✗ Falta MINING_CONTRACT o REPORT_SIGNER_KEY en el entorno/.env");
  process.exit(1);
}

const rpc = process.env.MPOLY_RPC_URL || process.env.RPC_URL || "https://polygon-bor-rpc.publicnode.com";
const provider = new JsonRpcProvider(rpc);
const compiled = await compileMiningV2Contract();
const contract = new Contract(config.contract, compiled.abi, provider);
const user = process.env.VERIFY_USER || "0x2000000000000000000000000000000000000002";

function ok(name) {
  console.log(`✓ ${name}`);
}

const network = await provider.getNetwork();
console.log(`Red: ${network.chainId} · ${rpc}`);
console.log(`Contrato: ${config.contract}`);
console.log(`Oráculo configurado: ${config.signer}`);

const [
  name,
  symbol,
  decimals,
  totalSupply,
  rewardPool,
  owner,
  reportSigner,
  paused,
  annualMintCap,
  halvingInterval,
  rewardFactor,
  maxRewardPerClaim,
  claimCooldown,
  liquidityAllocation,
  liquidityBps,
] = await Promise.all([
  contract.name(),
  contract.symbol(),
  contract.decimals(),
  contract.totalSupply(),
  contract.rewardPool(),
  contract.owner(),
  contract.reportSigner(),
  contract.paused(),
  contract.annualMintCap(),
  contract.halvingInterval(),
  contract.rewardFactor(),
  contract.maxRewardPerClaim(),
  contract.claimCooldown(),
  contract.liquidityAllocation(),
  contract.liquidityBps(),
]);
const ownerLiquidity = await contract.balanceOf(owner);

console.log(`  name: ${name}`);
console.log(`  symbol: ${symbol}`);
console.log(`  decimals: ${decimals}`);
console.log(`  totalSupply: ${formatUnits(totalSupply, decimals)}`);
console.log(`  rewardPool: ${formatUnits(rewardPool, decimals)}`);
console.log(`  owner: ${owner}`);
console.log(`  reportSigner: ${reportSigner}`);
console.log(`  paused: ${paused}`);
console.log(`  annualMintCap: ${formatUnits(annualMintCap, decimals)}`);
console.log(`  halvingInterval: ${halvingInterval}s`);
console.log(`  rewardFactor: ${formatUnits(rewardFactor, decimals)} por punto`);
console.log(`  maxRewardPerClaim: ${formatUnits(maxRewardPerClaim, decimals)}`);
console.log(`  claimCooldown: ${claimCooldown}s`);
console.log(`  liquidityAllocation: ${formatUnits(liquidityAllocation, decimals)}`);
console.log(`  liquidityBps: ${liquidityBps}`);
console.log(`  ownerLiquidityBalance: ${formatUnits(ownerLiquidity, decimals)}`);

assert.equal(Number(network.chainId), Number(config.chainId), "CHAIN_ID no coincide con la red");
assert.equal(reportSigner, config.signer, "reportSigner no coincide con la clave del servidor");
ok("La clave del servidor deriva a la dirección que el contrato acepta como firmante");
ok("Lee nombre, símbolo, decimales, suministro, fondo, owner, firmante, pausa, tope y liquidez");

const units = { relay: 1, store: 0, uptime: 0, call: 0, reputation: 0 };
const deadline = Math.floor(Date.now() / 1000) + 600;
const reportHash = reportHashFor("verify", `${Date.now()}`);
const voucher = signVoucher(config.signerKey, {
  chainId: Number(network.chainId),
  contract: config.contract,
  user,
  reportHash,
  units,
  deadline,
});

assert.equal(verifyMessage(getBytes(voucher.digest), voucher.signature), config.signer);
ok("verifyMessage recupera la dirección de reportSigner()");

const onChainDigest = await contract.voucherDigest(
  user,
  reportHash,
  units.relay,
  units.store,
  units.uptime,
  units.call,
  units.reputation,
  deadline
);
assert.equal(onChainDigest, voucher.digest);
ok("El digest del servidor coincide con voucherDigest() del contrato");

const reward = await contract.rewardFor(
  units.relay,
  units.store,
  units.uptime,
  units.call,
  units.reputation
);
console.log(`  rewardFor(1 punto relay): ${formatUnits(reward, decimals)} ${symbol}`);

if (reward > 0n) {
  const args = [
    reportHash,
    units.relay,
    units.store,
    units.uptime,
    units.call,
    units.reputation,
    deadline,
    voucher.signature,
  ];
  const accepted = await contract.claimMiningReward.staticCall(...args, { from: user });
  void accepted;
  ok("claimMiningReward.staticCall acepta el vale del servidor");

  const wrongKey = Wallet.createRandom();
  const wrong = signVoucher(wrongKey.privateKey, {
    chainId: Number(network.chainId),
    contract: config.contract,
    user,
    reportHash: reportHashFor("verify-wrong", `${Date.now()}`),
    units,
    deadline,
  });
  await assert.rejects(
    contract.claimMiningReward.staticCall(
      wrong.reportHash,
      units.relay,
      units.store,
      units.uptime,
      units.call,
      units.reputation,
      deadline,
      wrong.signature,
      { from: user }
    )
  );
  ok("claimMiningReward.staticCall rechaza un vale firmado por otra clave");
} else {
  console.log("⚠ rewardFor devuelve 0: el fondo o el tope anual no permiten simular el cobro ahora.");
}

console.log("\n✅ Verificación on-chain completada");
