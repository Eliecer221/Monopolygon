// Restablece la clave de la cuenta de administración en MongoDB.
//
// Uso:
//   MONGODB_URI="mongodb+srv://..." npm run admin:reset -- "nueva-clave"
//
// Sin MONGODB_URI las cuentas viven en memoria: reinicia el servidor y registra
// la cuenta de administración desde /cuenta.html.

import { randomBytes, scryptSync } from "node:crypto";
import { MongoClient } from "mongodb";
import { ADMIN_EMAIL } from "../js/mundos.js";

const password = process.argv[2] || "";

if (password.length < 8 || password.length > 72) {
  console.error('Uso: npm run admin:reset -- "contraseña de 8 a 72 caracteres"');
  process.exit(1);
}

const uri = process.env.MONGODB_URI || "";

if (!uri) {
  console.error(
    "Falta MONGODB_URI. Sin MongoDB las cuentas se pierden al reiniciar: " +
      "reinicia el servidor y registra " +
      ADMIN_EMAIL +
      " desde /cuenta.html."
  );
  process.exit(1);
}

const dbName = process.env.MONGODB_DB || "monopoly_taktak";
const salt = randomBytes(16).toString("hex");
const hash = scryptSync(password, salt, 32).toString("hex");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const db = client.db(dbName);
  const result = await db.collection("users").updateOne(
    { _id: ADMIN_EMAIL },
    {
      $set: { salt, hash },
      $setOnInsert: {
        email: ADMIN_EMAIL,
        name: "Administración",
        role: "admin",
        createdAt: Date.now(),
      },
    },
    { upsert: true }
  );
  // Las sesiones abiertas con la clave anterior dejan de valer.
  await db.collection("sessions").deleteMany({ email: ADMIN_EMAIL });
  console.log(
    result.upsertedCount
      ? `Cuenta de administración creada para ${ADMIN_EMAIL}.`
      : `Clave de ${ADMIN_EMAIL} actualizada y sesiones cerradas.`
  );
} catch (error) {
  console.error(`No se pudo conectar con MongoDB: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
