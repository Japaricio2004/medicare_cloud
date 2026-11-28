import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { createNotification } from "../notifications.js";
import { recordAudit } from "../audit.js";

const router = Router();

router.get("/", authenticate, asyncHandler(async (req, res) => {
  const values = [];
  let where = "";
  if (req.user.role === "patient") {
    values.push(req.user.id);
    where = "WHERE a.patient_id = $1";
  } else if (req.user.role === "doctor") {
    values.push(req.user.id);
    where = "WHERE a.doctor_id = $1";
  }

  const result = await pool.query(
    `SELECT a.id, a.scheduled_at, a.reason, a.status, a.created_at,
            p.id AS patient_id, p.name AS patient_name,
            pp.document_number AS patient_document_number,
            d.id AS doctor_id, d.name AS doctor_name,
            dp.specialty,
            tr.priority AS triage_priority,
            c.id AS consultation_id, c.status AS consultation_status
     FROM appointments a
     JOIN users p ON p.id = a.patient_id
     LEFT JOIN patient_profiles pp ON pp.user_id = p.id
     JOIN users d ON d.id = a.doctor_id
     LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
     LEFT JOIN triage_records tr ON tr.appointment_id = a.id
     LEFT JOIN consultations c ON c.appointment_id = a.id
     ${where}
     ORDER BY a.scheduled_at ASC`,
    values
  );

  res.json(result.rows.map((row) => ({
    ...row,
    patient_document_number: req.user.role === "patient" ? undefined : row.patient_document_number,
    id: Number(row.id),
    patient_id: Number(row.patient_id),
    doctor_id: Number(row.doctor_id),
    consultation_id: row.consultation_id ? Number(row.consultation_id) : null
  })));
  await recordAudit({ userId: req.user.id, action: "appointment.list_access", entity: "appointment", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

router.post("/", authenticate, authorize("patient"), asyncHandler(async (req, res) => {
  const schema = z.object({
    doctorId: z.coerce.number().int().positive(),
    scheduledAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().min(5).max(500)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Completa correctamente los datos de la cita." });

  const { doctorId, scheduledAt, reason } = parsed.data;
  const date = new Date(scheduledAt);
  if (date <= new Date()) return res.status(400).json({ message: "Selecciona una fecha futura." });
  if (date.getUTCMinutes() % 30 !== 0 || date.getUTCSeconds() !== 0 || date.getUTCMilliseconds() !== 0) {
    return res.status(400).json({ message: "Selecciona un horario en intervalos de 30 minutos." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lockKeys = [`appointment:doctor:${doctorId}`, `appointment:patient:${req.user.id}`].sort();
    for (const key of lockKeys) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
    }
    const doctor = await client.query("SELECT id FROM users WHERE id = $1 AND role = 'doctor' AND is_active = TRUE", [doctorId]);
    if (!doctor.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "El médico seleccionado no existe." });
    }
    if (date <= new Date()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "Selecciona una fecha futura." });
    }

    const doctorConflict = await client.query(
      `SELECT id FROM appointments
       WHERE doctor_id = $1 AND status <> 'cancelled'
         AND scheduled_at > $2::timestamptz - INTERVAL '30 minutes'
         AND scheduled_at < $2::timestamptz + INTERVAL '30 minutes'
       LIMIT 1`,
      [doctorId, date]
    );
    if (doctorConflict.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Ese horario ya no está disponible para el profesional. Selecciona otra hora." });
    }
    const patientConflict = await client.query(
      `SELECT id FROM appointments
       WHERE patient_id = $1 AND status <> 'cancelled'
         AND scheduled_at > $2::timestamptz - INTERVAL '30 minutes'
         AND scheduled_at < $2::timestamptz + INTERVAL '30 minutes'
       LIMIT 1`,
      [req.user.id, date]
    );
    if (patientConflict.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Ya tienes otra cita en ese horario. Elige una hora distinta." });
    }

    const result = await client.query(
      `INSERT INTO appointments (patient_id, doctor_id, scheduled_at, reason)
       VALUES ($1, $2, $3, $4)
       RETURNING id, patient_id, doctor_id, scheduled_at, reason, status`,
      [req.user.id, doctorId, date, reason]
    );
    await client.query(
      "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'appointment.created', 'appointment', $2)",
      [req.user.id, result.rows[0].id]
    );
    await createNotification(client, { recipientId: doctorId, actorId: req.user.id, type: "appointment.created", title: "Nueva solicitud de cita", body: `${req.user.name} solicitó una cita: ${reason}`, entity: "appointment", entityId: result.rows[0].id });
    await client.query("COMMIT");
    res.status(201).json({ ...result.rows[0], id: Number(result.rows[0].id), patient_id: Number(result.rows[0].patient_id), doctor_id: Number(result.rows[0].doctor_id) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}));

router.patch("/:id/status", authenticate, authorize("patient", "doctor", "admin"), asyncHandler(async (req, res) => {
  const schema = z.object({
    status: z.enum(["scheduled", "confirmed", "completed", "cancelled"])
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Estado no válido." });
  if (req.user.role === "patient" && parsed.data.status !== "cancelled") {
    return res.status(403).json({ message: "El paciente solo puede cancelar una cita propia." });
  }

  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Cita no válida." });
  const values = [parsed.data.status, id];
  let ownership = "";
  if (req.user.role === "doctor") {
    values.push(req.user.id);
    ownership = "AND doctor_id = $3";
  } else if (req.user.role === "patient") {
    values.push(req.user.id);
    ownership = "AND patient_id = $3 AND scheduled_at > NOW()";
  }

  const allowed = req.user.role === "patient"
    ? "AND status IN ('scheduled', 'confirmed')"
    : "AND ((status = 'scheduled' AND $1 IN ('confirmed', 'cancelled')) OR (status = 'confirmed' AND $1 IN ('completed', 'cancelled')))";

  const result = await pool.query(
    `UPDATE appointments SET status = $1
     WHERE id = $2 ${ownership} ${allowed}
     RETURNING id, status`,
    values
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Cita no encontrada o no autorizada." });
  const appointmentPeople = await pool.query("SELECT patient_id, doctor_id FROM appointments WHERE id = $1", [id]);
  const people = appointmentPeople.rows[0];
  const recipientIds = [...new Set([Number(people.patient_id), Number(people.doctor_id)])].filter(personId => personId !== Number(req.user.id));
  const statusText = ({ scheduled: "programada", confirmed: "confirmada", completed: "completada", cancelled: "cancelada" })[parsed.data.status];
  for (const recipientId of recipientIds) {
    await createNotification(pool, { recipientId, actorId: req.user.id, type: `appointment.${parsed.data.status}`, title: "Actualización de cita", body: `La cita #${id} fue marcada como ${statusText}.`, entity: "appointment", entityId: id });
  }
  await pool.query(
    "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, $2, 'appointment', $3)",
    [req.user.id, `appointment.${parsed.data.status}`, id]
  );
  res.json(result.rows[0]);
}));

export default router;
