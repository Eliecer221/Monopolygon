// Ejecuta el contrato en una EVM local (Ganache) y comprueba el
// comportamiento real: minado 80/20, enfriamiento, pausa, caja admin,
// multiplicadores, cambios de administrador y ERC-20.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import solc from "solc";
import ganache from "ganache";
import { ethers } from "ethers";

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
assert.equal(errors.length, 0, errors.map((e) => e.formattedMessage).join("\n"));
const { abi, evm } = output.contracts["Monopolygon.sol"].Monopolygon;

const provider = new ethers.BrowserProvider(
  ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 6 } })
);
const admin = await provider.getSigner(0);
const player = await provider.getSigner(1);
const other = await provider.getSigner(2);
const adminAddress = await admin.getAddress();
const playerAddress = await player.getAddress();
const otherAddress = await other.getAddress();

const ether = (value) => ethers.parseEther(String(value));

async function expectRevert(promise, needle) {
  try {
    await promise;
  } catch (error) {
    const message = error.shortMessage || error.message || "";
    assert.ok(
      message.includes(needle),
      `esperaba un revert con "${needle}", recibí: ${message}`
    );
    return;
  }
  throw new Error(`esperaba un revert con "${needle}", pero la transacción pasó`);
}

async function advance(seconds) {
  await provider.send("evm_increaseTime", [seconds]);
  await provider.send("evm_mine", []);
}

async function deploy(initialSupply) {
  const factory = new ethers.ContractFactory(abi, evm.bytecode.object, admin);
  const contract = await factory.deploy(initialSupply);
  await contract.waitForDeployment();
  return contract;
}

// --- Constructor y estado inicial ---
const token = await deploy(ether(1_000_000));
assert.equal(await token.admin(), adminAddress, "el administrador inicial es incorrecto");
assert.equal(await token.totalSupply(), ether(1_000_000), "el suministro inicial es incorrecto");
assert.equal(await token.balanceOf(adminAddress), ether(1_000_000), "el saldo inicial es incorrecto");
assert.equal(await token.MAX_SUPPLY(), ether(21_000_000), "el tope de suministro es incorrecto");
assert.equal(await token.FEE_BPS(), 2000n, "la comisión no es el 20%");
console.log("✓ Constructor: suministro, administrador y tope correctos");

// --- Minado: 80% jugador, 20% caja ---
let result = await token.connect(player).claimMining.staticCall(5);
assert.equal(result[0], ether(32), "el neto del minado no es 32 MPOLY");
assert.equal(result[1], ether(8), "la comisión del minado no es 8 MPOLY");
await (await token.connect(player).claimMining(5)).wait();
assert.equal(await token.balanceOf(playerAddress), ether(32), "el jugador no recibió el 80%");
assert.equal(await token.adminBox(), ether(8), "la caja no recibió el 20%");
assert.equal(await token.balanceOf(await token.getAddress()), ether(8), "la caja no está respaldada");
assert.equal(await token.totalSupply(), ether(1_000_040), "el suministro no creció con el minado");
console.log("✓ Minado: 80% al jugador y 20% a la caja, con respaldo on-chain");

// --- Enfriamiento y mundo desconocido ---
await expectRevert(token.connect(player).claimMining.staticCall(5), "taladro enfriando");
await expectRevert(token.connect(player).claimMining.staticCall(9), "mundo desconocido");
await advance(60);
await (await token.connect(player).claimMining(5)).wait();
assert.equal(await token.adminBox(), ether(16), "la caja no acumuló el segundo minado");
console.log("✓ Enfriamiento de 60 s y rechazo de mundos desconocidos");

// --- Pausa ---
await (await token.connect(admin).setPaused(true)).wait();
await expectRevert(token.connect(player).claimMining.staticCall(5), "juego pausado");
await (await token.connect(admin).setPaused(false)).wait();
console.log("✓ Pausa de emergencia: bloquea el minado y se puede reactivar");

// --- Retiro de la caja admin ---
const adminBefore = await token.balanceOf(adminAddress);
await (await token.connect(admin).withdrawAdminBox()).wait();
const adminAfter = await token.balanceOf(adminAddress);
assert.equal(adminAfter - adminBefore, ether(16), "el administrador no retiró la caja completa");
assert.equal(await token.adminBox(), 0n, "la caja no se reinició");
assert.equal(await token.balanceOf(await token.getAddress()), 0n, "quedaron tokens atrapados");
console.log("✓ Retiro de la caja admin: paga, reinicia y no deja tokens atrapados");

// --- Multiplicadores: solo admin, rango y efecto real ---
await expectRevert(token.connect(player).setWorldMultiplier.staticCall(7, 1000), "solo administracion");
await expectRevert(token.connect(admin).setWorldMultiplier.staticCall(7, 99), "multiplicador fuera de rango");
await expectRevert(token.connect(admin).setWorldMultiplier.staticCall(7, 10_001), "multiplicador fuera de rango");
await (await token.connect(admin).setWorldMultiplier(7, 1000)).wait();
await advance(60);
result = await token.connect(player).claimMining.staticCall(7);
assert.equal(result[0], ether(8), "el multiplicador x1 no pagó 8 MPOLY netos");
assert.equal(result[1], ether(2), "el multiplicador x1 no pagó 2 MPOLY de caja");
await (await token.connect(player).claimMining(7)).wait();
console.log("✓ Multiplicadores: solo admin, rango 1x–100x y efecto correcto");

// --- Cambio de administrador ---
await expectRevert(token.connect(player).setAdmin.staticCall(otherAddress), "solo administracion");
await expectRevert(token.connect(admin).setAdmin.staticCall(ethers.ZeroAddress), "administrador invalido");
await (await token.connect(admin).setAdmin(otherAddress)).wait();
assert.equal(await token.admin(), otherAddress, "el nuevo administrador no quedó guardado");
await expectRevert(token.connect(admin).setPaused.staticCall(true), "solo administracion");
await (await token.connect(other).setPaused(true)).wait();
console.log("✓ Cambio de administrador: solo el admin actual y sin dirección cero");

// --- ERC-20: transfer, approve y transferFrom ---
await (await token.connect(admin).transfer(playerAddress, ether(100))).wait();
assert.equal(await token.balanceOf(playerAddress), ether(172), "transfer no acreditó al jugador");
await (await token.connect(player).approve(otherAddress, ether(50))).wait();
assert.equal(await token.allowance(playerAddress, otherAddress), ether(50), "approve no guardó la allowance");
await (await token.connect(other).transferFrom(playerAddress, otherAddress, ether(30))).wait();
assert.equal(await token.balanceOf(otherAddress), ether(30), "transferFrom no acreditó al receptor");
assert.equal(await token.allowance(playerAddress, otherAddress), ether(20), "transferFrom no descontó la allowance");
await expectRevert(token.connect(player).transfer.staticCall(otherAddress, ether(1_000_000)), "saldo insuficiente");
await expectRevert(token.connect(other).transferFrom.staticCall(playerAddress, otherAddress, ether(1_000)), "permiso insuficiente");
await expectRevert(token.connect(player).transfer.staticCall(ethers.ZeroAddress, 1n), "destino invalido");
await expectRevert(token.connect(player).transferFrom.staticCall(ethers.ZeroAddress, otherAddress, 0n), "origen invalido");
console.log("✓ ERC-20: transfer, approve, transferFrom y rechazos esperados");

// --- Tope de suministro ---
const capped = await deploy(ether(21_000_000));
await expectRevert(capped.connect(player).claimMining.staticCall(5), "tope alcanzado");
console.log("✓ Tope de 21.000.000 MPOLY: bloquea más minado");

console.log("\n✅ Contrato validado en EVM local");
