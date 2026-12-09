// Mundos del multiverso y reglas de minado. Lo comparten el navegador y el
// servidor para que la recompensa se calcule igual en los dos lados.

export const ADMIN_EMAIL = "eliecerdepablos@gmail.com";

export const WORLDS = [
  { id: "voxel", code: "#0001 · Minecraft", name: "Reino Voxel Esmeralda", mult: 3.0, perk: "+0.35 mpg por vuelta", color: "#3FA34D" },
  { id: "manga", code: "#0412 · Manga", name: "Fortaleza Mazinger Z", mult: 3.4, perk: "Puño Cohete x2", color: "#D64545" },
  { id: "terror", code: "#0888 · Terror", name: "Mansión Medianoche", mult: 3.1, perk: "Cofre Nocturno", color: "#7A5AA6" },
  { id: "sega", code: "#1204 · SEGA", name: "Colina Esmeralda 91", mult: 2.8, perk: "+240 Anillos", color: "#2F80ED" },
  { id: "anime", code: "#1777 · Anime", name: "Torre Fantasmagórico", mult: 3.6, perk: "Báculo Dorado", color: "#E08A2E" },
  { id: "cripto", code: "#2048 · Cripto", name: "Ciudadela Satoshi", mult: 4.0, perk: "Minado Bloque 0", color: "#F0B429" },
];

export const BASE_REWARD = 10;
export const FEE_RATE = 0.2;
export const COOLDOWN_MS = 60_000;
export const MAX_LEDGER = 50;

export function findWorld(id) {
  return WORLDS.find((w) => w.id === id) || null;
}

// Redondeo a entero: las recompensas se llevan en mpg sin decimales.
export function rewardFor(worldId) {
  const world = findWorld(worldId);
  if (!world) return null;
  const gross = Math.round(BASE_REWARD * world.mult);
  const fee = Math.round(gross * FEE_RATE);
  return { world, gross, fee, net: gross - fee };
}
