// Cuentas y minado de Monopolygon.
//
// Con el servidor Node (npm start) las cuentas viven en la API y en MongoDB.
// En GitHub Pages no hay servidor, así que el mismo módulo guarda las cuentas
// en este navegador: sirve para probar el flujo, no como registro real.

import { ADMIN_EMAIL, COOLDOWN_MS, WORLDS, rewardFor } from "./mundos.js";

const LOCAL_KEY = "monopolygon.cuenta.v1";
const ITERATIONS = 120_000;

let backendKind = null;

export { ADMIN_EMAIL, COOLDOWN_MS, WORLDS, rewardFor };

export async function mode() {
  if (backendKind) return backendKind;
  try {
    const res = await fetch("/api/auth/status", { headers: { Accept: "application/json" } });
    const data = await res.json();
    backendKind = data?.ok ? "server" : "local";
  } catch {
    backendKind = "local";
  }
  return backendKind;
}

// Estado del contrato $MPOLY. Sin servidor devuelve el modo local para que la
// interfaz siga funcionando con las cuentas guardadas en el navegador.
export async function contractInfo() {
  try {
    const res = await fetch("/api/contract", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) return data;
    }
  } catch {
    /* sin servidor: se usa el resumen local */
  }
  return {
    ok: true,
    configured: false,
    address: null,
    chainId: null,
    network: null,
    explorer: null,
    symbol: "MPOLY",
    decimals: 18,
    adminEmail: ADMIN_EMAIL,
  };
}

function localMode() {
  return backendKind === "local";
}

// ---------- utilidades locales ----------

function loadStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    if (parsed && Array.isArray(parsed.users)) {
      parsed.wallets = parsed.wallets || {};
      return parsed;
    }
  } catch {
    /* almacenamiento corrupto: se empieza de cero */
  }
  return { users: [], wallets: {}, session: null };
}

function saveStore(store) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hashLocal(password, saltHex) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("este navegador no puede guardar cuentas locales; ábrelo con https");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: hexToBytes(saltHex), iterations: ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function randomHex(size) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function roleFor(email) {
  return email === ADMIN_EMAIL ? "admin" : "player";
}

function publicUser(user) {
  return { email: user.email, name: user.name, role: user.role, createdAt: user.createdAt };
}

function emptyWallet(email) {
  return { email, balance: 0, mined: 0, feePaid: 0, lastMine: 0, ledger: [] };
}

function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
}

// ---------- API del servidor ----------

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data?.error || `error ${res.status}`);
    error.status = res.status;
    error.retryAfter = data?.retryAfter;
    throw error;
  }
  return data;
}

// ---------- cuentas ----------

export async function currentUser() {
  if ((await mode()) === "server") {
    try {
      const data = await api("/api/auth/me");
      return data.user;
    } catch {
      return null;
    }
  }
  const store = loadStore();
  if (!store.session) return null;
  const user = store.users.find((u) => u.email === store.session.email);
  return user ? publicUser(user) : null;
}

export async function register({ email, name, password, adminToken }) {
  if ((await mode()) === "server") {
    const body = { email, name, password };
    if (adminToken) body.adminToken = adminToken;
    const data = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return data.user;
  }

  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) throw new Error("correo inválido");
  const cleanName = String(name || "").trim().slice(0, 24);
  if (cleanName.length < 2) throw new Error("nombre inválido");
  if (String(password || "").length < 8) throw new Error("la contraseña necesita 8 caracteres");
  if (String(password).length > 72) throw new Error("la contraseña es demasiado larga");

  const store = loadStore();
  if (store.users.some((u) => u.email === cleanEmail)) {
    throw new Error("ese correo ya está registrado");
  }
  const salt = randomHex(16);
  const user = {
    email: cleanEmail,
    name: cleanName,
    salt,
    hash: await hashLocal(password, salt),
    role: roleFor(cleanEmail),
    createdAt: Date.now(),
  };
  store.users.push(user);
  store.session = { email: cleanEmail };
  saveStore(store);
  return publicUser(user);
}

export async function login({ email, password }) {
  if ((await mode()) === "server") {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    return data.user;
  }

  const cleanEmail = normalizeEmail(email);
  const store = loadStore();
  const user = store.users.find((u) => u.email === cleanEmail);
  if (!user || (await hashLocal(password, user.salt)) !== user.hash) {
    throw new Error("correo o contraseña incorrectos");
  }
  store.session = { email: user.email };
  saveStore(store);
  return publicUser(user);
}

export async function logout() {
  if ((await mode()) === "server") {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    return;
  }
  const store = loadStore();
  store.session = null;
  saveStore(store);
}

// ---------- minado ----------

export async function wallet() {
  if ((await mode()) === "server") {
    try {
      return await api("/api/mining/me");
    } catch {
      return null;
    }
  }
  const user = await currentUser();
  if (!user) return null;
  const store = loadStore();
  const saved = store.wallets[user.email] || emptyWallet(user.email);
  return { ...saved, nextMineAt: (saved.lastMine || 0) + COOLDOWN_MS };
}

export async function mine(worldId) {
  if ((await mode()) === "server") {
    return api("/api/mining/mine", {
      method: "POST",
      body: JSON.stringify({ worldId }),
    });
  }

  const user = await currentUser();
  if (!user) throw new Error("entra con tu correo para minar");
  const reward = rewardFor(worldId);
  if (!reward) throw new Error("mundo desconocido");

  const store = loadStore();
  const saved = store.wallets[user.email] || emptyWallet(user.email);
  const now = Date.now();
  if (saved.lastMine && now - saved.lastMine < COOLDOWN_MS) {
    const error = new Error("el taladro se está enfriando");
    error.retryAfter = Math.ceil((COOLDOWN_MS - (now - saved.lastMine)) / 1000);
    throw error;
  }
  const updated = {
    ...saved,
    balance: saved.balance + reward.net,
    mined: saved.mined + reward.gross,
    feePaid: saved.feePaid + reward.fee,
    lastMine: now,
    ledger: [
      { worldId: reward.world.id, gross: reward.gross, fee: reward.fee, net: reward.net, at: now },
      ...saved.ledger,
    ].slice(0, 50),
  };
  store.wallets[user.email] = updated;
  saveStore(store);
  return {
    world: reward.world.id,
    gross: reward.gross,
    fee: reward.fee,
    net: reward.net,
    balance: updated.balance,
    nextMineAt: now + COOLDOWN_MS,
  };
}

// ---------- administración ----------

export async function miningConfig() {
  try {
    const data = await api("/api/mining/config");
    return data?.ok ? data : { configured: false };
  } catch {
    return { configured: false };
  }
}

export async function requestVoucher({ user, peerId, nonce }) {
  if ((await mode()) !== "server") throw new Error("el cobro on-chain necesita el servidor");
  return api("/api/mining/voucher", {
    method: "POST",
    body: JSON.stringify({ user, peerId, nonce }),
  });
}

export async function confirmClaim({ reportHash, txHash }) {
  if ((await mode()) !== "server") throw new Error("el cobro on-chain necesita el servidor");
  return api("/api/mining/confirm", {
    method: "POST",
    body: JSON.stringify({ reportHash, txHash }),
  });
}

export async function sendTestEmail() {
  if ((await mode()) !== "server") throw new Error("el correo necesita el servidor");
  return api("/api/email/test", { method: "POST" });
}

export async function adminSummary() {
  if ((await mode()) === "server") {
    return api("/api/admin/summary");
  }

  const user = await currentUser();
  if (!user) throw new Error("entra con tu correo");
  if (user.role !== "admin") throw new Error("solo administración");

  const store = loadStore();
  const rows = store.users.map((u) => {
    const w = store.wallets[u.email] || emptyWallet(u.email);
    return {
      ...publicUser(u),
      balance: w.balance,
      mined: w.mined,
      feePaid: w.feePaid,
      lastMine: w.lastMine,
    };
  });
  const totals = rows.reduce(
    (acc, row) => ({
      mined: acc.mined + row.mined,
      fee: acc.fee + row.feePaid,
      balance: acc.balance + row.balance,
    }),
    { mined: 0, fee: 0, balance: 0 }
  );
  return {
    users: rows,
    totals,
    adminEmail: ADMIN_EMAIL,
    contract: await contractInfo(),
    mail: { enabled: false, from: null, host: null },
  };
}
