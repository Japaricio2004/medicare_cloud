import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { createNotification } from "../notifications.js";
import { recordAudit } from "../audit.js";

const router = Router();

router.get("/", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, LOWER(SPLIT_PART(u.email, '@', 1)) AS username, u.phone, u.is_active, u.created_at, dp.specialty, dp.license_number,
            pp.document_number AS patient_document_number, pp.birth_date
     FROM users u
     LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
     LEFT JOIN patient_profiles pp ON pp.user_id = u.id
     ORDER BY CASE u.role WHEN 'admin' THEN 1 WHEN 'doctor' THEN 2 ELSE 3 END, u.name`
  );
  res.json(result.rows.map((row) => ({ ...row, id: Number(row.id) })));
  await recordAudit({ userId: req.user.id, action: "user.directory_access", entity: "user", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

const createUserSchema = z.object({
  name: z.string().trim().min(3).max(120),
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(72),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(["patient", "doctor"]),
  documentNumber: z.string().regex(/^\d{8}$/).optional(),
  specialty: z.string().trim().max(120).optional(),
  licenseNumber: z.string().trim().max(60).optional(),
  birthDate: z.string().date().optional()
});

router.post("/", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Revisa los datos. La contrasena debe tener al menos 8 caracteres." });
  }

  const { name, email, password, phone, role, specialty, documentNumber, licenseNumber, birthDate } = parsed.data;
  if (role === "patient" && !documentNumber) return res.status(400).json({ message: "Ingresa el DNI de 8 dígitos del paciente." });
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, LOWER($2), $3, $4, $5)
       RETURNING id, name, email, role, phone, is_active, created_at`,
      [name, email, passwordHash, role, phone || null]
    );
    const user = { ...inserted.rows[0], id: Number(inserted.rows[0].id), username: role === "doctor" ? email.split("@")[0].toLowerCase() : null };

    if (role === "doctor") {
      await client.query(
        "INSERT INTO doctor_profiles (user_id, specialty, license_number) VALUES ($1, $2, $3)",
        [user.id, specialty || "Medicina general", licenseNumber || null]
      );
      user.specialty = specialty || "Medicina general";
      user.license_number = licenseNumber || null;
    } else {
      await client.query("INSERT INTO patient_profiles (user_id, document_number, birth_date) VALUES ($1, $2, $3)", [user.id, documentNumber, birthDate || null]);
    }

    await client.query(
      "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'user.created', 'user', $2)",
      [Number(req.user.id), user.id]
    );
    await client.query("COMMIT");
    res.status(201).json(user);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") {
      return res.status(409).json({ message: "Ya existe una cuenta con ese correo, usuario o DNI." });
    }
    throw error;
  } finally {
    client.release();
  }
}));

router.patch("/:id/status", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ message: "Solicitud de estado no válida." });
  }
  if (id === Number(req.user.id)) {
    return res.status(400).json({ message: "No puedes desactivar tu propia cuenta." });
  }
  const target = await pool.query("SELECT id, role, is_active FROM users WHERE id = $1", [id]);
  if (!target.rows[0]) return res.status(404).json({ message: "Usuario no encontrado." });
  if (!parsed.data.isActive && target.rows[0].role === "admin") {
    const activeAdmins = await pool.query("SELECT COUNT(*)::int AS total FROM users WHERE role = 'admin' AND is_active = TRUE");
    if (activeAdmins.rows[0].total <= 1) return res.status(409).json({ message: "Debe quedar al menos un administrador activo." });
  }
  const result = await pool.query(
    "UPDATE users SET is_active = $1 WHERE id = $2 RETURNING id, is_active",
    [parsed.data.isActive, id]
  );
  await pool.query(
    `INSERT INTO audit_logs (user_id, action, entity, entity_id, metadata)
     VALUES ($1, $2, 'user', $3, $4::jsonb)`,
    [req.user.id, parsed.data.isActive ? "user.activated" : "user.deactivated", id, JSON.stringify({ previousStatus: target.rows[0].is_active })]
  );
  res.json({ ...result.rows[0], id: Number(result.rows[0].id) });
}));

router.patch("/:id", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    name: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(180),
    role: z.enum(["patient", "doctor", "admin"]).optional(),
    phone: z.string().trim().max(30).optional().nullable(),
    documentNumber: z.string().regex(/^\d{8}$/).optional(),
    birthDate: z.string().date().optional().nullable(),
    specialty: z.string().trim().min(2).max(120).optional(),
    licenseNumber: z.string().trim().max(60).optional().nullable()
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) return res.status(400).json({ message: "Revisa los datos del usuario." });
  const existing = await pool.query("SELECT id, role FROM users WHERE id = $1", [id]);
  if (!existing.rows[0]) return res.status(404).json({ message: "Usuario no encontrado." });
  const nextRole = parsed.data.role || existing.rows[0].role;
  if (nextRole === "admin" && existing.rows[0].role !== "admin") return res.status(403).json({ message: "No puedes asignar el rol de administrador desde el directorio." });
  if (existing.rows[0].role === "admin" && nextRole !== "admin") return res.status(403).json({ message: "No se puede cambiar el rol de una cuenta administradora." });
  if (nextRole === "patient" && !parsed.data.documentNumber) return res.status(400).json({ message: "El paciente debe tener un DNI de 8 dígitos." });
  if (nextRole === "doctor" && !parsed.data.specialty) return res.status(400).json({ message: "El profesional debe tener una especialidad." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      "UPDATE users SET name = $1, email = LOWER($2), phone = $3, role = $4 WHERE id = $5 RETURNING id, name, email, phone, role",
      [parsed.data.name, parsed.data.email, parsed.data.phone || null, nextRole, id]
    );
    if (nextRole === "patient") {
      await client.query(
        `INSERT INTO patient_profiles (user_id, document_number, birth_date) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET document_number = EXCLUDED.document_number, birth_date = EXCLUDED.birth_date`,
        [id, parsed.data.documentNumber, parsed.data.birthDate || null]
      );
    } else if (nextRole === "doctor") {
      await client.query(
        `INSERT INTO doctor_profiles (user_id, specialty, license_number) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET specialty = EXCLUDED.specialty, license_number = EXCLUDED.license_number`,
        [id, parsed.data.specialty, parsed.data.licenseNumber || null]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (user_id, action, entity, entity_id, metadata)
       VALUES ($1, $2, 'user', $3, $4::jsonb)`,
      [req.user.id, existing.rows[0].role === nextRole ? "user.updated" : "user.role_changed", id, JSON.stringify({ previousRole: existing.rows[0].role, role: nextRole })]
    );
    if (existing.rows[0].role !== nextRole) {
      const roleName = nextRole === "doctor" ? "Profesional médico" : "Paciente";
      await createNotification(client, { recipientId: id, actorId: req.user.id, type: "user.role_changed", title: "Perfil de acceso actualizado", body: `Tu cuenta ahora tiene el perfil ${roleName}. Cierra sesión e ingresa nuevamente.`, entity: "user", entityId: id });
    }
    await client.query("COMMIT");
    res.json({ ...updated.rows[0], id: Number(updated.rows[0].id) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") return res.status(409).json({ message: "Ya existe otra cuenta con ese correo, usuario o DNI." });
    throw error;
  } finally { client.release(); }
}));

export default router;
