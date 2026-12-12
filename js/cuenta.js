// Cuentas y minado de Monopolygon.
//
// La identidad es la wallet: el jugador firma un mensaje y el servidor abre la
// sesión. No hay correo ni contraseña. Sin servidor, el minado se guarda en
// este navegador asociado a la dirección de la wallet.

import { COOLDOWN_MS, WORLDS, rewardFor } from "./mundos.js";

const LOCAL_KEY = "monopolygon.cuenta.v2";

let backendKind = null;

export { COOLDOWN_MS, WORLDS, rewardFor };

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
    adminWallet: null,
  };
}

// ---------- estado local ----------

function loadStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    if (parsed && parsed.users && typeof parsed.users === "object") {
      parsed.wallets = parsed.wallets || {};
      return parsed;
    }
  } catch {
    /* almacenamiento corrupto: se empieza de cero */
  }
  return { users: {}, wallets: {}, session: null };
}

function saveStore(store) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
}

function shortAddress(address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function emptyWallet(address) {
  return { address, balance: 0, mined: 0, feePaid: 0, lastMine: 0, ledger: [] };
}

function hexMessage(message) {
  const bytes = new TextEncoder().encode(message);
  return `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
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

// ---------- sesión ----------

export async function currentUser() {
  if ((await mode()) === "server") {
    try {
      return (await api("/api/auth/me")).user;
    } catch {
      return null;
    }
  }
  const store = loadStore();
  const address = store.session?.address;
  return address ? store.users[address] || null : null;
}

// Firma un mensaje con la wallet y abre la sesión. En modo local solo guarda
// la dirección; no se pide ninguna contraseña.
export async function loginWithWallet(provider) {
  if (!provider?.request) throw new Error("no hay wallet conectada");
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  const address = accounts?.[0];
  if (!address) throw new Error("la wallet no devolvió ninguna cuenta");

  if ((await mode()) === "server") {
    const { message } = await api("/api/auth/nonce", {
      method: "POST",
      body: JSON.stringify({ address }),
    });
    const signature = await provider.request({
      method: "personal_sign",
      params: [hexMessage(message), address],
    });
    const data = await api("/api/auth/wallet", {
      method: "POST",
      body: JSON.stringify({ address, signature }),
    });
    return data.user;
  }

  const store = loadStore();
  const key = address.toLowerCase();
  const user =
    store.users[key] ||
    { address: key, name: shortAddress(key), role: "player", createdAt: Date.now() };
  store.users[key] = user;
  store.session = { address: key };
  saveStore(store);
  return user;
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
  const saved = store.wallets[user.address] || emptyWallet(user.address);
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
  if (!user) throw new Error("conecta tu wallet para minar");
  const reward = rewardFor(worldId);
  if (!reward) throw new Error("mundo desconocido");

  const store = loadStore();
  const saved = store.wallets[user.address] || emptyWallet(user.address);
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
  store.wallets[user.address] = updated;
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

// ---------- cobro on-chain ----------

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

// ---------- administración ----------

export async function adminSummary() {
  if ((await mode()) === "server") {
    return api("/api/admin/summary");
  }

  const user = await currentUser();
  if (!user) throw new Error("conecta tu wallet");
  if (user.role !== "admin") throw new Error("solo administración");

  const store = loadStore();
  const rows = Object.values(store.users).map((u) => {
    const w = store.wallets[u.address] || emptyWallet(u.address);
    return {
      ...u,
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
    adminWallet: null,
    contract: await contractInfo(),
    mail: { enabled: false, from: null, host: null },
  };
}
