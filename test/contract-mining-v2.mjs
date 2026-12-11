// Pruebas de MonopolygonMiningV2: suministro de 21M, asignación de liquidez
// al owner, fondo de recompensas y un cobro con vale firmado.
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
import { compileMiningV2Contract } from "../scripts/contract-lib.mjs";
import { reportHashFor, signVoucher } from "../server/voucher.mjs";

const compiled = await compileMiningV2Contract();
const iface = new Interface(compiled.abi);
const coder = AbiCoder.defaultAbiCoder();
const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
const vm = await createEVM({ common });

const owner = createAddressFromString("0x1000000000000000000000000000000000000001");
const player = createAddressFromString("0x2000000000000000000000000000000000000002");
const signerKey = `0x${"44".repeat(32)}`;
const signer = new Wallet(signerKey);
const wrongSigner = new Wallet(`0x${"55".repeat(32)}`);

const TOTAL = parseEther("10000000");
const LIQUIDITY_BPS = 1000n;
const LIQUIDITY = parseEther("1000000");
const REWARDS = parseEther("9000000");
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
  totalSupply = TOTAL,
  liquidityBps = LIQUIDITY_BPS,
  liquidityWallet = owner,
  annualCap = ANNUAL_CAP,
  timestamp = 100,
} = {}) {
  const args = coder
    .encode(
      ["address", "uint256", "uint256", "address", "uint256", "uint256", "uint256"],
      [signer.address, totalSupply, liquidityBps, liquidityWallet.toString(), HALVING, FACTOR, annualCap]
    )
    .slice(2);
  return vm.runCall({
    caller: owner,
    block: blockAt(timestamp),
    data: hexToBytes(`0x${compiled.bytecode}${args}`),
    gasLimit: 20_000_000n,
    skipBalance: true,
  });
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

const deployed = await deploy();
assert.equal(deployed.execResult.exceptionError, undefined, "el despliegue revirtió");
const contract = deployed.createdAddress;
ok("Despliega MonopolygonMiningV2 con 10.000.000 de suministro");

assert.equal(await call(contract, "totalSupply"), TOTAL);
assert.equal(await call(contract, "balanceOf", [owner.toString()]), LIQUIDITY);
assert.equal(await call(contract, "balanceOf", [contract.toString()]), REWARDS);
assert.equal(await call(contract, "rewardPool"), REWARDS);
assert.equal(await call(contract, "liquidityAllocation"), LIQUIDITY);
assert.equal(await call(contract, "liquidityBps"), LIQUIDITY_BPS);
assert.equal(await call(contract, "maxRewardPerClaim"), parseEther("10000"));
assert.equal(await call(contract, "annualMintCap"), ANNUAL_CAP);
ok("Reparte 1.000.000 MPOLY para liquidez y 9.000.000 para recompensas");

assert.equal(await call(contract, "name"), "monopolygon");
assert.equal(await call(contract, "symbol"), "mpoly");
assert.equal(await call(contract, "decimals"), 18n);
ok("Mantiene nombre, símbolo y decimales");

const units = { relay: 100, store: 0, uptime: 0, call: 0, reputation: 0 };
const reportHash = reportHashFor("v2", "1");
const deadline = 200;
const voucher = signVoucher(signerKey, {
  chainId: 1,
  contract: contract.toString(),
  user: player.toString(),
  reportHash,
  units,
  deadline,
});
assert.equal(verifyMessage(getBytes(voucher.digest), voucher.signature), signer.address);
assert.equal(
  await call(contract, "voucherDigest", [
    player.toString(),
    reportHash,
    units.relay,
    units.store,
    units.uptime,
    units.call,
    units.reputation,
    deadline,
  ]),
  voucher.digest
);
ok("El vale firmado coincide con voucherDigest() de V2");

const expectedReward = parseEther("0.5");
assert.equal(await call(contract, "rewardFor", [100, 0, 0, 0, 0]), expectedReward);
await call(
  contract,
  "claimMiningReward",
  [
    reportHash,
    units.relay,
    units.store,
    units.uptime,
    units.call,
    units.reputation,
    deadline,
    voucher.signature,
  ],
  { from: player }
);
assert.equal(await call(contract, "balanceOf", [player.toString()]), expectedReward);
assert.equal(await call(contract, "rewardPool"), REWARDS - expectedReward);
assert.equal(await call(contract, "balanceOf", [owner.toString()]), LIQUIDITY);
ok("Un cobro válido paga del fondo y no toca la asignación de liquidez");

const wrong = signVoucher(wrongSigner.privateKey, {
  chainId: 1,
  contract: contract.toString(),
  user: player.toString(),
  reportHash: reportHashFor("v2-wrong", "1"),
  units,
  deadline: 300,
});
await expectRevert(
  contract,
  "claimMiningReward",
  [
    wrong.reportHash,
    units.relay,
    units.store,
    units.uptime,
    units.call,
    units.reputation,
    300,
    wrong.signature,
  ],
  { from: player, timestamp: 300 }
);
ok("Rechaza un vale firmado por otra clave");

await call(contract, "transfer", [player.toString(), parseEther("100000")]);
assert.equal(await call(contract, "balanceOf", [player.toString()]), expectedReward + parseEther("100000"));
ok("El owner puede mover la asignación de liquidez para crear el pool");

const tooMuch = await deploy({ totalSupply: parseEther("21000001") });
assert.ok(tooMuch.execResult.exceptionError, "debería rechazar más de 21M");
const tooMuchLiquidity = await deploy({ liquidityBps: 5001n });
assert.ok(tooMuchLiquidity.execResult.exceptionError, "debería rechazar liquidez > 50%");
const zeroWallet = await deploy({ liquidityWallet: createZeroAddress() });
assert.ok(zeroWallet.execResult.exceptionError, "debería rechazar wallet cero");
const capTooHigh = await deploy({ annualCap: parseEther("19000000") });
assert.ok(capTooHigh.execResult.exceptionError, "debería rechazar tope anual > fondo");
ok("Rechaza suministro, liquidez, wallet y tope anual fuera de rango");

console.log("\n✅ MonopolygonMiningV2 verificado en la EVM local");
