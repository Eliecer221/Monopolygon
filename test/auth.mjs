// Pruebas de la sesión con wallet, el minado y el panel de administración.
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { createServer } from "../server/server.mjs";
import { walletLogin } from "./wallet-login.mjs";

const player = Wallet.createRandom();
const admin = Wallet.createRandom();
const adminAddress = admin.address.toLowerCase();
const server = createServer({ databaseUrl: "", rateLimit: 1000, adminWallet: admin.address });
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json();
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, data, cookie: setCookie ? setCookie.split(";")[0] : "" };
}

function ok(name) {
  console.log(`✓ ${name}`);
}

try {
  const status = await call("/api/auth/status");
  assert.equal(status.status, 200);
  assert.equal(status.data.ok, true);
  assert.equal(status.data.admin, adminAddress);
  assert.equal(status.data.contract.configured, false);
  assert.equal(status.data.contract.adminWallet, adminAddress);
  ok("El servidor anuncia la wallet admin y el contrato");

  const contractStatus = await call("/api/contract");
  assert.equal(contractStatus.status, 200);
  assert.equal(contractStatus.data.symbol, "MPOLY");
  assert.equal(contractStatus.data.decimals, 18);
  assert.equal(contractStatus.data.adminWallet, adminAddress);
  ok("/api/contract devuelve el token y la wallet de administración");

  const badAddress = await call("/api/auth/nonce", {
    method: "POST",
    body: { address: "0x123" },
  });
  assert.equal(badAddress.status, 400);
  ok("Rechaza direcciones de wallet inválidas");

  const noNonce = await call("/api/auth/wallet", {
    method: "POST",
    body: { address: player.address, signature: `0x${"11".repeat(65)}` },
  });
  assert.equal(noNonce.status, 400);
  ok("Sin mensaje previo no se puede abrir sesión");

  const nonceRes = await call("/api/auth/nonce", {
    method: "POST",
    body: { address: player.address },
  });
  assert.equal(nonceRes.status, 200);
  assert.match(nonceRes.data.message, /Nonce:/);
  const wrongSignature = await Wallet.createRandom().signMessage(nonceRes.data.message);
  const wrong = await call("/api/auth/wallet", {
    method: "POST",
    body: { address: player.address, signature: wrongSignature },
  });
  assert.equal(wrong.status, 401);
  ok("Rechaza una firma que no es de esa wallet");

  const login = await walletLogin(base, player);
  assert.equal(login.status, 200);
  assert.equal(login.user.address, player.address.toLowerCase());
  assert.equal(login.user.role, "player");
  assert.ok(login.cookie.startsWith("sid="));
  ok("La wallet firma el mensaje y abre sesión de jugador");

  const reused = await call("/api/auth/wallet", {
    method: "POST",
    body: { address: player.address, signature: wrongSignature },
  });
  assert.equal(reused.status, 400);
  ok("El mensaje de firma solo se puede usar una vez");

  const me = await call("/api/auth/me", { cookie: login.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.address, player.address.toLowerCase());
  assert.equal(me.data.user.email, undefined);
  ok("La sesión devuelve la wallet actual y ningún correo");

  const anonymous = await call("/api/auth/me");
  assert.equal(anonymous.status, 401);
  ok("Sin sesión no hay cuenta");

  const mineAnon = await call("/api/mining/mine", {
    method: "POST",
    body: { worldId: "cripto" },
  });
  assert.equal(mineAnon.status, 401);
  ok("Sin sesión no se puede minar");

  const badWorld = await call("/api/mining/mine", {
    method: "POST",
    cookie: login.cookie,
    body: { worldId: "marte" },
  });
  assert.equal(badWorld.status, 400);
  ok("Rechaza mundos que no existen");

  const mined = await call("/api/mining/mine", {
    method: "POST",
    cookie: login.cookie,
    body: { worldId: "cripto" },
  });
  assert.equal(mined.status, 200);
  assert.equal(mined.data.gross, 40);
  assert.equal(mined.data.fee, 8);
  assert.equal(mined.data.net, 32);
  assert.equal(mined.data.balance, 32);
  ok("Minar en Ciudadela Satoshi da 40 mpg: 32 al jugador y 8 a la caja del 20%");

  const cooling = await call("/api/mining/mine", {
    method: "POST",
    cookie: login.cookie,
    body: { worldId: "cripto" },
  });
  assert.equal(cooling.status, 429);
  assert.ok(cooling.data.retryAfter > 0);
  ok("El taladro respeta el enfriamiento de 60 segundos");

  const forbidden = await call("/api/admin/summary", { cookie: login.cookie });
  assert.equal(forbidden.status, 403);
  ok("Un jugador no entra al panel de administración");

  const adminLogin = await walletLogin(base, admin);
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.user.role, "admin");
  ok("La wallet configurada como ADMIN_WALLET entra como administrador");

  const summary = await call("/api/admin/summary", { cookie: adminLogin.cookie });
  assert.equal(summary.status, 200);
  assert.equal(summary.data.users.length, 2);
  assert.equal(summary.data.totals.fee, 8);
  assert.equal(summary.data.totals.balance, 32);
  assert.equal(summary.data.adminWallet, adminAddress);
  assert.equal(summary.data.contract.configured, false);
  ok("El panel suma wallets, minado y la caja del 20%");

  const configured = createServer({
    uri: "",
    rateLimit: 1000,
    contractAddress: `0x${"ab".repeat(20)}`,
    chainId: "80002",
    explorerUrl: "https://amoy.polygonscan.com",
  });
  await new Promise((resolve) => configured.listen(0, resolve));
  const configuredBase = `http://127.0.0.1:${configured.address().port}`;
  try {
    const res = await fetch(`${configuredBase}/api/contract`);
    const data = await res.json();
    assert.equal(data.configured, true);
    assert.equal(data.address, `0x${"ab".repeat(20)}`);
    assert.equal(data.chainId, 80002);
    assert.equal(data.network, "Polygon Amoy");
    assert.equal(data.explorer, "https://amoy.polygonscan.com");
    ok("Con MPOLY_CONTRACT_ADDRESS el servidor publica la red y la dirección");
  } finally {
    configured.close();
  }

  console.log("\n✅ Pruebas de sesión con wallet, minado y administración superadas");
} finally {
  server.close();
}
