// Comprueba la configuración del despliegue sin enviar transacciones.
import assert from "node:assert/strict";
import { ADMIN_EMAIL } from "../js/mundos.js";
import { parseDeployConfig } from "../scripts/contract-lib.mjs";

const key = `0x${"11".repeat(32)}`;
const valid = parseDeployConfig({
  MPOLY_RPC_URL: "https://rpc-amoy.polygon.technology",
  MPOLY_PRIVATE_KEY: key,
  MPOLY_INITIAL_SUPPLY: "1000",
  MPOLY_ADMIN_EMAIL: ADMIN_EMAIL,
});
assert.equal(valid.rpcUrl, "https://rpc-amoy.polygon.technology");
assert.equal(valid.initialSupply, "1000");
assert.equal(valid.adminEmail, ADMIN_EMAIL);
console.log("✓ Acepta una configuración de despliegue válida");

const defaults = parseDeployConfig({
  MPOLY_RPC_URL: "http://127.0.0.1:8545",
  MPOLY_PRIVATE_KEY: key,
});
assert.equal(defaults.initialSupply, "0");
assert.equal(defaults.adminEmail, ADMIN_EMAIL);
assert.equal(defaults.output, "contracts/deployment.json");
console.log("✓ Usa suministro 0, el correo de administración y la salida por defecto");

assert.throws(
  () => parseDeployConfig({ MPOLY_RPC_URL: "ftp://red", MPOLY_PRIVATE_KEY: key }),
  /MPOLY_RPC_URL/
);
assert.throws(
  () => parseDeployConfig({ MPOLY_RPC_URL: "https://red", MPOLY_PRIVATE_KEY: "123" }),
  /MPOLY_PRIVATE_KEY/
);
assert.throws(
  () =>
    parseDeployConfig({
      MPOLY_RPC_URL: "https://red",
      MPOLY_PRIVATE_KEY: key,
      MPOLY_INITIAL_SUPPLY: "mucho",
    }),
  /MPOLY_INITIAL_SUPPLY/
);
assert.throws(
  () =>
    parseDeployConfig({
      MPOLY_RPC_URL: "https://red",
      MPOLY_PRIVATE_KEY: key,
      MPOLY_ADMIN_EMAIL: "sin-arroba",
    }),
  /MPOLY_ADMIN_EMAIL/
);
console.log("✓ Rechaza URL, clave, suministro y correo inválidos");

console.log("\n✅ Configuración de despliegue verificada");
