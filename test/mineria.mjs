// Pruebas de las reglas de minado compartidas por navegador y servidor.
import assert from "node:assert/strict";
import { BASE_REWARD, FEE_RATE, WORLDS, findWorld, rewardFor } from "../js/mundos.js";

assert.equal(WORLDS.length, 6);
console.log("✓ Hay 6 mundos");

for (const world of WORLDS) {
  const reward = rewardFor(world.id);
  assert.ok(reward, `sin recompensa para ${world.id}`);
  assert.equal(reward.gross, Math.round(BASE_REWARD * world.mult));
  assert.equal(reward.net + reward.fee, reward.gross);
  const share = reward.fee / reward.gross;
  assert.ok(Math.abs(share - FEE_RATE) <= 0.05, `${world.id}: la caja no ronda el 20%`);
  assert.equal(findWorld(world.id).name, world.name);
}
console.log("✓ Cada mundo paga su multiplicador y aparta el 20% para la caja");

assert.equal(rewardFor("marte"), null);
assert.equal(findWorld("marte"), null);
console.log("✓ Los mundos desconocidos no pagan");

const satoshi = rewardFor("cripto");
assert.deepEqual(
  { gross: satoshi.gross, fee: satoshi.fee, net: satoshi.net },
  { gross: 40, fee: 8, net: 32 }
);
console.log("✓ Ciudadela Satoshi: 40 mpg, 32 al jugador y 8 a la caja");

console.log("\n✅ Pruebas de minado superadas");
