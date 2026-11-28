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
    where = "WHERE tr.patient_id = $1";
  } else if (req.user.role === "doctor") {
    values.push(req.user.id);
    where = "WHERE a.doctor_id = $1";
  }

  const result = await pool.query(
    `SELECT tr.id, tr.appointment_id, tr.answers, tr.priority, tr.summary, tr.reviewed_at, tr.reviewed_by, tr.created_at,
            p.name AS patient_name, d.name AS doctor_name
     FROM triage_records tr
     JOIN appointments a ON a.id = tr.appointment_id
     JOIN users p ON p.id = tr.patient_id
     JOIN users d ON d.id = a.doctor_id
     ${where}
     ORDER BY tr.created_at DESC`,
    values
  );
  res.json(result.rows.map((row) => ({
    ...row,
    id: Number(row.id),
    appointment_id: Number(row.appointment_id)
  })));
  await recordAudit({ userId: req.user.id, action: "triage.list_access", entity: "triage", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

router.post("/", authenticate, authorize("patient"), asyncHandler(async (req, res) => {
  const schema = z.object({
    appointmentId: z.coerce.number().int().positive(),
    answers: z.object({
      breathingDifficulty: z.boolean(),
      chestPain: z.boolean(),
      severeBleeding: z.boolean(),
      fever: z.boolean(),
      painLevel: z.coerce.number().int().min(0).max(10),
      symptoms: z.string().min(3).max(1000)
    })
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Completa todas las preguntas del triaje." });

  const { appointmentId, answers } = parsed.data;
  const appointment = await pool.query(
    `SELECT id, doctor_id FROM appointments
     WHERE id = $1 AND patient_id = $2
       AND status IN ('scheduled', 'confirmed') AND scheduled_at > NOW()`,
    [appointmentId, req.user.id]
  );
  if (!appointment.rows[0]) return res.status(404).json({ message: "El triaje solo se puede asociar a una cita futura activa de tu cuenta." });

  let priority = "routine";
  let summary = "Orientación inicial registrada. Espera la evaluación del profesional.";
  if (answers.breathingDifficulty || answers.chestPain || answers.severeBleeding) {
    priority = "urgent";
    summary = "Se marcaron señales de alarma. El sistema recomienda buscar atención de emergencia inmediata.";
  } else if (answers.fever || answers.painLevel >= 8) {
    priority = "priority";
    summary = "Se recomienda que el personal clínico revise esta solicitud con prioridad.";
  }

  const result = await pool.query(
    `INSERT INTO triage_records (appointment_id, patient_id, answers, priority, summary)
     VALUES ($1, $2, $3::jsonb, $4, $5)
     ON CONFLICT (appointment_id) DO UPDATE
       SET answers = EXCLUDED.answers, priority = EXCLUDED.priority,
           summary = EXCLUDED.summary, reviewed_at = NULL, reviewed_by = NULL, created_at = NOW()
     RETURNING id, appointment_id, priority, summary, created_at`,
    [appointmentId, req.user.id, JSON.stringify(answers), priority, summary]
  );

  await pool.query(
    "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'triage.submitted', 'triage', $2)",
    [req.user.id, result.rows[0].id]
  );
  await createNotification(pool, { recipientId: appointment.rows[0].doctor_id, actorId: req.user.id, type: "triage.submitted", title: "Nueva orientación recibida", body: `Hay una nueva orientación asociada a la cita #${appointmentId}.`, entity: "triage", entityId: result.rows[0].id });
  res.status(201).json(result.rows[0]);
}));

router.patch("/:id/review", authenticate, authorize("doctor", "admin"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Orientación no válida." });
  const result = await pool.query(
    `UPDATE triage_records tr SET reviewed_at = NOW(), reviewed_by = $2
     FROM appointments a WHERE tr.appointment_id = a.id AND tr.id = $1
       AND ($3 = 'admin' OR a.doctor_id = $2)
     RETURNING tr.id, tr.reviewed_at, tr.reviewed_by, tr.patient_id, tr.appointment_id`,
    [id, req.user.id, req.user.role]
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Orientación no encontrada o no asignada a tu cuenta." });
  await pool.query("INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'triage.reviewed', 'triage', $2)", [req.user.id, id]);
  if (Number(result.rows[0].patient_id) !== Number(req.user.id)) {
    await createNotification(pool, { recipientId: result.rows[0].patient_id, actorId: req.user.id, type: "triage.reviewed", title: "Tu orientación fue revisada", body: "El equipo clínico revisó la información que enviaste.", entity: "triage", entityId: id });
  }
  res.json({ id: Number(result.rows[0].id), reviewed_at: result.rows[0].reviewed_at, reviewed_by: Number(result.rows[0].reviewed_by) });
}));

export default router;
