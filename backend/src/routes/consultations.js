import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { chimeEnabled, createChimeMeeting, createChimeAttendee, deleteChimeMeeting } from "../chime.js";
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
    `SELECT c.id, c.appointment_id, c.status, c.room_code, c.provider, c.started_at, c.ended_at,
            a.scheduled_at, a.reason, p.name AS patient_name, d.name AS doctor_name
     FROM consultations c
     JOIN appointments a ON a.id = c.appointment_id
     JOIN users p ON p.id = a.patient_id
     JOIN users d ON d.id = a.doctor_id
     ${where}
     ORDER BY c.created_at DESC`,
    values
  );
  res.json(result.rows.map((row) => ({
    ...row,
    id: Number(row.id),
    appointment_id: Number(row.appointment_id)
  })));
  await recordAudit({ userId: req.user.id, action: "consultation.list_access", entity: "consultation", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

router.post("/", authenticate, authorize("doctor"), asyncHandler(async (req, res) => {
  const schema = z.object({ appointmentId: z.coerce.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Selecciona una cita válida." });

  const { appointmentId } = parsed.data;
  const client = await pool.connect();
  let meeting;
  try {
    await client.query("BEGIN");
    const appointment = await client.query(
      "SELECT id, status, patient_id FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE",
      [appointmentId, req.user.id]
    );
    if (!appointment.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Cita no encontrada o no autorizada." });
    }
    if (!["scheduled", "confirmed"].includes(appointment.rows[0].status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "No se puede iniciar una consulta para esta cita." });
    }
    const existing = await client.query("SELECT id FROM consultations WHERE appointment_id = $1", [appointmentId]);
    if (existing.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Esta cita ya tiene una videoconsulta." });
    }
    const provider = chimeEnabled() ? "chime" : "webrtc";
    if (provider === "chime") meeting = await createChimeMeeting(appointmentId);
    const roomCode = `MC-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const result = await client.query(
      `INSERT INTO consultations (appointment_id, status, room_code, provider, meeting_id, meeting_json, started_at)
       VALUES ($1, 'in_progress', $2, $3, $4, $5, NOW())
       RETURNING id, appointment_id, status, room_code, provider, started_at`,
      [appointmentId, roomCode, provider, meeting?.MeetingId || null, meeting ? JSON.stringify(meeting) : null]
    );
    await client.query("UPDATE appointments SET status = 'in_progress' WHERE id = $1", [appointmentId]);
    await client.query(
      "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'consultation.started', 'consultation', $2)",
      [req.user.id, result.rows[0].id]
    );
    await client.query("COMMIT");
    await createNotification(pool, { recipientId: appointment.rows[0].patient_id, actorId: req.user.id, type: "consultation.started", title: "Tu videoconsulta está lista", body: "El profesional inició tu sala virtual. Ya puedes ingresar desde Mis videoconsultas.", entity: "consultation", entityId: result.rows[0].id });
    res.status(201).json({ ...result.rows[0], id: Number(result.rows[0].id), appointment_id: Number(result.rows[0].appointment_id) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (meeting?.MeetingId) await deleteChimeMeeting(meeting.MeetingId).catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}));

async function getParticipant(req, res) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ message: "Sala no válida." }); return null; }
  const result = await pool.query(
    `SELECT c.id, c.status, c.provider, c.meeting_id, c.meeting_json,
            a.patient_id, a.doctor_id FROM consultations c
     JOIN appointments a ON a.id = c.appointment_id WHERE c.id = $1`, [id]
  );
  const room = result.rows[0];
  if (!room || ![Number(room.patient_id), Number(room.doctor_id)].includes(Number(req.user.id))) {
    res.status(404).json({ message: "Sala no encontrada." }); return null;
  }
  if (room.status !== "in_progress") { res.status(409).json({ message: "La consulta no está activa." }); return null; }
  return room;
}

router.post("/:id/join", authenticate, asyncHandler(async (req, res) => {
  const room = await getParticipant(req, res);
  if (!room) return;
  if (room.provider !== "chime" || !room.meeting_id || !room.meeting_json) {
    return res.status(409).json({ message: "Esta sala no está configurada con Amazon Chime SDK." });
  }
  const attendee = await createChimeAttendee(room.meeting_id, req.user.id);
  await recordAudit({ userId: req.user.id, action: "consultation.joined", entity: "consultation", entityId: room.id, req }).catch(() => {});
  res.set("Cache-Control", "no-store").json({ provider: "chime", meeting: room.meeting_json, attendee });
}));

router.get("/:id/signals", authenticate, asyncHandler(async (req, res) => {
  const room = await getParticipant(req, res);
  if (!room) return;
  const after = Number(req.query.after || 0);
  if (!Number.isSafeInteger(after) || after < 0) return res.status(400).json({ message: "Cursor no válido." });
  if (req.query.latest === "1") {
    const latest = await pool.query("SELECT COALESCE(MAX(id), 0) AS id FROM consultation_signals WHERE consultation_id = $1", [room.id]);
    return res.json({ id: Number(latest.rows[0].id) });
  }
  const result = await pool.query(
    `SELECT id, sender_id, type, payload FROM consultation_signals
     WHERE consultation_id = $1 AND id > $2 ORDER BY id ASC LIMIT 100`, [room.id, after]
  );
  res.json(result.rows.map(row => ({ id: Number(row.id), sender_id: Number(row.sender_id), type: row.type, payload: row.payload })));
}));

router.get("/:id/ice", authenticate, asyncHandler(async (req, res) => {
  const room = await getParticipant(req, res);
  if (!room) return;
  const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  const turnUrl = process.env.TURN_URL;
  const turnSecret = process.env.TURN_SHARED_SECRET;
  if (turnUrl && turnSecret) {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiresAt}:${req.user.id}`;
    const credential = crypto.createHmac("sha1", turnSecret).update(username).digest("base64");
    iceServers.push({ urls: turnUrl.split(",").map(url => url.trim()), username, credential });
  }
  res.set("Cache-Control", "no-store").json({ iceServers });
}));

router.post("/:id/signals", authenticate, asyncHandler(async (req, res) => {
  const room = await getParticipant(req, res);
  if (!room) return;
  const schema = z.object({
    type: z.enum(["join", "offer", "answer", "ice"]),
    payload: z.record(z.string(), z.unknown())
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || JSON.stringify(req.body).length > 12000) return res.status(400).json({ message: "Señal no válida." });
  const result = await pool.query(
    `INSERT INTO consultation_signals (consultation_id, sender_id, type, payload)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [room.id, req.user.id, parsed.data.type, JSON.stringify(parsed.data.payload)]
  );
  if (parsed.data.type === "join") {
    await recordAudit({ userId: req.user.id, action: "consultation.joined", entity: "consultation", entityId: room.id, req }).catch(() => {});
  }
  res.status(201).json({ id: Number(result.rows[0].id) });
}));

router.patch("/:id/end", authenticate, authorize("doctor"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Consulta no válida." });
  const values = [id];
  let ownership = "";
  if (req.user.role === "doctor") {
    values.push(req.user.id);
    ownership = "AND a.doctor_id = $2";
  }
  const active = await pool.query(
    `SELECT c.provider, c.meeting_id FROM consultations c
     JOIN appointments a ON a.id = c.appointment_id
     WHERE c.id = $1 AND c.status = 'in_progress' ${ownership}`,
    values
  );
  if (!active.rows[0]) return res.status(404).json({ message: "Consulta no encontrada o no autorizada." });
  if (active.rows[0].provider === "chime" && active.rows[0].meeting_id) {
    await deleteChimeMeeting(active.rows[0].meeting_id);
  }
  const result = await pool.query(
    `UPDATE consultations c
     SET status = 'completed', ended_at = NOW()
     FROM appointments a
     WHERE c.appointment_id = a.id AND c.id = $1 AND c.status = 'in_progress' ${ownership}
     RETURNING c.id, c.appointment_id, c.status, c.ended_at`,
    values
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Consulta no encontrada o no autorizada." });
  await pool.query(
    "UPDATE appointments SET status = 'completed' WHERE id = $1",
    [result.rows[0].appointment_id]
  );
  const participants = await pool.query("SELECT patient_id FROM appointments WHERE id = $1", [result.rows[0].appointment_id]);
  await createNotification(pool, { recipientId: participants.rows[0]?.patient_id, actorId: req.user.id, type: "consultation.completed", title: "Videoconsulta finalizada", body: "La atención quedó registrada en tu historial.", entity: "consultation", entityId: result.rows[0].id });
  await pool.query("INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'consultation.completed', 'consultation', $2)", [req.user.id, result.rows[0].id]);
  res.json(result.rows[0]);
}));

export default router;
