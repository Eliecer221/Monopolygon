// Comprueba que el locker de liquidez compila y expone el contrato inmutable esperado.
import assert from "node:assert/strict";
import { compileLiquidityLock } from "../scripts/contract-lib.mjs";

const compiled = await compileLiquidityLock();
const functions = compiled.abi.filter((item) => item.type === "function").map((item) => item.name);
const events = compiled.abi.filter((item) => item.type === "event").map((item) => item.name);

for (const name of ["lock", "release", "extend", "lpToken", "beneficiary", "unlockTime", "lockedAmount", "released"]) {
  assert.ok(functions.includes(name), `falta la función ${name}`);
}
for (const name of ["Locked", "Released", "Extended"]) {
  assert.ok(events.includes(name), `falta el evento ${name}`);
}
const size = compiled.deployedBytecode.length / 2;
assert.ok(size > 0 && size < 24576, `bytecode fuera de rango: ${size}`);
console.log(`✓ LiquidityLock compila (${size} bytes) y expone lock/release/extend`);
