// Pruebas del correo SMTP: configuración, correo de prueba y entrega real.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Wallet } from "ethers";
import { createServer } from "../server/server.mjs";
import { createMailer, mailConfigFromEnv } from "../server/mailer.mjs";
import { loadEnv } from "../server/load-env.mjs";
import { walletLogin } from "./wallet-login.mjs";

const ADMIN = "eliecerdepablos@gmail.com";

function fakeMailer() {
  const sent = [];
  return {
    sent,
    status: () => ({ enabled: true, from: "no-reply@monopolygon.test", host: "smtp.test" }),
    async send(message) {
      sent.push(message);
      return { delivered: true, messageId: `msg-${sent.length}`, accepted: [message.to] };
    },
  };
}

function brokenMailer() {
  return {
    status: () => ({ enabled: true, from: "no-reply@monopolygon.test", host: "smtp.test" }),
    async send() {
      throw new Error("smtp caído");
    },
  };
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

function ok(name) {
  console.log(`✓ ${name}`);
}

const disabled = mailConfigFromEnv({});
assert.equal(disabled.enabled, false);
const enabled = mailConfigFromEnv({
  SMTP_HOST: "smtp.ejemplo.com",
  SMTP_PORT: "465",
  SMTP_USER: "cuenta@ejemplo.com",
  SMTP_PASS: "secreto",
  SMTP_FROM: "Monopolygon <no-reply@ejemplo.com>",
});
assert.equal(enabled.enabled, true);
assert.equal(enabled.secure, true);
assert.equal(enabled.from, "Monopolygon <no-reply@ejemplo.com>");
ok("La configuración SMTP detecta cuándo está activa y usa SSL en el puerto 465");

const admin = Wallet.createRandom();
const player = Wallet.createRandom();
const mailer = fakeMailer();
const server = createServer({ uri: "", rateLimit: 1000, mailer, adminWallet: admin.address });
const base = await start(server);

try {
  const status = await call(base, "/api/auth/status");
  assert.equal(status.data.mail.enabled, true);
  assert.equal(status.data.mail.from, "no-reply@monopolygon.test");
  ok("/api/auth/status anuncia el correo SMTP configurado");

  const playerLogin = await walletLogin(base, player);
  const forbidden = await call(base, "/api/email/test", {
    method: "POST",
    cookie: playerLogin.cookie,
  });
  assert.equal(forbidden.status, 403);
  ok("Un jugador no puede enviar el correo de prueba");

  const adminLogin = await walletLogin(base, admin);
  assert.equal(adminLogin.user.role, "admin");
  const sent = await call(base, "/api/email/test", { method: "POST", cookie: adminLogin.cookie });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.delivered, true);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, ADMIN);
  assert.match(mailer.sent[0].subject, /Prueba de correo/);
  ok("La wallet admin envía el correo de prueba al correo de administración");
} finally {
  server.close();
}

const brokenServer = createServer({
  uri: "",
  rateLimit: 1000,
  mailer: brokenMailer(),
  adminWallet: admin.address,
});
const brokenBase = await start(brokenServer);
try {
  const adminLogin = await walletLogin(brokenBase, admin);
  const broken = await call(brokenBase, "/api/email/test", {
    method: "POST",
    cookie: adminLogin.cookie,
  });
  assert.equal(broken.status, 503);
  assert.match(broken.data.error, /smtp caído/);
  ok("Si el SMTP falla, el correo de prueba responde 503");
} finally {
  brokenServer.close();
}

function startSmtpServer() {
  const messages = [];
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    socket.write("220 localhost ESMTP\r\n");
    let buffer = "";
    let inData = false;
    let data = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          messages.push(data);
          data = "";
          inData = false;
          socket.write("250 2.0.0 Ok: queued\r\n");
          continue;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) socket.write("250-localhost\r\n250 HELP\r\n");
        else if (upper.startsWith("HELO")) socket.write("250 localhost\r\n");
        else if (upper.startsWith("MAIL FROM")) socket.write("250 2.1.0 Ok\r\n");
        else if (upper.startsWith("RCPT TO")) socket.write("250 2.1.5 Ok\r\n");
        else if (upper.startsWith("DATA")) {
          inData = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper.startsWith("QUIT")) {
          socket.write("221 Bye\r\n");
          socket.end();
        } else {
          socket.write("250 Ok\r\n");
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port, messages });
    });
  });
}

const smtp = await startSmtpServer();
try {
  const realMailer = createMailer({
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.port),
    SMTP_FROM: "Monopolygon <no-reply@ejemplo.com>",
  });
  const result = await realMailer.send({
    to: "ana@ejemplo.com",
    subject: "Hola desde Monopolygon",
    text: "Cuerpo de prueba",
  });
  assert.equal(result.delivered, true);
  assert.equal(smtp.messages.length, 1);
  assert.match(smtp.messages[0], /Subject: Hola desde Monopolygon/);
  assert.match(smtp.messages[0], /Cuerpo de prueba/);
  ok("nodemailer entrega un correo real contra un SMTP local");
} finally {
  smtp.server.close();
}

const envFile = path.join(os.tmpdir(), `monopolygon-env-${process.pid}.env`);
await fs.writeFile(envFile, 'MONOPOLYGON_TEST_EMAIL="hola@ejemplo.com"\nMONOPOLYGON_TEST_EMAIL_EXISTING="archivo"\n');
process.env.MONOPOLYGON_TEST_EMAIL_EXISTING = "entorno";
loadEnv(envFile);
assert.equal(process.env.MONOPOLYGON_TEST_EMAIL, "hola@ejemplo.com");
assert.equal(process.env.MONOPOLYGON_TEST_EMAIL_EXISTING, "entorno");
await fs.unlink(envFile);
delete process.env.MONOPOLYGON_TEST_EMAIL;
delete process.env.MONOPOLYGON_TEST_EMAIL_EXISTING;
ok(".env carga el correo y respeta las variables ya definidas en el entorno");

console.log("\n✅ Pruebas de correo SMTP superadas");
