import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { createNotification } from "../notifications.js";
import { recordAudit } from "../audit.js";

const router = Router();

router.get("/", authenticate, authorize("patient", "doctor"), asyncHandler(async (req, res) => {
  const isPatient = req.user.role === "patient";
  const result = isPatient
    ? await pool.query(
      `SELECT r.id, r.appointment_id, r.summary, r.assessment, r.plan, r.published_at,
              a.scheduled_at, a.reason, d.name AS doctor_name, dp.specialty
       FROM clinical_records r
       JOIN appointments a ON a.id = r.appointment_id
       JOIN users d ON d.id = r.doctor_id
       LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
       WHERE r.patient_id = $1 AND r.status = 'published' AND a.status = 'completed'
       ORDER BY a.scheduled_at DESC LIMIT 250`,
      [req.user.id]
    )
    : await pool.query(
      `SELECT a.id AS appointment_id, a.scheduled_at, a.reason, p.name AS patient_name,
              pp.document_number AS patient_document_number,
              r.id, r.summary, r.assessment, r.plan, r.status AS record_status,
              r.created_at, r.updated_at, r.published_at
       FROM appointments a
       JOIN users p ON p.id = a.patient_id
       LEFT JOIN patient_profiles pp ON pp.user_id = p.id
       LEFT JOIN clinical_records r ON r.appointment_id = a.id AND r.doctor_id = a.doctor_id
       WHERE a.doctor_id = $1 AND a.status = 'completed'
       ORDER BY a.scheduled_at DESC LIMIT 250`,
      [req.user.id]
    );
  const rows = result.rows.map(row => ({
    ...row,
    id: row.id ? Number(row.id) : null,
    appointment_id: Number(row.appointment_id)
  }));
  await recordAudit({ userId: req.user.id, action: "clinical_record.list_access", entity: "clinical_record", req, metadata: { recordCount: rows.length } }).catch(() => {});
  res.json(rows);
}));

router.post("/", authenticate, authorize("doctor"), asyncHandler(async (req, res) => {
  const schema = z.object({
    appointmentId: z.coerce.number().int().positive(),
    summary: z.string().trim().min(3).max(5000),
    assessment: z.string().trim().max(5000).default(""),
    plan: z.string().trim().max(5000).default(""),
    publish: z.boolean().default(false)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Completa un resumen válido de la atención." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const appointment = await client.query(
      `SELECT id, patient_id, status FROM appointments
       WHERE id = $1 AND doctor_id = $2 FOR UPDATE`,
      [parsed.data.appointmentId, req.user.id]
    );
    if (!appointment.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "No encontramos una atención asignada a tu cuenta." });
    }
    if (appointment.rows[0].status !== "completed") {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Puedes registrar el resumen después de finalizar la atención." });
    }

    const previous = await client.query(
      "SELECT id, status FROM clinical_records WHERE appointment_id = $1 FOR UPDATE",
      [parsed.data.appointmentId]
    );
    if (previous.rows[0]?.status === "published") {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "El resumen ya fue compartido con el paciente y quedó cerrado." });
    }

    const status = parsed.data.publish ? "published" : "draft";
    const saved = await client.query(
      `INSERT INTO clinical_records
         (appointment_id, patient_id, doctor_id, summary, assessment, plan, status, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::varchar, CASE WHEN $7::varchar = 'published' THEN NOW() ELSE NULL END)
       ON CONFLICT (appointment_id) DO UPDATE SET
         summary = EXCLUDED.summary, assessment = EXCLUDED.assessment, plan = EXCLUDED.plan,
         status = EXCLUDED.status, published_at = EXCLUDED.published_at, updated_at = NOW()
       WHERE clinical_records.status = 'draft'
       RETURNING id, appointment_id, summary, assessment, plan, status, published_at, updated_at`,
      [parsed.data.appointmentId, appointment.rows[0].patient_id, req.user.id, parsed.data.summary, parsed.data.assessment, parsed.data.plan, status]
    );
    if (!saved.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "El resumen ya fue compartido con el paciente y quedó cerrado." });
    }

    const recordId = Number(saved.rows[0].id);
    await client.query(
      `INSERT INTO audit_logs (user_id, action, entity, entity_id, metadata)
       VALUES ($1, $2, 'clinical_record', $3, $4::jsonb)`,
      [req.user.id, parsed.data.publish ? "clinical_record.published" : "clinical_record.draft_saved", recordId, JSON.stringify({ appointmentId: parsed.data.appointmentId })]
    );
    if (parsed.data.publish) {
      await createNotification(client, {
        recipientId: appointment.rows[0].patient_id,
        actorId: req.user.id,
        type: "clinical_record.published",
        title: "Tu resumen de atención está disponible",
        body: "Tu profesional compartió un resumen en Mi historial.",
        entity: "clinical_record",
        entityId: recordId
      });
    }
    await client.query("COMMIT");
    res.status(201).json({ ...saved.rows[0], id: recordId, appointment_id: Number(saved.rows[0].appointment_id) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}));

export default router;
