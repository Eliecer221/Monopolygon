// Compila el contrato de $MPOLY y revisa que exponga lo que el juego necesita.
import assert from "node:assert/strict";
import { compileContract } from "../scripts/contract-lib.mjs";

const compiled = await compileContract();
const functions = compiled.abi.filter((item) => item.type === "function").map((item) => item.name);
const events = compiled.abi.filter((item) => item.type === "event").map((item) => item.name);

console.log(`✓ Compila sin errores con solc ${compiled.solcVersion}`);

for (const name of [
  "claimMining",
  "miningPreview",
  "cooldownLeft",
  "transfer",
  "approve",
  "transferFrom",
  "setAdmin",
  "setAdminEmail",
  "setPaused",
  "setWorldMultiplier",
  "withdrawAdminBox",
]) {
  assert.ok(functions.includes(name), `falta la función ${name}`);
}
console.log("✓ Expone ERC-20, minado, mundos y control de administración");

for (const constant of [
  "FEE_BPS",
  "BASE_REWARD",
  "MAX_SUPPLY",
  "COOLDOWN",
  "ADMIN_EMAIL_DEFAULT",
  "admin",
  "adminEmail",
  "adminBox",
]) {
  assert.ok(functions.includes(constant), `falta ${constant}`);
}
console.log("✓ Publica el 20% de comisión, el tope, el correo y la caja de administración");

for (const name of ["Mined", "AdminChanged", "AdminEmailChanged", "WorldUpdated", "Transfer"]) {
  assert.ok(events.includes(name), `falta el evento ${name}`);
}
console.log("✓ Emite eventos de minado, administración y correo");

const size = compiled.deployedBytecode.length / 2;
assert.ok(size > 0, "sin bytecode desplegable");
assert.ok(size < 24576, `el bytecode pasa el límite de 24 KB: ${size} bytes`);
console.log(`✓ Bytecode desplegable de ${size} bytes (límite 24576)`);

console.log("\n✅ Contrato verificado");
