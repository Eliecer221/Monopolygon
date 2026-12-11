import { WORLDS, currentUser, mine, mode, rewardFor, wallet } from "./cuenta.js";

const el = (id) => document.getElementById(id);
const guest = el("guest");
const board = el("board");
const msg = el("msg");
const worldsBox = el("worlds");
const ledgerBox = el("ledger");

let nextMineAt = 0;
let timer = null;

function say(text, kind = "") {
  msg.textContent = text;
  msg.dataset.kind = kind;
}

function secondsLeft() {
  return Math.max(0, Math.ceil((nextMineAt - Date.now()) / 1000));
}

function paintCooldown() {
  const left = secondsLeft();
  for (const button of worldsBox.querySelectorAll("button")) {
    button.disabled = left > 0;
    button.textContent = left > 0 ? `Enfriando ${left}s` : "Minar ⛏️";
  }
}

function renderWorlds() {
  worldsBox.innerHTML = "";
  for (const world of WORLDS) {
    const reward = rewardFor(world.id);
    const card = document.createElement("article");
    card.className = "world";
    card.style.setProperty("--world", world.color);
    card.innerHTML = `
      <h3>${world.name}</h3>
      <span class="code">${world.code}</span>
      <span class="perk">Bono: ${world.perk}</span>
      <span class="pay">x${world.mult.toFixed(1)} · minas <b>${reward.gross} mpg</b>
        (recibes ${reward.net}, caja ${reward.fee})</span>`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Minar ⛏️";
    button.addEventListener("click", () => runMine(world.id, world.name));
    card.append(button);
    worldsBox.append(card);
  }
  paintCooldown();
}

function renderLedger(entries = []) {
  ledgerBox.innerHTML = "";
  if (!entries.length) {
    ledgerBox.innerHTML = "<div><span>Sin minados todavía</span><strong>—</strong></div>";
    return;
  }
  for (const entry of entries) {
    const world = WORLDS.find((w) => w.id === entry.worldId);
    const row = document.createElement("div");
    const when = new Date(entry.at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
    row.innerHTML = `<span>${when} · ${world?.name || entry.worldId}</span>
      <strong>+${entry.net} mpg <small>(-${entry.fee} caja)</small></strong>`;
    ledgerBox.append(row);
  }
}

async function paintWallet() {
  const data = await wallet();
  if (!data) return;
  el("stat-balance").textContent = `${data.balance} mpg`;
  el("stat-mined").textContent = `${data.mined} mpg`;
  el("stat-fee").textContent = `${data.feePaid} mpg`;
  nextMineAt = data.nextMineAt || 0;
  renderLedger(data.ledger);
  paintCooldown();
}

async function runMine(worldId, worldName) {
  say("Minando…");
  try {
    const result = await mine(worldId);
    nextMineAt = result.nextMineAt;
    say(`+${result.net} mpg en ${worldName} (${result.fee} a la caja del 20%)`, "ok");
    await paintWallet();
  } catch (error) {
    if (error.retryAfter) {
      nextMineAt = Date.now() + error.retryAfter * 1000;
      paintCooldown();
    }
    say(error.message, "error");
  }
}

async function start() {
  const kind = await mode();
  el("modo").textContent =
    kind === "server"
      ? "Minado conectado al servidor"
      : "Minado local de prueba: no cuenta para el ranking ni para $MPOLY";
  const user = await currentUser();
  if (!user) {
    guest.hidden = false;
    board.hidden = true;
    return;
  }
  guest.hidden = true;
  board.hidden = false;
  renderWorlds();
  await paintWallet();
  timer = setInterval(paintCooldown, 1000);
}

window.addEventListener("pagehide", () => clearInterval(timer));
start();
