// Ejecuta el contrato en una EVM local para comprobar el minado, el 20% de la
// caja, el enfriamiento, el correo de administración y los permisos.
import assert from "node:assert/strict";
import { Interface, parseEther } from "ethers";
import { createEVM } from "@ethereumjs/evm";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import {
  bytesToHex,
  createAddressFromString,
  createZeroAddress,
  hexToBytes,
} from "@ethereumjs/util";
import { ADMIN_EMAIL, WORLDS, rewardFor } from "../js/mundos.js";
import { compileContract } from "../scripts/contract-lib.mjs";

const compiled = await compileContract();
const iface = new Interface(compiled.abi);
const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
const vm = await createEVM({ common });

const admin = createAddressFromString("0x1000000000000000000000000000000000000001");
const player = createAddressFromString("0x2000000000000000000000000000000000000002");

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

async function deploy({ from = admin, initialSupply = 0n, timestamp = 100 } = {}) {
  const args = initialSupply.toString(16).padStart(64, "0");
  const result = await vm.runCall({
    caller: from,
    block: blockAt(timestamp),
    data: hexToBytes(`0x${compiled.bytecode}${args}`),
    gasLimit: 10_000_000n,
    skipBalance: true,
  });
  assert.equal(result.execResult.exceptionError, undefined, "el despliegue revirtió");
  return result.createdAddress;
}

async function call(address, name, args = [], { from = admin, timestamp = 100 } = {}) {
  const data = iface.encodeFunctionData(name, args);
  const result = await vm.runCall({
    caller: from,
    block: blockAt(timestamp),
    to: address,
    data: hexToBytes(data),
    gasLimit: 5_000_000n,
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

const contract = await deploy();
ok("Despliega el contrato en la EVM local");

assert.equal(await call(contract, "adminEmail"), ADMIN_EMAIL);
assert.equal(await call(contract, "admin"), admin.toString());
ok(`El contrato arranca con el correo de administración ${ADMIN_EMAIL}`);

const preview = await call(contract, "miningPreview", [5]);
assert.deepEqual(preview.map(String), [parseEther("40"), parseEther("8"), parseEther("32")].map(String));
await expectRevert(contract, "miningPreview", [99]);
ok("Ciudadela Satoshi previsualiza 40 mpg: 32 al jugador y 8 a la caja");

for (const [index, world] of WORLDS.entries()) {
  const onChain = await call(contract, "miningPreview", [index]);
  const web = rewardFor(world.id);
  assert.equal(onChain[0], parseEther(String(web.gross)), `${world.id}: bruto distinto`);
  assert.equal(onChain[1], parseEther(String(web.fee)), `${world.id}: caja distinta`);
  assert.equal(onChain[2], parseEther(String(web.net)), `${world.id}: neto distinto`);
}
ok("Los seis mundos pagan exactamente lo mismo que js/mundos.js");

assert.equal(await call(contract, "cooldownLeft", [player.toString()]), 0n);
const mined = await call(contract, "claimMining", [5], { from: player });
assert.deepEqual(mined.map(String), [parseEther("32"), parseEther("8")].map(String));
assert.equal(await call(contract, "balanceOf", [player.toString()]), parseEther("32"));
assert.equal(await call(contract, "balanceOf", [contract.toString()]), parseEther("8"));
assert.equal(await call(contract, "adminBox"), parseEther("8"));
ok("Minar paga 32 mpg al jugador y retiene 8 mpg en la caja del contrato");

assert.equal(await call(contract, "cooldownLeft", [player.toString()]), 60n);
await expectRevert(contract, "claimMining", [5], { from: player, timestamp: 110 });
await call(contract, "claimMining", [5], { from: player, timestamp: 160 });
assert.equal(await call(contract, "balanceOf", [player.toString()]), parseEther("64"));
assert.equal(await call(contract, "adminBox"), parseEther("16"));
ok("El enfriamiento de 60 segundos se respeta y luego permite volver a minar");

const withdrawn = await call(contract, "withdrawAdminBox", [], { timestamp: 161 });
assert.equal(withdrawn, parseEther("16"));
assert.equal(await call(contract, "balanceOf", [admin.toString()]), parseEther("16"));
assert.equal(await call(contract, "balanceOf", [contract.toString()]), 0n);
assert.equal(await call(contract, "adminBox"), 0n);
ok("Administración retira la caja acumulada del contrato");

await expectRevert(contract, "setAdminEmail", ["otro@ejemplo.com"], { from: player });
await expectRevert(contract, "setAdminEmail", ["sin-arroba"], { timestamp: 162 });
await call(contract, "setAdminEmail", ["admin@monopolygon.test"], { timestamp: 162 });
assert.equal(await call(contract, "adminEmail"), "admin@monopolygon.test");
ok("Solo administración cambia el correo y se exige un correo válido");

await call(contract, "setWorldMultiplier", [0, 5_000], { timestamp: 163 });
const changed = await call(contract, "miningPreview", [0], { timestamp: 163 });
assert.equal(changed[0], parseEther("50"));
await expectRevert(contract, "setWorldMultiplier", [0, 500], { timestamp: 163 });
await expectRevert(contract, "setWorldMultiplier", [0, 5_000], { from: player, timestamp: 163 });
ok("El administrador ajusta los mundos y el rango de multiplicadores es válido");

await call(contract, "transfer", [admin.toString(), parseEther("10")], {
  from: player,
  timestamp: 164,
});
assert.equal(await call(contract, "balanceOf", [admin.toString()]), parseEther("26"));
ok("El token ERC-20 transfiere saldo entre cuentas");

await call(contract, "setPaused", [true], { timestamp: 165 });
await expectRevert(contract, "claimMining", [5], { from: player, timestamp: 165 });
await call(contract, "setPaused", [false], { timestamp: 166 });
await call(contract, "claimMining", [5], { from: player, timestamp: 220 });
ok("La pausa de emergencia detiene el minado y se puede levantar");

const full = await deploy({ initialSupply: parseEther("21000000"), timestamp: 200 });
await expectRevert(full, "claimMining", [5], { from: player, timestamp: 200 });
ok("El tope de 21.000.000 MPOLY impide seguir acuñando");

await expectRevert(contract, "setAdmin", [contract.toString()], { timestamp: 221 });
await call(contract, "setAdmin", [player.toString()], { timestamp: 221 });
await expectRevert(contract, "setPaused", [true], { timestamp: 221 });
await call(contract, "setPaused", [true], { from: player, timestamp: 222 });
ok("Cambiar de administrador mueve los permisos de control");

console.log("\n✅ Contrato ejecutado de extremo a extremo en la EVM local");
