import { Router } from "express";
import { pool } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.get("/", authenticate, asyncHandler(async (req, res) => {
  let appointments;
  let patients;
  let doctors = { rows: [{ total: 0 }] };
  let triages;
  let consultations;

  if (req.user.role === "patient") {
    appointments = await pool.query(
      "SELECT COUNT(*)::int AS total FROM appointments WHERE patient_id = $1",
      [req.user.id]
    );
    patients = { rows: [{ total: 1 }] };
    triages = await pool.query(
      "SELECT COUNT(*)::int AS total FROM triage_records WHERE patient_id = $1",
      [req.user.id]
    );
    consultations = await pool.query(
      `SELECT COUNT(*)::int AS total FROM consultations c
       JOIN appointments a ON a.id = c.appointment_id
       WHERE a.patient_id = $1 AND c.status = 'completed'`,
      [req.user.id]
    );
  } else if (req.user.role === "doctor") {
    appointments = await pool.query(
      "SELECT COUNT(*)::int AS total FROM appointments WHERE doctor_id = $1 AND status <> 'cancelled'",
      [req.user.id]
    );
    patients = await pool.query(
      "SELECT COUNT(DISTINCT patient_id)::int AS total FROM appointments WHERE doctor_id = $1",
      [req.user.id]
    );
    triages = await pool.query(
      `SELECT COUNT(*)::int AS total FROM triage_records tr
       JOIN appointments a ON a.id = tr.appointment_id WHERE a.doctor_id = $1`,
      [req.user.id]
    );
    consultations = await pool.query(
      `SELECT COUNT(*)::int AS total FROM consultations c
       JOIN appointments a ON a.id = c.appointment_id
       WHERE a.doctor_id = $1 AND c.status = 'completed'`,
      [req.user.id]
    );
  } else {
    appointments = await pool.query("SELECT COUNT(*)::int AS total FROM appointments");
    patients = await pool.query("SELECT COUNT(*)::int AS total FROM users WHERE role = 'patient'");
    doctors = await pool.query("SELECT COUNT(*)::int AS total FROM users WHERE role = 'doctor'");
    triages = await pool.query("SELECT COUNT(*)::int AS total FROM triage_records");
    consultations = await pool.query("SELECT COUNT(*)::int AS total FROM consultations WHERE status = 'completed'");
  }

  res.json({
    appointments: appointments.rows[0].total,
    patients: patients.rows[0].total,
    doctors: doctors.rows[0].total,
    triages: triages.rows[0].total,
    consultations: consultations.rows[0].total
  });
}));

export default router;
