import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { pool } from "./pool.js";

dotenv.config();

if (process.env.SEED_SAMPLE_ACCOUNTS !== "true") {
  console.log("Carga de cuentas de ejemplo omitida por configuración.");
  await pool.end();
  process.exit(0);
}

const demoPassword = "Demo123!";
const passwordHash = await bcrypt.hash(demoPassword, 12);

async function upsertUser({ name, email, role, phone }) {
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, phone)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [name, email, passwordHash, role, phone]
  );
  if (result.rows[0]) return Number(result.rows[0].id);
  const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  return Number(existing.rows[0].id);
}

try {
  await pool.query("BEGIN");

  const existingAdmin = await pool.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  const adminId = existingAdmin.rows[0]
    ? Number(existingAdmin.rows[0].id)
    : await upsertUser({
        name: process.env.ADMIN_NAME?.trim() || "Administración MediCare",
        email: process.env.ADMIN_EMAIL?.trim().toLowerCase() || "admin@medicare.test",
        role: "admin",
        phone: "999 111 222"
      });

  const doctor1Id = await upsertUser({
    name: "Dra. Valeria Rojas",
    email: "doctora@medicare.test",
    role: "doctor",
    phone: "999 222 333"
  });
  const doctor2Id = await upsertUser({
    name: "Dr. Mateo Salazar",
    email: "doctor2@medicare.test",
    role: "doctor",
    phone: "999 333 444"
  });

  const patient1Id = await upsertUser({
    name: "Andrea Torres",
    email: "paciente@medicare.test",
    role: "patient",
    phone: "999 444 555"
  });
  const patient2Id = await upsertUser({
    name: "Luis Mendoza",
    email: "paciente2@medicare.test",
    role: "patient",
    phone: "999 555 666"
  });

  await pool.query(
    `INSERT INTO doctor_profiles (user_id, specialty, license_number)
     VALUES ($1, 'Medicina general', 'CMP-DEMO-001'), ($2, 'Pediatría', 'CMP-DEMO-002')
     ON CONFLICT (user_id) DO UPDATE SET specialty = EXCLUDED.specialty`,
    [doctor1Id, doctor2Id]
  );

  await pool.query(
    `INSERT INTO patient_profiles (user_id, birth_date, document_number)
     VALUES ($1, '1998-04-12', '90000001'), ($2, '1992-09-20', '90000002')
     ON CONFLICT (user_id) DO UPDATE
       SET document_number = CASE
         WHEN patient_profiles.document_number LIKE 'DEMO-%' OR patient_profiles.document_number IS NULL
         THEN EXCLUDED.document_number ELSE patient_profiles.document_number END`,
    [patient1Id, patient2Id]
  );

  const existing = await pool.query("SELECT COUNT(*)::int AS total FROM appointments");
  if (existing.rows[0].total === 0) {
    const firstDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    firstDate.setHours(10, 0, 0, 0);
    const secondDate = new Date(Date.now() + 48 * 60 * 60 * 1000);
    secondDate.setHours(15, 30, 0, 0);
    const thirdDate = new Date(Date.now() + 72 * 60 * 60 * 1000);
    thirdDate.setHours(9, 0, 0, 0);

    const a1 = await pool.query(
      `INSERT INTO appointments (patient_id, doctor_id, scheduled_at, reason, status)
       VALUES ($1, $2, $3, 'Control general de rutina', 'confirmed') RETURNING id`,
      [patient1Id, doctor1Id, firstDate]
    );
    await pool.query(
      `INSERT INTO appointments (patient_id, doctor_id, scheduled_at, reason, status)
       VALUES ($1, $2, $3, 'Consulta de orientación', 'scheduled')`,
      [patient1Id, doctor2Id, secondDate]
    );
    await pool.query(
      `INSERT INTO appointments (patient_id, doctor_id, scheduled_at, reason, status)
       VALUES ($1, $2, $3, 'Evaluación general', 'scheduled')`,
      [patient2Id, doctor1Id, thirdDate]
    );

    await pool.query(
      `INSERT INTO triage_records (appointment_id, patient_id, answers, priority, summary)
       VALUES ($1, $2, $3::jsonb, 'routine', 'Registro ficticio de demostración')`,
      [a1.rows[0].id, patient1Id, JSON.stringify({
        breathingDifficulty: false,
        chestPain: false,
        severeBleeding: false,
        fever: false,
        painLevel: 2,
        symptoms: "Control general"
      })]
    );
  }

  await pool.query("COMMIT");
  console.log("Datos de demostración creados.");
  console.log("La contraseña Demo123! se aplica solo a cuentas creadas por primera vez.");
  console.log("admin@medicare.test | doctora@medicare.test | doctor2@medicare.test");
  console.log("paciente@medicare.test | paciente2@medicare.test");
} catch (error) {
  await pool.query("ROLLBACK");
  console.error("Error creando datos de demostración:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
