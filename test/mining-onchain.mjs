// Pruebas de los endpoints de minería on-chain: configuración, vale firmado,
// reutilización, confirmación y errores. No toca ninguna red.
import assert from "node:assert/strict";
import { Wallet, getBytes, verifyMessage } from "ethers";
import { createServer } from "../server/server.mjs";
import { createMiningService, voucherDigest } from "../server/voucher.mjs";
import { walletLogin } from "./wallet-login.mjs";

const ADMIN = "eliecerdepablos@gmail.com";
const CONTRACT = `0x${"ab".repeat(20)}`;
const PLAYER = new Wallet(`0x${"44".repeat(32)}`);
const USER_WALLET = PLAYER.address;
const SIGNER_KEY = `0x${"33".repeat(32)}`;
const SIGNER = new Wallet(SIGNER_KEY);

function ok(name) {
  console.log(`✓ ${name}`);
}

async function start(server) {
  await new Promise((resolve) => server.listen(0, resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function call(base, path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json();
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, data, cookie: setCookie ? setCookie.split(";")[0] : "" };
}

const mining = createMiningService({
  CHAIN_ID: "137",
  MINING_CONTRACT: CONTRACT,
  REPORT_SIGNER_KEY: SIGNER_KEY,
  VOUCHER_TTL_SECONDS: "600",
});
const server = createServer({ uri: "", rateLimit: 1000, mining });
const base = await start(server);

try {
  const config = await call(base, "/api/mining/config");
  assert.equal(config.status, 200);
  assert.equal(config.data.configured, true);
  assert.equal(config.data.chainId, 137);
  assert.equal(config.data.contract, CONTRACT);
  assert.equal(config.data.reportSigner, SIGNER.address);
  assert.equal(config.data.weights.relay, 5);
  ok("GET /api/mining/config anuncia contrato, firmante y pesos");

  const player = await walletLogin(base, PLAYER);
  assert.equal(player.status, 200);
  const cookie = player.cookie;

  const anonymous = await call(base, "/api/mining/voucher", {
    method: "POST",
    body: { user: USER_WALLET },
  });
  assert.equal(anonymous.status, 401);
  ok("Sin sesión no se puede pedir un vale");

  const other = await walletLogin(base, Wallet.createRandom());
  const mismatched = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie: other.cookie,
    body: { user: USER_WALLET },
  });
  assert.equal(mismatched.status, 403);
  ok("No se puede pedir un vale para otra wallet");

  const noMining = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie,
    body: { user: USER_WALLET },
  });
  assert.equal(noMining.status, 400);
  ok("Sin mpg minados no hay vale");

  const mined = await call(base, "/api/mining/mine", {
    method: "POST",
    cookie,
    body: { worldId: "cripto" },
  });
  assert.equal(mined.status, 200);
  assert.equal(mined.data.balance, 32);

  const badWallet = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie,
    body: { user: "0x1234" },
  });
  assert.equal(badWallet.status, 400);
  ok("Rechaza una wallet inválida");

  const voucher = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie,
    body: { user: USER_WALLET, peerId: "onchain@ejemplo.com", nonce: "nonce-1" },
  });
  assert.equal(voucher.status, 200);
  assert.equal(voucher.data.units.relay, 32);
  assert.equal(voucher.data.user, USER_WALLET);
  assert.equal(voucher.data.contract, CONTRACT);
  assert.equal(voucher.data.chainId, 137);
  assert.equal(verifyMessage(getBytes(voucher.data.digest), voucher.data.signature), SIGNER.address);
  assert.equal(
    voucher.data.digest,
    voucherDigest({
      chainId: 137,
      contract: CONTRACT,
      user: USER_WALLET,
      reportHash: voucher.data.reportHash,
      units: voucher.data.units,
      deadline: voucher.data.deadline,
    })
  );
  ok("El vale firma los 32 mpg y verifyMessage recupera al oráculo");

  const reserved = await call(base, "/api/mining/me", { cookie });
  assert.equal(reserved.data.claimed, 32);
  assert.equal(reserved.data.claimable, 0);
  assert.ok(reserved.data.pendingVoucher);
  ok("El vale reserva los 32 mpg para impedir dos cobros del mismo minado");

  const reused = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie,
    body: { user: USER_WALLET },
  });
  assert.equal(reused.status, 200);
  assert.equal(reused.data.reused, true);
  assert.equal(reused.data.reportHash, voucher.data.reportHash);
  ok("El mismo vale se reutiliza mientras no caduque");

  const wrongConfirm = await call(base, "/api/mining/confirm", {
    method: "POST",
    cookie,
    body: { reportHash: `0x${"00".repeat(32)}`, txHash: `0x${"11".repeat(32)}` },
  });
  assert.equal(wrongConfirm.status, 409);
  ok("No se confirma un reportHash que no está pendiente");

  const confirm = await call(base, "/api/mining/confirm", {
    method: "POST",
    cookie,
    body: { reportHash: voucher.data.reportHash, txHash: `0x${"22".repeat(32)}` },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.data.claimed, 32);
  assert.equal(confirm.data.claimable, 0);
  ok("Confirmar el cobro marca los 32 mpg como cobrados");

  const empty = await call(base, "/api/mining/voucher", {
    method: "POST",
    cookie,
    body: { user: USER_WALLET },
  });
  assert.equal(empty.status, 400);
  ok("Tras cobrar no quedan mpg pendientes");

  const me = await call(base, "/api/mining/me", { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.claimed, 32);
  assert.equal(me.data.claimable, 0);
  assert.equal(me.data.pendingVoucher, null);
  ok("GET /api/mining/me muestra lo cobrado y lo pendiente");
} finally {
  server.close();
}

const offServer = createServer({ uri: "", rateLimit: 1000, mining: createMiningService({}) });
const offBase = await start(offServer);
try {
  const config = await call(offBase, "/api/mining/config");
  assert.equal(config.status, 200);
  assert.equal(config.data.configured, false);
  const admin = await walletLogin(offBase, Wallet.createRandom());
  const voucher = await call(offBase, "/api/mining/voucher", {
    method: "POST",
    cookie: admin.cookie,
    body: { user: USER_WALLET },
  });
  assert.equal(voucher.status, 503);
  ok("Sin MINING_CONTRACT/REPORT_SIGNER_KEY el vale responde 503");
} finally {
  offServer.close();
}

console.log("\n✅ Minería on-chain con vales verificada");
