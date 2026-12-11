import {
  ADMIN_EMAIL,
  contractInfo,
  currentUser,
  login,
  logout,
  mode,
  register,
  wallet,
} from "./cuenta.js";

const el = (id) => document.getElementById(id);

const sessionCard = el("session");
const authCard = el("auth");
const form = el("form");
const nameField = el("name-field");
const nameInput = el("name");
const emailInput = el("email");
const passwordInput = el("password");
const adminTokenField = el("admin-token-field");
const adminTokenInput = el("admin-token");
const submitButton = el("submit");
const msg = el("msg");
const tabLogin = el("tab-login");
const tabRegister = el("tab-register");

let tab = "login";

function say(text, kind = "") {
  msg.textContent = text;
  msg.dataset.kind = kind;
}

function syncAdminToken() {
  const isAdmin = tab === "register" && emailInput.value.trim().toLowerCase() === ADMIN_EMAIL;
  adminTokenField.hidden = !isAdmin;
  if (!isAdmin) adminTokenInput.value = "";
}

function selectTab(next) {
  tab = next;
  const isRegister = tab === "register";
  tabLogin.setAttribute("aria-selected", String(!isRegister));
  tabRegister.setAttribute("aria-selected", String(isRegister));
  nameField.hidden = !isRegister;
  nameInput.required = isRegister;
  passwordInput.autocomplete = isRegister ? "new-password" : "current-password";
  submitButton.textContent = isRegister ? "Crear cuenta" : "Entrar";
  syncAdminToken();
  say("");
}

async function showSession(user) {
  const w = await wallet();
  el("session-name").textContent = user.name;
  el("session-email").textContent = user.email;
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
  el("contract-email").textContent = info.adminEmail || ADMIN_EMAIL;
  el("contract-hint").textContent = info.configured
    ? "El minado web y el contrato usan el mismo reparto: 80% para el jugador y 20% para la caja de administración."
    : "El contrato todavía no está configurado en el servidor; las cuentas y el minado se guardan en este navegador.";
}

async function refresh() {
  el("admin-email").textContent = ADMIN_EMAIL;
  const kind = await mode();
  el("modo").textContent =
    kind === "server"
      ? "Cuentas guardadas en el servidor"
      : "Cuentas guardadas en este navegador (sin servidor)";
  await paintContract();
  const user = await currentUser();
  if (user) {
    await showSession(user);
    return;
  }
  sessionCard.hidden = true;
  authCard.hidden = false;
}

tabLogin.addEventListener("click", () => selectTab("login"));
tabRegister.addEventListener("click", () => selectTab("register"));
emailInput.addEventListener("input", syncAdminToken);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  say("Procesando…");
  try {
    const payload = {
      email: emailInput.value,
      password: passwordInput.value,
      name: nameInput.value,
    };
    if (tab === "register" && emailInput.value.trim().toLowerCase() === ADMIN_EMAIL) {
      payload.adminToken = adminTokenInput.value;
    }
    const user = tab === "register" ? await register(payload) : await login(payload);
    form.reset();
    syncAdminToken();
    await showSession(user);
    say("");
  } catch (error) {
    say(error.message, "error");
  } finally {
    submitButton.disabled = false;
  }
});

el("logout").addEventListener("click", async (event) => {
  event.preventDefault();
  await logout();
  await refresh();
  selectTab("login");
  say("Sesión cerrada", "ok");
});

selectTab("login");
refresh();
