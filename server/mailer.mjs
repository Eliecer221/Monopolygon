// Correo saliente de Monopolygon. Sin SMTP configurado el juego sigue
// funcionando: las funciones devuelven "no entregado" en vez de fallar.

import nodemailer from "nodemailer";

const TRUTHY = new Set(["1", "true", "yes", "si", "sí", "on"]);

export function mailConfigFromEnv(env = process.env) {
  const host = String(env.SMTP_HOST || "").trim();
  const rawPort = String(env.SMTP_PORT || "587").trim();
  const port = Number.parseInt(rawPort, 10);
  const secure = TRUTHY.has(String(env.SMTP_SECURE || "").trim().toLowerCase()) || port === 465;
  const user = String(env.SMTP_USER || "");
  const pass = String(env.SMTP_PASS || "");
  const from = String(env.SMTP_FROM || user || "").trim();
  const enabled = Boolean(host && from && Number.isInteger(port) && port > 0 && port <= 65535);
  return { host, port, secure, user, pass, from, enabled };
}

export function createMailer(env = process.env, { transport = null } = {}) {
  const config = mailConfigFromEnv(env);
  let transporter = transport;

  function connection() {
    if (!transporter) {
      transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: config.user ? { user: config.user, pass: config.pass } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
    }
    return transporter;
  }

  return {
    config,
    status() {
      return { enabled: config.enabled, from: config.from || null, host: config.host || null };
    },
    async send({ to, subject, text, html }) {
      if (!config.enabled) return { delivered: false, reason: "smtp no configurado" };
      if (!to || !subject) throw new Error("correo incompleto");
      const info = await connection().sendMail({
        from: config.from,
        to,
        subject,
        text,
        ...(html ? { html } : {}),
      });
      return {
        delivered: true,
        messageId: info?.messageId || null,
        accepted: info?.accepted || [],
      };
    },
  };
}
