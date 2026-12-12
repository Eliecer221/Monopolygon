// Servidor de Monopolygon: sirve el juego, la clasificación global, las
// cuentas por correo y el minado de $MPOLY.
//
// Uso:
//   DATABASE_URL="postgres://..." node server/server.mjs
//
// La cadena de conexión nunca se guarda en el repositorio: llega por variable
// de entorno. Sin ella, el juego se sirve igual, la clasificación responde 503
// y las cuentas viven en memoria (se pierden al reiniciar).

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { verifyMessage } from "ethers";
import { ADMIN_EMAIL, COOLDOWN_MS, MAX_LEDGER, rewardFor } from "../js/mundos.js";
import { createMailer } from "./mailer.mjs";
import { loadEnv } from "./load-env.mjs";
import { createMiningService, reportHashFor } from "./voucher.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_LIMIT = 50;
const MAX_NAME = 16;
const MAX_SCORE = 10_000_000;
const MAX_TURNS = 100_000;
const POSTS_PER_MINUTE = 10;
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 4096;

const CONTRACT_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const WALLET_KEY_PREFIX = "wallet:";
const NONCE_MS = 5 * 60 * 1000;
const NETWORK_NAMES = {
  1: "Ethereum",
  137: "Polygon",
  80001: "Polygon Mumbai",
  80002: "Polygon Amoy",
  11155111: "Sepolia",
};

const CLEAN_ROUTES = new Map([
  ["/mineria", "mineria.html"],
  ["/mining", "mineria.html"],
  ["/mining.html", "mineria.html"],
  ["/liquidity", "liquidez.html"],
  ["/liquidity.html", "liquidez.html"],
  ["/verify", "seguridad-contrato.html"],
  ["/verify.html", "seguridad-contrato.html"],
  ["/liquidez", "liquidez.html"],
  ["/lock", "lock.html"],
  ["/cuenta", "cuenta.html"],
  ["/admin", "admin.html"],
  ["/historia", "historia.html"],
  ["/duelos", "duelos.html"],
  ["/clasico", "clasico.html"],
  ["/arena", "arena.html"],
  ["/hub", "hub.html"],
]);

const DEFAULT_ALLOWED_ORIGINS = [
  "https://monopoly-tak-tak.onrender.com",
  "https://monopoly-tak-tak-prod.onrender.com",
  "https://eliecer221.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

export function clampLimit(value) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return 10;
  return Math.min(Math.max(n, 1), MAX_LIMIT);
}

export function validateScore(body) {
  if (!body || typeof body !== "object") return { error: "cuerpo inválido" };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, MAX_NAME) : "";
  const netWorth = Number(body.netWorth);
  const turns = Number(body.turns);
  const players = Number(body.players);
  if (!name) return { error: "nombre requerido" };
  if (!Number.isFinite(netWorth) || netWorth < 0 || netWorth > MAX_SCORE) {
    return { error: "patrimonio inválido" };
  }
  if (!Number.isInteger(turns) || turns < 0 || turns > MAX_TURNS) {
    return { error: "turnos inválidos" };
  }
  if (!Number.isInteger(players) || players < 2 || players > 4) {
    return { error: "jugadores inválidos" };
  }
  return { value: { name, netWorth: Math.round(netWorth), turns, players } };
}

export function normalizeEmail(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email || email.length > 120) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
}

export function validateAccount(body) {
  if (!body || typeof body !== "object") return { error: "cuerpo inválido" };
  const email = normalizeEmail(body.email);
  if (!email) return { error: "correo inválido" };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 24) : "";
  if (name.length < 2) return { error: "nombre inválido" };
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8 || password.length > 72) {
    return { error: "la contraseña necesita entre 8 y 72 caracteres" };
  }
  return { value: { email, name, password } };
}

function hashPassword(password, salt) {
  return scryptSync(password, salt, 32).toString("hex");
}

function passwordMatches(password, user) {
  const candidate = Buffer.from(hashPassword(password, user.salt), "hex");
  const stored = Buffer.from(user.hash, "hex");
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function walletKeyFor(address) {
  return `${WALLET_KEY_PREFIX}${String(address).toLowerCase()}`;
}

function addressFromKey(key) {
  return typeof key === "string" && key.startsWith(WALLET_KEY_PREFIX)
    ? key.slice(WALLET_KEY_PREFIX.length)
    : "";
}

function shortAddress(address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function roleFor(key, adminWallet = "") {
  const address = addressFromKey(key);
  return adminWallet && address && address === adminWallet ? "admin" : "player";
}

function publicUser(user) {
  const address = addressFromKey(user.email);
  return { address: address || user.email, name: user.name, role: user.role, createdAt: user.createdAt };
}

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function emptyWallet(email) {
  return {
    email,
    balance: 0,
    mined: 0,
    feePaid: 0,
    lastMine: 0,
    ledger: [],
    claimed: 0,
    pendingVoucher: null,
    lastClaimTx: null,
    lastClaimAt: 0,
  };
}

function memoryBackend() {
  const users = new Map();
  const sessions = new Map();
  const wallets = new Map();
  return {
    kind: "memory",
    async getUser(email) {
      return users.get(email) || null;
    },
    async createUser(user) {
      users.set(user.email, user);
    },
    async listUsers() {
      return [...users.values()];
    },
    async createSession(session) {
      sessions.set(session.token, session);
    },
    async getSession(token) {
      const session = sessions.get(token);
      if (!session || session.exp < Date.now()) return null;
      return session;
    },
    async deleteSession(token) {
      sessions.delete(token);
    },
    async getWallet(email) {
      return wallets.get(email) || null;
    },
    async saveWallet(wallet) {
      wallets.set(wallet.email, wallet);
    },
    async listWallets() {
      return [...wallets.values()];
    },
  };
}

function memoryScoreStore() {
  const rows = [];
  return {
    kind: "memory",
    async addScore(entry) {
      rows.push({ ...entry, at: new Date() });
    },
    async topScores(limit) {
      return [...rows]
        .sort((a, b) => b.netWorth - a.netWorth || a.turns - b.turns)
        .slice(0, limit)
        .map(({ name, netWorth, turns, players }) => ({ name, netWorth, turns, players }));
    },
  };
}

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function postgresBackend(pool, schema) {
  const S = quoteIdent(schema);
  return {
    kind: "postgres",
    async getUser(email) {
      const { rows } = await pool.query(
        `SELECT email, name, salt, hash, role, created_at FROM ${S}.users WHERE email = $1`,
        [email]
      );
      if (!rows[0]) return null;
      return { ...rows[0], createdAt: Number(rows[0].created_at) };
    },
    async createUser(user) {
      await pool.query(
        `INSERT INTO ${S}.users (email, name, salt, hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role`,
        [user.email, user.name, user.salt, user.hash, user.role, user.createdAt]
      );
    },
    async listUsers() {
      const { rows } = await pool.query(
        `SELECT email, name, salt, hash, role, created_at FROM ${S}.users ORDER BY created_at ASC`
      );
      return rows.map((row) => ({ ...row, createdAt: Number(row.created_at) }));
    },
    async createSession(session) {
      await pool.query(
        `INSERT INTO ${S}.sessions (token, email, exp) VALUES ($1, $2, $3)
         ON CONFLICT (token) DO UPDATE SET email = EXCLUDED.email, exp = EXCLUDED.exp`,
        [session.token, session.email, session.exp]
      );
    },
    async getSession(token) {
      const { rows } = await pool.query(`SELECT email, exp FROM ${S}.sessions WHERE token = $1`, [token]);
      const session = rows[0];
      if (!session || Number(session.exp) < Date.now()) return null;
      return { email: session.email, exp: Number(session.exp) };
    },
    async deleteSession(token) {
      await pool.query(`DELETE FROM ${S}.sessions WHERE token = $1`, [token]);
    },
    async getWallet(email) {
      const { rows } = await pool.query(
        `SELECT email, balance, mined, fee_paid, last_mine, ledger,
                claimed, pending_voucher, last_claim_tx, last_claim_at
         FROM ${S}.wallets WHERE email = $1`,
        [email]
      );
      const wallet = rows[0];
      if (!wallet) return null;
      return {
        email: wallet.email,
        balance: Number(wallet.balance),
        mined: Number(wallet.mined),
        feePaid: Number(wallet.fee_paid),
        lastMine: Number(wallet.last_mine),
        ledger: Array.isArray(wallet.ledger) ? wallet.ledger : [],
        claimed: Number(wallet.claimed || 0),
        pendingVoucher: wallet.pending_voucher || null,
        lastClaimTx: wallet.last_claim_tx || null,
        lastClaimAt: Number(wallet.last_claim_at || 0),
      };
    },
    async saveWallet(wallet) {
      await pool.query(
        `INSERT INTO ${S}.wallets
           (email, balance, mined, fee_paid, last_mine, ledger, claimed, pending_voucher, last_claim_tx, last_claim_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (email) DO UPDATE SET
           balance = EXCLUDED.balance,
           mined = EXCLUDED.mined,
           fee_paid = EXCLUDED.fee_paid,
           last_mine = EXCLUDED.last_mine,
           ledger = EXCLUDED.ledger,
           claimed = EXCLUDED.claimed,
           pending_voucher = EXCLUDED.pending_voucher,
           last_claim_tx = EXCLUDED.last_claim_tx,
           last_claim_at = EXCLUDED.last_claim_at`,
        [
          wallet.email,
          wallet.balance,
          wallet.mined,
          wallet.feePaid,
          wallet.lastMine,
          JSON.stringify(wallet.ledger || []),
          wallet.claimed || 0,
          wallet.pendingVoucher ? JSON.stringify(wallet.pendingVoucher) : null,
          wallet.lastClaimTx || null,
          wallet.lastClaimAt || 0,
        ]
      );
    },
    async listWallets() {
      const { rows } = await pool.query(
        `SELECT email, balance, mined, fee_paid, last_mine, ledger,
                claimed, pending_voucher, last_claim_tx, last_claim_at
         FROM ${S}.wallets`
      );
      return rows.map((wallet) => ({
        email: wallet.email,
        balance: Number(wallet.balance),
        mined: Number(wallet.mined),
        feePaid: Number(wallet.fee_paid),
        lastMine: Number(wallet.last_mine),
        ledger: Array.isArray(wallet.ledger) ? wallet.ledger : [],
        claimed: Number(wallet.claimed || 0),
        pendingVoucher: wallet.pending_voucher || null,
        lastClaimTx: wallet.last_claim_tx || null,
        lastClaimAt: Number(wallet.last_claim_at || 0),
      }));
    },
  };
}

function postgresScoreStore(pool, schema) {
  const S = quoteIdent(schema);
  return {
    kind: "postgres",
    async addScore(entry) {
      await pool.query(
        `INSERT INTO ${S}.scores (name, net_worth, turns, players, at) VALUES ($1, $2, $3, $4, now())`,
        [entry.name, entry.netWorth, entry.turns, entry.players]
      );
    },
    async topScores(limit) {
      const { rows } = await pool.query(
        `SELECT name, net_worth AS "netWorth", turns, players FROM ${S}.scores
         ORDER BY net_worth DESC, turns ASC LIMIT $1`,
        [limit]
      );
      return rows.map((row) => ({
        name: row.name,
        netWorth: Number(row.netWorth),
        turns: Number(row.turns),
        players: Number(row.players),
      }));
    },
  };
}

function send(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

async function serveStatic(res, urlPath) {
  const cleanPath = urlPath.length > 1 ? urlPath.replace(/\/+$/, "") : urlPath;
  const cleanFile = CLEAN_ROUTES.get(cleanPath);
  const rel = cleanFile || (urlPath === "/" ? "index.html" : decodeURIComponent(urlPath).replace(/^\/+/, ""));
  const target = path.resolve(ROOT, rel);
  const segments = path.relative(ROOT, target).split(path.sep);
  // Bloquea salir del proyecto (../) y sirve solo archivos no ocultos:
  // .git, .env y demás nunca deben exponerse.
  if (!path.relative(ROOT, target) || segments.some((s) => s.startsWith("."))) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }).end("Prohibido");
    return;
  }
  try {
    const data = await fs.readFile(target);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("No encontrado");
  }
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return { tooLarge: true };
  }
  try {
    return { body: JSON.parse(raw || "{}") };
  } catch {
    return { invalid: true };
  }
}

export function createServer({
  databaseUrl = process.env.DATABASE_URL || "",
  databaseSsl = process.env.DATABASE_SSL !== "false",
  schema = process.env.DATABASE_SCHEMA || "monopoly_taktak",
  store = null,
  adminEmail = process.env.ADMIN_EMAIL || ADMIN_EMAIL,
  adminWallet = process.env.ADMIN_WALLET || "",
  adminToken = process.env.ADMIN_TOKEN || "",
  allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  requireDatabase = process.env.REQUIRE_DATABASE === "true" || process.env.REQUIRE_MONGO === "true",
  contractAddress = process.env.MPOLY_CONTRACT_ADDRESS || "",
  chainId = process.env.MPOLY_CHAIN_ID || "",
  explorerUrl = process.env.MPOLY_EXPLORER_URL || "",
  backend = null,
  mailer = null,
  mining = null,
  rateLimit = POSTS_PER_MINUTE,
} = {}) {
  let pool = null;
  let scores = store;
  let accounts = backend;
  const hits = new Map();
  const origins = allowedOrigins.length ? allowedOrigins : DEFAULT_ALLOWED_ORIGINS;
  const schemaName = /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema) ? schema : "monopoly_taktak";
  const S = quoteIdent(schemaName);
  const adminAccount = normalizeEmail(adminEmail) || ADMIN_EMAIL;
  const adminAddress = String(adminWallet).trim().toLowerCase();
  const hasAdminWallet = CONTRACT_ADDRESS_RE.test(adminAddress);
  const mail = mailer || createMailer();
  const miningService = mining || createMiningService();

  async function notify(message) {
    try {
      return await mail.send(message);
    } catch (error) {
      return { delivered: false, reason: error?.message || "error de correo" };
    }
  }

  // El registro no espera a un SMTP lento: como máximo 1,5 s y sigue en segundo plano.
  async function notifySoon(message) {
    const timeout = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ delivered: false, pending: true }), 1500);
      timer.unref?.();
    });
    return Promise.race([notify(message), timeout]);
  }

  function contractInfo() {
    const address = CONTRACT_ADDRESS_RE.test(String(contractAddress).trim())
      ? String(contractAddress).trim()
      : "";
    const parsedChain = Number.parseInt(chainId, 10);
    const id = Number.isFinite(parsedChain) ? parsedChain : null;
    return {
      configured: Boolean(address),
      address: address || null,
      chainId: address ? id : null,
      network: address && id ? NETWORK_NAMES[id] || `red ${id}` : null,
      explorer: explorerUrl || null,
      symbol: "MPOLY",
      decimals: 18,
      adminWallet: hasAdminWallet ? adminAddress : null,
    };
  }

  function claimableMpg(wallet) {
    return Math.max(0, (wallet?.balance || 0) - (wallet?.claimed || 0));
  }

  if (requireDatabase && !databaseUrl) {
    throw new Error("DATABASE_URL es obligatorio cuando REQUIRE_DATABASE=true");
  }
  if (!databaseUrl && process.env.NODE_ENV === "production") {
    console.warn("Sin DATABASE_URL: cuentas y minado viven en memoria y se pierden al reiniciar.");
  }

  async function getPool() {
    if (pool) return pool;
    if (!databaseUrl) return null;
    const candidate = new Pool({
      connectionString: databaseUrl,
      ssl: databaseSsl ? { rejectUnauthorized: false } : false,
      max: 5,
    });
    await candidate.query(`CREATE SCHEMA IF NOT EXISTS ${S}`);
    await candidate.query(`CREATE TABLE IF NOT EXISTS ${S}.users (
      email TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      salt TEXT NOT NULL,
      hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )`);
    await candidate.query(`CREATE TABLE IF NOT EXISTS ${S}.sessions (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      exp BIGINT NOT NULL
    )`);
    await candidate.query(`CREATE TABLE IF NOT EXISTS ${S}.wallets (
      email TEXT PRIMARY KEY,
      balance INTEGER NOT NULL DEFAULT 0,
      mined INTEGER NOT NULL DEFAULT 0,
      fee_paid INTEGER NOT NULL DEFAULT 0,
      last_mine BIGINT NOT NULL DEFAULT 0,
      ledger JSONB NOT NULL DEFAULT '[]'::jsonb,
      claimed INTEGER NOT NULL DEFAULT 0,
      pending_voucher JSONB,
      last_claim_tx TEXT,
      last_claim_at BIGINT NOT NULL DEFAULT 0
    )`);
    await candidate.query(
      `ALTER TABLE ${S}.wallets ADD COLUMN IF NOT EXISTS claimed INTEGER NOT NULL DEFAULT 0`
    );
    await candidate.query(`ALTER TABLE ${S}.wallets ADD COLUMN IF NOT EXISTS pending_voucher JSONB`);
    await candidate.query(`ALTER TABLE ${S}.wallets ADD COLUMN IF NOT EXISTS last_claim_tx TEXT`);
    await candidate.query(
      `ALTER TABLE ${S}.wallets ADD COLUMN IF NOT EXISTS last_claim_at BIGINT NOT NULL DEFAULT 0`
    );
    await candidate.query(`CREATE TABLE IF NOT EXISTS ${S}.scores (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      net_worth INTEGER NOT NULL,
      turns INTEGER NOT NULL,
      players INTEGER NOT NULL,
      at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await candidate.query(
      `CREATE INDEX IF NOT EXISTS scores_net_worth_idx ON ${S}.scores (net_worth DESC, turns ASC)`
    );
    pool = candidate;
    return pool;
  }

  async function scoreStore() {
    if (scores) return scores;
    const p = await getPool();
    if (!p) return null;
    scores = postgresScoreStore(p, schemaName);
    return scores;
  }

  const walletNonces = new Map();
  function pruneNonces() {
    const now = Date.now();
    for (const [key, value] of walletNonces) {
      if (value.exp < now) walletNonces.delete(key);
    }
  }

  async function accountStore() {
    if (accounts) return accounts;
    const p = await getPool();
    if (!p) {
      accounts = memoryBackend();
      return accounts;
    }
    accounts = postgresBackend(p, schemaName);
    return accounts;
  }

  function rateLimited(ip) {
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now > entry.reset) {
      hits.set(ip, { count: 1, reset: now + 60_000 });
      return false;
    }
    entry.count++;
    return entry.count > rateLimit;
  }

  async function currentUser(req, db) {
    const token = parseCookies(req.headers.cookie).sid;
    if (!token) return null;
    const session = await db.getSession(token);
    if (!session) return null;
    const user = await db.getUser(session.email);
    if (!user) return null;
    return { user: { ...user, address: addressFromKey(user.email) }, token };
  }

  function startSession(res, token, email) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${secure}`
    );
    return { token, email, exp: Date.now() + SESSION_MS };
  }

  const server = http.createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, "http://localhost");
    const origin = req.headers.origin || "";
    const allowOrigin = origins.includes(origin) ? origin : "";
    if (allowOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowOrigin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");

    if (req.method === "OPTIONS") {
      if (allowOrigin) {
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.setHeader("Access-Control-Max-Age", "600");
      }
      res.writeHead(204);
      res.end();
      return;
    }

    // Render usa esta ruta para saber si la instancia está viva.
    if (pathname === "/health") {
      const backendKind = accounts?.kind || (databaseUrl ? "postgres" : "memory");
      return send(res, 200, {
        ok: true,
        backend: backendKind,
        persistent: backendKind === "postgres",
        leaderboard: Boolean(databaseUrl || store),
      });
    }

    if (pathname === "/api/auth/status") {
      const db = await accountStore();
      return send(res, 200, {
        ok: true,
        backend: db.kind,
        admin: hasAdminWallet ? adminAddress : null,
        contract: contractInfo(),
        mail: mail.status(),
      });
    }

    if (pathname === "/api/contract") {
      if (req.method !== "GET") return send(res, 405, { error: "método no permitido" });
      return send(res, 200, { ok: true, ...contractInfo() });
    }

    if (pathname === "/api/email/test") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        if (found.user.role !== "admin") return send(res, 403, { error: "solo administración" });
        const result = await notify({
          to: adminAccount,
          subject: "Prueba de correo de Monopolygon",
          text: `Este es un correo de prueba enviado desde Monopolygon a ${adminAccount}.`,
        });
        if (!result.delivered) return send(res, 503, { error: result.reason });
        return send(res, 200, { ok: true, ...result });
      } catch (error) {
        return send(res, 502, { error: `no se pudo enviar el correo: ${error.message}` });
      }
    }

    if (pathname === "/api/auth/nonce") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const ip = req.socket.remoteAddress || "desconocida";
      if (rateLimited(ip)) return send(res, 429, { error: "demasiadas peticiones" });
      const parsed = await readJson(req);
      if (parsed.tooLarge) return send(res, 413, { error: "cuerpo demasiado grande" });
      if (parsed.invalid) return send(res, 400, { error: "JSON inválido" });
      const address = typeof parsed.body?.address === "string" ? parsed.body.address.trim() : "";
      if (!CONTRACT_ADDRESS_RE.test(address)) return send(res, 400, { error: "wallet inválida" });
      pruneNonces();
      const nonce = randomBytes(16).toString("hex");
      const message = [
        "Monopolygon quiere que entres con tu wallet.",
        "",
        `Dirección: ${address}`,
        "Red: Polygon (137)",
        `Nonce: ${nonce}`,
        `Emitido: ${new Date().toISOString()}`,
        "",
        "Firmar este mensaje no cuesta gas.",
      ].join("\n");
      walletNonces.set(address.toLowerCase(), { message, exp: Date.now() + NONCE_MS });
      return send(res, 200, { ok: true, message, exp: Date.now() + NONCE_MS });
    }

    if (pathname === "/api/auth/wallet") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const ip = req.socket.remoteAddress || "desconocida";
      if (rateLimited(ip)) return send(res, 429, { error: "demasiadas peticiones" });
      const parsed = await readJson(req);
      if (parsed.tooLarge) return send(res, 413, { error: "cuerpo demasiado grande" });
      if (parsed.invalid) return send(res, 400, { error: "JSON inválido" });
      const address = typeof parsed.body?.address === "string" ? parsed.body.address.trim() : "";
      const signature = typeof parsed.body?.signature === "string" ? parsed.body.signature.trim() : "";
      if (!CONTRACT_ADDRESS_RE.test(address)) return send(res, 400, { error: "wallet inválida" });
      if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) return send(res, 400, { error: "firma inválida" });
      const entry = walletNonces.get(address.toLowerCase());
      if (!entry || entry.exp < Date.now()) {
        return send(res, 400, { error: "la firma caducó; pide un mensaje nuevo" });
      }
      let recovered = "";
      try {
        recovered = verifyMessage(entry.message, signature);
      } catch {
        recovered = "";
      }
      if (!recovered || recovered.toLowerCase() !== address.toLowerCase()) {
        return send(res, 401, { error: "la firma no corresponde a esa wallet" });
      }
      walletNonces.delete(address.toLowerCase());
      try {
        const db = await accountStore();
        const key = walletKeyFor(address);
        const expectedRole = roleFor(key, hasAdminWallet ? adminAddress : "");
        let user = await db.getUser(key);
        if (!user) {
          user = {
            email: key,
            name: shortAddress(address),
            salt: "",
            hash: "",
            role: expectedRole,
            createdAt: Date.now(),
          };
          await db.createUser(user);
        } else if (user.role !== expectedRole) {
          user = { ...user, role: expectedRole };
          await db.createUser(user);
        }
        const session = startSession(res, randomBytes(32).toString("hex"), user.email);
        await db.createSession(session);
        return send(res, 200, { user: publicUser(user) });
      } catch {
        return send(res, 500, { error: "no se pudo iniciar sesión" });
      }
    }

    if (pathname === "/api/auth/logout") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const token = parseCookies(req.headers.cookie).sid;
      if (token) {
        try {
          const db = await accountStore();
          await db.deleteSession(token);
        } catch {
          /* la sesión ya no existe: igual se borra la cookie */
        }
      }
      res.setHeader("Set-Cookie", "sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
      return send(res, 204, {});
    }

    if (pathname === "/api/auth/me") {
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        return send(res, 200, { user: publicUser(found.user) });
      } catch {
        return send(res, 500, { error: "no se pudo leer la sesión" });
      }
    }

    if (pathname === "/api/mining/config") {
      if (req.method !== "GET") return send(res, 405, { error: "método no permitido" });
      return send(res, 200, { ok: true, ...miningService.config() });
    }

    if (pathname === "/api/mining/mine") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const parsed = await readJson(req);
      if (parsed.tooLarge) return send(res, 413, { error: "cuerpo demasiado grande" });
      if (parsed.invalid) return send(res, 400, { error: "JSON inválido" });
      const reward = rewardFor(parsed.body?.worldId);
      if (!reward) return send(res, 400, { error: "mundo desconocido" });
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        const wallet = (await db.getWallet(found.user.email)) || emptyWallet(found.user.email);
        const now = Date.now();
        if (wallet.lastMine && now - wallet.lastMine < COOLDOWN_MS) {
          return send(res, 429, {
            error: "el taladro se está enfriando",
            retryAfter: Math.ceil((COOLDOWN_MS - (now - wallet.lastMine)) / 1000),
          });
        }
        wallet.balance += reward.net;
        wallet.mined += reward.gross;
        wallet.feePaid += reward.fee;
        wallet.lastMine = now;
        wallet.ledger = [
          { worldId: reward.world.id, gross: reward.gross, fee: reward.fee, net: reward.net, at: now },
          ...wallet.ledger,
        ].slice(0, MAX_LEDGER);
        await db.saveWallet(wallet);
        return send(res, 200, {
          world: reward.world.id,
          gross: reward.gross,
          fee: reward.fee,
          net: reward.net,
          balance: wallet.balance,
          nextMineAt: now + COOLDOWN_MS,
        });
      } catch {
        return send(res, 500, { error: "no se pudo minar" });
      }
    }

    if (pathname === "/api/mining/me") {
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        const wallet = (await db.getWallet(found.user.email)) || emptyWallet(found.user.email);
        return send(res, 200, {
          ...wallet,
          claimable: claimableMpg(wallet),
          nextMineAt: (wallet.lastMine || 0) + COOLDOWN_MS,
        });
      } catch {
        return send(res, 500, { error: "no se pudo leer la billetera" });
      }
    }

    if (pathname === "/api/mining/voucher") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      if (!miningService.status().configured) {
        return send(res, 503, { error: "la minería on-chain no está configurada" });
      }
      const ip = req.socket.remoteAddress || "desconocida";
      if (rateLimited(ip)) return send(res, 429, { error: "demasiadas peticiones" });
      const parsed = await readJson(req);
      if (parsed.tooLarge) return send(res, 413, { error: "cuerpo demasiado grande" });
      if (parsed.invalid) return send(res, 400, { error: "JSON inválido" });
      const user = typeof parsed.body?.user === "string" ? parsed.body.user.trim() : "";
      if (!CONTRACT_ADDRESS_RE.test(user)) return send(res, 400, { error: "wallet inválida" });
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        if (!found.user.address || found.user.address.toLowerCase() !== user.toLowerCase()) {
          return send(res, 403, { error: "la wallet no coincide con la sesión" });
        }
        const wallet = (await db.getWallet(found.user.email)) || emptyWallet(found.user.email);
        const now = Date.now();
        if (wallet.pendingVoucher) {
          const expires = Number(wallet.pendingVoucher.deadline || 0) * 1000;
          if (expires > now) {
            return send(res, 200, { ok: true, reused: true, ...wallet.pendingVoucher });
          }
          // El vale caducó. Las unidades ya quedaron reservadas en `claimed`
          // para que no se puedan firmar dos vales por el mismo minado.
          wallet.pendingVoucher = null;
        }
        const available = claimableMpg(wallet);
        if (available <= 0) {
          return send(res, 400, { error: "no hay mpg pendientes de cobro" });
        }
        const peerId =
          typeof parsed.body?.peerId === "string" && parsed.body.peerId.trim()
            ? parsed.body.peerId.trim().slice(0, 64)
            : found.user.address || found.user.email;
        const nonce =
          typeof parsed.body?.nonce === "string" && parsed.body.nonce.trim()
            ? parsed.body.nonce.trim().slice(0, 64)
            : `${now}-${randomBytes(8).toString("hex")}`;
        const reportHash = reportHashFor(peerId, nonce);
        const voucher = miningService.createVoucher({
          user,
          reportHash,
          units: { relay: available, store: 0, uptime: 0, call: 0, reputation: 0 },
        });
        wallet.claimed = (wallet.claimed || 0) + available;
        wallet.pendingVoucher = { ...voucher, createdAt: now, peerId, nonce };
        await db.saveWallet(wallet);
        return send(res, 200, { ok: true, reused: false, ...wallet.pendingVoucher });
      } catch (error) {
        return send(res, 400, { error: error?.message || "no se pudo firmar el vale" });
      }
    }

    if (pathname === "/api/mining/confirm") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const parsed = await readJson(req);
      if (parsed.tooLarge) return send(res, 413, { error: "cuerpo demasiado grande" });
      if (parsed.invalid) return send(res, 400, { error: "JSON inválido" });
      const reportHash = typeof parsed.body?.reportHash === "string" ? parsed.body.reportHash.trim() : "";
      const txHash = typeof parsed.body?.txHash === "string" ? parsed.body.txHash.trim() : "";
      if (!/^0x[0-9a-fA-F]{64}$/.test(reportHash) || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
        return send(res, 400, { error: "reportHash o txHash inválidos" });
      }
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        const wallet = (await db.getWallet(found.user.email)) || emptyWallet(found.user.email);
        const pending = wallet.pendingVoucher;
        if (!pending || pending.reportHash !== reportHash) {
          return send(res, 409, { error: "no hay un vale pendiente con ese reportHash" });
        }
        if (Number(pending.deadline || 0) * 1000 < Date.now()) {
          wallet.pendingVoucher = null;
          await db.saveWallet(wallet);
          return send(res, 409, { error: "el vale caducó; las unidades quedaron reservadas" });
        }
        wallet.lastClaimTx = txHash;
        wallet.lastClaimAt = Date.now();
        wallet.pendingVoucher = null;
        await db.saveWallet(wallet);
        return send(res, 200, {
          ok: true,
          claimed: wallet.claimed,
          balance: wallet.balance,
          claimable: claimableMpg(wallet),
        });
      } catch {
        return send(res, 500, { error: "no se pudo confirmar el cobro" });
      }
    }

    if (pathname === "/api/admin/summary") {
      if (req.method !== "GET") return send(res, 405, { error: "método no permitido" });
      try {
        const db = await accountStore();
        const found = await currentUser(req, db);
        if (!found) return send(res, 401, { error: "sin sesión" });
        if (found.user.role !== "admin") return send(res, 403, { error: "solo administración" });
        const [users, wallets] = await Promise.all([db.listUsers(), db.listWallets()]);
        const byEmail = new Map(wallets.map((w) => [w.email, w]));
        const rows = users.map((user) => {
          const wallet = byEmail.get(user.email);
          return {
            ...publicUser(user),
            balance: wallet?.balance || 0,
            mined: wallet?.mined || 0,
            feePaid: wallet?.feePaid || 0,
            lastMine: wallet?.lastMine || 0,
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
        return send(res, 200, {
          users: rows,
          totals,
          adminWallet: hasAdminWallet ? adminAddress : null,
          contract: contractInfo(),
          mail: mail.status(),
        });
      } catch {
        return send(res, 500, { error: "no se pudo leer la administración" });
      }
    }

    if (pathname === "/api/leaderboard") {
      if (req.method !== "GET") return send(res, 405, { error: "método no permitido" });
      try {
        const store = await scoreStore();
        if (!store) return send(res, 503, { error: "clasificación no configurada" });
        const limit = clampLimit(searchParams.get("limit"));
        const rows = await store.topScores(limit);
        return send(res, 200, { scores: rows });
      } catch {
        return send(res, 500, { error: "error al consultar la clasificación" });
      }
    }

    if (pathname === "/api/scores") {
      if (req.method !== "POST") return send(res, 405, { error: "método no permitido" });
      const ip = req.socket.remoteAddress || "desconocida";
      if (rateLimited(ip)) return send(res, 429, { error: "demasiadas peticiones" });
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return send(res, 413, { error: "cuerpo demasiado grande" });
      }
      let parsed;
      try {
        parsed = JSON.parse(raw || "{}");
      } catch {
        return send(res, 400, { error: "JSON inválido" });
      }
      const check = validateScore(parsed);
      if (check.error) return send(res, 400, { error: check.error });
      try {
        const store = await scoreStore();
        if (!store) return send(res, 503, { error: "clasificación no configurada" });
        await store.addScore(check.value);
        return send(res, 201, { ok: true });
      } catch {
        return send(res, 500, { error: "no se pudo guardar la puntuación" });
      }
    }

    if (req.method === "GET" || req.method === "HEAD") return serveStatic(res, pathname);
    return send(res, 405, { error: "método no permitido" });
  });

  server.ready = getPool().catch((error) => {
    console.error("No se pudo conectar a PostgreSQL:", error.message);
    throw error;
  });
  server.on("close", () => pool?.end().catch(() => {}));
  return server;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  loadEnv();
  const port = Number(process.env.PORT || 3000);
  const server = createServer();
  server.ready
    .then(() => {
      server.listen(port, () => {
        console.log(`Monopolygon en http://localhost:${port}`);
        console.log(
          process.env.DATABASE_URL
            ? "Clasificación y cuentas guardadas en PostgreSQL."
            : "Sin DATABASE_URL: clasificación desactivada y cuentas en memoria."
        );
      });
    })
    .catch(() => process.exit(1));
}
