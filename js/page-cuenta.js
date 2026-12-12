import { contractInfo, currentUser, loginWithWallet, logout, mode, wallet } from "./cuenta.js";
import { getInjectedProvider, isMobile, metaMaskDeepLink } from "./wallet.js";

const el = (id) => document.getElementById(id);
const sessionCard = el("session");
const authCard = el("auth");
const msg = el("msg");

function say(text, kind = "") {
  msg.textContent = text;
  msg.dataset.kind = kind;
}

async function showSession(user) {
  const w = await wallet();
  el("session-name").textContent = user.name || "—";
  el("session-wallet").textContent = user.address || "—";
  const role = el("session-role");
  role.textContent = user.role === "admin" ? "administrador" : "jugador";
  role.className = `badge ${user.role === "admin" ? "admin" : "player"}`;
  el("session-balance").textContent = `${w?.balance ?? 0} mpg`;
  el("admin-link").hidden = user.role !== "admin";
  sessionCard.hidden = false;
  authCard.hidden = true;
}

async function paintContract() {
  const info = await contractInfo();
  el("contract-status").textContent = info.configured ? "desplegado" : "sin desplegar";
  el("contract-network").textContent =
    info.configured && (info.network || info.chainId) ? info.network || `red ${info.chainId}` : "—";
  el("contract-address").textContent = info.address || "—";
  el("contract-admin").textContent = info.adminWallet || "—";
  el("contract-hint").textContent = info.configured
    ? "El minado web y el contrato usan el mismo reparto: 80% para el jugador y 20% para la caja."
    : "El contrato todavía no está configurado en el servidor; el minado se guarda en este navegador.";
}

async function refresh() {
  const kind = await mode();
  el("modo").textContent =
    kind === "server" ? "Sesión con tu wallet" : "Modo local: se guarda en este navegador";
  await paintContract();
  const user = await currentUser();
  if (user) {
    await showSession(user);
    return;
  }
  sessionCard.hidden = true;
  authCard.hidden = false;
}

el("wallet-login").addEventListener("click", async () => {
  const button = el("wallet-login");
  button.disabled = true;
  say("Abriendo la wallet…");
  try {
    const injected = await getInjectedProvider();
    if (!injected) {
      if (isMobile()) {
        window.location.href = metaMaskDeepLink();
        return;
      }
      throw new Error("MetaMask no está instalado.");
    }
    say("Firma el mensaje en la wallet…");
    const user = await loginWithWallet(injected.provider);
    await showSession(user);
    say("Sesión abierta", "ok");
  } catch (error) {
    say(error.message, "error");
  } finally {
    button.disabled = false;
  }
});

el("logout").addEventListener("click", async (event) => {
  event.preventDefault();
  await logout();
  await refresh();
  say("Sesión cerrada", "ok");
});

refresh();
