// Compila el contrato de $MPOLY y revisa que exponga lo que el juego necesita.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import solc from "solc";

const source = await fs.readFile(new URL("../contracts/Monopolygon.sol", import.meta.url), "utf8");

const input = {
  language: "Solidity",
  sources: { "Monopolygon.sol": { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === "error");
assert.equal(errors.length, 0, errors.map((e) => e.formattedMessage).join("\n"));
console.log(`✓ Compila sin errores con solc ${solc.version()}`);

const contract = output.contracts["Monopolygon.sol"].Monopolygon;
const functions = contract.abi.filter((item) => item.type === "function").map((item) => item.name);

for (const name of [
  "claimMining",
  "transfer",
  "approve",
  "transferFrom",
  "setAdmin",
  "setPaused",
  "setWorldMultiplier",
  "withdrawAdminBox",
]) {
  assert.ok(functions.includes(name), `falta la función ${name}`);
}
console.log("✓ Expone ERC-20, minado, mundos y control de administración");

for (const constant of ["FEE_BPS", "BASE_REWARD", "MAX_SUPPLY", "COOLDOWN", "admin", "adminBox"]) {
  assert.ok(functions.includes(constant), `falta ${constant}`);
}
console.log("✓ Publica el 20% de comisión, el tope de suministro y la caja de administración");

const deployed = contract.evm.deployedBytecode.object;
assert.ok(deployed.length > 0, "sin bytecode desplegable");
const size = deployed.length / 2;
assert.ok(size < 24576, `el bytecode pasa el límite de 24 KB: ${size} bytes`);
console.log(`✓ Bytecode desplegable de ${size} bytes (límite 24576)`);

console.log("\n✅ Contrato verificado");
