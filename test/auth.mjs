// Pruebas de las cuentas por correo, el minado y el panel de administración.
import assert from "node:assert/strict";
import { createServer } from "../server/server.mjs";

const ADMIN = "eliecerdepablos@gmail.com";
const server = createServer({ databaseUrl: "", rateLimit: 1000, adminToken: "test-admin-token" });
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
  assert.equal(status.data.admin, ADMIN);
  assert.equal(status.data.contract.configured, false);
  assert.equal(status.data.contract.adminEmail, ADMIN);
  ok("El servidor anuncia el registro por correo, el correo de administración y el contrato");

  const contractStatus = await call("/api/contract");
  assert.equal(contractStatus.status, 200);
  assert.equal(contractStatus.data.ok, true);
  assert.equal(contractStatus.data.symbol, "MPOLY");
  assert.equal(contractStatus.data.decimals, 18);
  assert.equal(contractStatus.data.configured, false);
  assert.equal(contractStatus.data.adminEmail, ADMIN);
  ok("/api/contract devuelve el token y el correo de administración");

  const badEmail = await call("/api/auth/register", {
    method: "POST",
    body: { email: "sin-arroba", name: "Ana", password: "clave12345" },
  });
  assert.equal(badEmail.status, 400);
  ok("Rechaza correos inválidos");

  const shortPass = await call("/api/auth/register", {
    method: "POST",
    body: { email: "ana@ejemplo.com", name: "Ana", password: "corta" },
  });
  assert.equal(shortPass.status, 400);
  ok("Rechaza contraseñas de menos de 8 caracteres");

  const player = await call("/api/auth/register", {
    method: "POST",
    body: { email: "ana@ejemplo.com", name: "Ana", password: "clave12345" },
  });
  assert.equal(player.status, 201);
  assert.equal(player.data.user.role, "player");
  assert.ok(player.cookie.startsWith("sid="));
  ok("Registra una cuenta de jugador y abre sesión");

  const duplicate = await call("/api/auth/register", {
    method: "POST",
    body: { email: "ana@ejemplo.com", name: "Ana", password: "clave12345" },
  });
  assert.equal(duplicate.status, 409);
  ok("No permite dos cuentas con el mismo correo");

  const wrongPass = await call("/api/auth/login", {
    method: "POST",
    body: { email: "ana@ejemplo.com", password: "otraclave" },
  });
  assert.equal(wrongPass.status, 401);
  ok("Rechaza la contraseña incorrecta");

  const login = await call("/api/auth/login", {
    method: "POST",
    body: { email: "ana@ejemplo.com", password: "clave12345" },
  });
  assert.equal(login.status, 200);
  ok("Inicia sesión con correo y contraseña");

  const me = await call("/api/auth/me", { cookie: login.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, "ana@ejemplo.com");
  ok("La sesión devuelve la cuenta actual");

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

  const adminWithoutToken = await call("/api/auth/register", {
    method: "POST",
    body: { email: ADMIN, name: "Eliecer", password: "clave12345" },
  });
  assert.equal(adminWithoutToken.status, 403);
  ok("No permite registrar el correo admin sin token");

  const adminWrongToken = await call("/api/auth/register", {
    method: "POST",
    body: { email: ADMIN, name: "Eliecer", password: "clave12345", adminToken: "incorrecto" },
  });
  assert.equal(adminWrongToken.status, 403);
  ok("Rechaza un token de administración incorrecto");

  const admin = await call("/api/auth/register", {
    method: "POST",
    body: { email: ADMIN, name: "Eliecer", password: "clave12345", adminToken: "test-admin-token" },
  });
  assert.equal(admin.status, 201);
  assert.equal(admin.data.user.role, "admin");
  ok(`El correo ${ADMIN} se registra como administrador con token`);

  const summary = await call("/api/admin/summary", { cookie: admin.cookie });
  assert.equal(summary.status, 200);
  assert.equal(summary.data.users.length, 2);
  assert.equal(summary.data.totals.fee, 8);
  assert.equal(summary.data.totals.balance, 32);
  assert.equal(summary.data.adminEmail, ADMIN);
  assert.equal(summary.data.contract.configured, false);
  ok("El panel suma usuarios, minado y la caja del 20%");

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

  console.log("\n✅ Pruebas de cuentas, minado y administración superadas");
} finally {
  server.close();
}
