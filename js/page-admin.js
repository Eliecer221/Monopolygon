import { ADMIN_EMAIL, adminSummary, currentUser, mode } from "./cuenta.js";

const el = (id) => document.getElementById(id);
const gate = el("gate");
const panel = el("panel");
const usersBody = el("users");
const msg = el("msg");

function say(text, kind = "") {
  msg.textContent = text;
  msg.dataset.kind = kind;
}

function renderRows(rows) {
  usersBody.innerHTML = "";
  for (const row of rows) {
    const tr = document.createElement("tr");
    const role = row.role === "admin" ? "admin" : "player";
    tr.innerHTML = `
      <td>${row.name}</td>
      <td>${row.email}</td>
      <td><span class="badge ${role}">${role === "admin" ? "admin" : "jugador"}</span></td>
      <td>${row.balance} mpg</td>
      <td>${row.mined} mpg</td>
      <td>${row.feePaid} mpg</td>`;
    usersBody.append(tr);
  }
}

async function load() {
  const kind = await mode();
  el("modo").textContent =
    kind === "server" ? "Panel conectado al servidor" : "Panel sobre las cuentas de este navegador";
  el("gate-email").textContent = ADMIN_EMAIL;

  const user = await currentUser();
  if (!user || user.role !== "admin") {
    gate.hidden = false;
    panel.hidden = true;
    return;
  }
  gate.hidden = true;
  panel.hidden = false;

  try {
    const data = await adminSummary();
    el("stat-users").textContent = String(data.users.length);
    el("stat-mined").textContent = `${data.totals.mined} mpg`;
    el("stat-fee").textContent = `${data.totals.fee} mpg`;
    el("stat-balance").textContent = `${data.totals.balance} mpg`;
    renderRows(data.users);
    say("");
  } catch (error) {
    say(error.message, "error");
  }
}

el("refresh").addEventListener("click", (event) => {
  event.preventDefault();
  load();
});

load();
