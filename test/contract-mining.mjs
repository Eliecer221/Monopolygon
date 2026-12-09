// Pruebas de MonopolygonMining: vales firmados, anti-replay, halving, topes,
// cooldown, pausa y propiedad. Todo en una EVM local, sin red externa.
import assert from "node:assert/strict";
import { AbiCoder, Interface, Wallet, getBytes, parseEther, verifyMessage } from "ethers";
import { createEVM } from "@ethereumjs/evm";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import {
  bytesToHex,
  createAddressFromString,
  createZeroAddress,
  hexToBytes,
} from "@ethereumjs/util";
import { compileMiningContract } from "../scripts/contract-lib.mjs";
import { reportHashFor, signVoucher, voucherDigest } from "../server/voucher.mjs";

const compiled = await compileMiningContract();
const iface = new Interface(compiled.abi);
const coder = AbiCoder.defaultAbiCoder();
const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
const vm = await createEVM({ common });

const owner = createAddressFromString("0x1000000000000000000000000000000000000001");
const player = createAddressFromString("0x2000000000000000000000000000000000000002");
const signerKey = `0x${"11".repeat(32)}`;
const signer = new Wallet(signerKey);
const wrongSigner = new Wallet(`0x${"22".repeat(32)}`);

const INITIAL = parseEther("1000000");
const HALVING = 365n * 24n * 60n * 60n;
const FACTOR = 10n ** 15n;
const ANNUAL_CAP = parseEther("1000000");

function blockAt(timestamp) {
  return {
    header: {
      number: 1n,
      coinbase: createZeroAddress(),
      timestamp: BigInt(timestamp),
      difficulty: 0n,
      prevRandao: new Uint8Array(32),
      gasLimit: 30_000_000n,
      baseFeePerGas: undefined,
      slotNumber: 0n,
      getBlobGasPrice: () => undefined,
    },
  };
}

async function deploy({
  from = owner,
  reportSigner = signer.address,
  initialSupply = INITIAL,
  halvingInterval = HALVING,
  rewardFactor = FACTOR,
  annualCap = ANNUAL_CAP,
  timestamp = 100,
} = {}) {
  const args = coder
    .encode(
      ["address", "uint256", "uint256", "uint256", "uint256"],
      [reportSigner, initialSupply, halvingInterval, rewardFactor, annualCap]
    )
    .slice(2);
  const result = await vm.runCall({
    caller: from,
    block: blockAt(timestamp),
    data: hexToBytes(`0x${compiled.bytecode}${args}`),
    gasLimit: 20_000_000n,
    skipBalance: true,
  });
  assert.equal(result.execResult.exceptionError, undefined, "el despliegue revirtió");
  return result.createdAddress;
}

async function call(address, name, args = [], { from = owner, timestamp = 100 } = {}) {
  const data = iface.encodeFunctionData(name, args);
  const result = await vm.runCall({
    caller: from,
    block: blockAt(timestamp),
    to: address,
    data: hexToBytes(data),
    gasLimit: 10_000_000n,
    skipBalance: true,
  });
  if (result.execResult.exceptionError) {
    throw new Error(`${name}: ${result.execResult.exceptionError.error}`);
  }
  const decoded = iface.decodeFunctionResult(name, bytesToHex(result.execResult.returnValue));
  return decoded.length === 1 ? decoded[0] : decoded;
}

async function expectRevert(address, name, args = [], options = {}) {
  await assert.rejects(() => call(address, name, args, options), /revert|invalid opcode/);
}

function ok(name) {
  console.log(`✓ ${name}`);
}

function voucherFor(contract, user, units, deadline, key = signerKey) {
  const reportHash = reportHashFor("monopolygon", `${Date.now()}-${Math.random()}`);
  const params = {
    chainId: 1,
    contract: contract.toString(),
    user: user.toString(),
    reportHash,
    units,
    deadline,
  };
  return { reportHash, ...signVoucher(key, params) };
}

function claimArgs(voucher) {
  return [
    voucher.reportHash,
    voucher.units.relay,
    voucher.units.store,
    voucher.units.uptime,
    voucher.units.call,
    voucher.units.reputation,
    voucher.deadline,
    voucher.signature,
  ];
}

const contract = await deploy();
ok("Despliega MonopolygonMining en la EVM local");

assert.equal(await call(contract, "name"), "monopolygon");
assert.equal(await call(contract, "symbol"), "mpoly");
assert.equal(await call(contract, "decimals"), 18n);
assert.equal(await call(contract, "totalSupply"), INITIAL);
assert.equal(await call(contract, "rewardPool"), INITIAL);
assert.equal(await call(contract, "owner"), owner.toString());
assert.equal(await call(contract, "reportSigner"), signer.address);
assert.equal(await call(contract, "paused"), false);
assert.equal(await call(contract, "annualMintCap"), ANNUAL_CAP);
assert.equal(await call(contract, "halvingInterval"), HALVING);
assert.equal(await call(contract, "rewardFactor"), FACTOR);
ok("Lee nombre, símbolo, decimales, fondo, dueño, firmante, pausa, tope y halving");

const units = { relay: 100, store: 0, uptime: 0, call: 0, reputation: 0 };
const expectedReward = parseEther("0.5"); // 100 * 5 * 1e15
assert.equal(await call(contract, "scoreOf", [100, 0, 0, 0, 0]), 500n);
assert.equal(await call(contract, "rewardFor", [100, 0, 0, 0, 0]), expectedReward);
ok("rewardFor paga 0,5 MPOLY por 100 unidades relay con factor 1e15");

const voucher = voucherFor(contract, player, units, 200);
assert.equal(verifyMessage(getBytes(voucher.digest), voucher.signature), signer.address);
const onChainDigest = await call(contract, "voucherDigest", [
  player.toString(),
  voucher.reportHash,
  units.relay,
  units.store,
  units.uptime,
  units.call,
  units.reputation,
  200,
]);
assert.equal(onChainDigest, voucher.digest);
ok("El digest del backend coincide con voucherDigest() y verifyMessage devuelve el firmante");

await call(contract, "claimMiningReward", claimArgs(voucher), { from: player, timestamp: 100 });
assert.equal(await call(contract, "balanceOf", [player.toString()]), expectedReward);
assert.equal(await call(contract, "rewardPool"), INITIAL - expectedReward);
assert.equal(await call(contract, "usedReports", [voucher.reportHash]), true);
ok("Un vale válido paga desde el fondo y marca el informe como usado");

await expectRevert(contract, "claimMiningReward", claimArgs(voucher), {
  from: player,
  timestamp: 200,
});
ok("El mismo reportHash no se puede cobrar dos veces");

const cooldownVoucher = voucherFor(contract, player, units, 300);
await expectRevert(contract, "claimMiningReward", claimArgs(cooldownVoucher), {
  from: player,
  timestamp: 120,
});
await call(contract, "claimMiningReward", claimArgs(cooldownVoucher), {
  from: player,
  timestamp: 161,
});
ok("El cooldown de 60 segundos impide cobrar dos veces seguidas");

const wrong = voucherFor(contract, player, units, 400, wrongSigner.privateKey);
await expectRevert(contract, "claimMiningReward", claimArgs(wrong), {
  from: player,
  timestamp: 400,
});
ok("Un vale firmado por otra clave se rechaza");

const expired = voucherFor(contract, player, units, 150);
await expectRevert(contract, "claimMiningReward", claimArgs(expired), {
  from: player,
  timestamp: 200,
});
ok("Un vale caducado se rechaza");

const halvingContract = await deploy({ halvingInterval: 100n, timestamp: 100 });
assert.equal(await call(halvingContract, "rewardFor", [100, 0, 0, 0, 0], { timestamp: 100 }), parseEther("0.5"));
assert.equal(await call(halvingContract, "rewardFor", [100, 0, 0, 0, 0], { timestamp: 200 }), parseEther("0.25"));
assert.equal(await call(halvingContract, "rewardFor", [100, 0, 0, 0, 0], { timestamp: 300 }), parseEther("0.125"));
ok("El halving reduce la recompensa por intervalos");

const capContract = await deploy({ annualCap: parseEther("0.6"), timestamp: 100 });
const first = voucherFor(capContract, player, units, 200);
await call(capContract, "claimMiningReward", claimArgs(first), { from: player, timestamp: 100 });
assert.equal(await call(capContract, "balanceOf", [player.toString()]), parseEther("0.5"));
assert.equal(await call(capContract, "remainingAnnualCap", [], { timestamp: 100 }), parseEther("0.1"));
const second = voucherFor(capContract, player, units, 300);
await call(capContract, "claimMiningReward", claimArgs(second), { from: player, timestamp: 200 });
assert.equal(await call(capContract, "balanceOf", [player.toString()]), parseEther("0.6"));
assert.equal(await call(capContract, "remainingAnnualCap", [], { timestamp: 200 }), 0n);
ok("El tope anual recorta la recompensa y luego deja de pagar");

const limitsContract = await deploy({ timestamp: 100 });
await call(limitsContract, "setClaimLimits", [parseEther("0.3"), 0], { timestamp: 100 });
assert.equal(
  await call(limitsContract, "rewardFor", [100, 0, 0, 0, 0], { timestamp: 100 }),
  parseEther("0.3")
);
ok("El dueño puede limitar la recompensa por cobro");

await call(contract, "setPaused", [true], { timestamp: 500 });
const pausedVoucher = voucherFor(contract, player, units, 600);
await expectRevert(contract, "claimMiningReward", claimArgs(pausedVoucher), {
  from: player,
  timestamp: 500,
});
await call(contract, "setPaused", [false], { timestamp: 501 });
await call(contract, "claimMiningReward", claimArgs(pausedVoucher), {
  from: player,
  timestamp: 501,
});
ok("La pausa detiene los cobros y se puede levantar");

await call(contract, "transferOwnership", [player.toString()], { timestamp: 600 });
assert.equal(await call(contract, "owner"), player.toString());
await expectRevert(contract, "setPaused", [true], { timestamp: 600 });
await call(contract, "setPaused", [true], { from: player, timestamp: 601 });
ok("transferOwnership mueve el control y el dueño anterior pierde permisos");

console.log("\n✅ MonopolygonMining verificado de extremo a extremo en la EVM local");
