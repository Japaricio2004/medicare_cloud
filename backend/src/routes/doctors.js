import { Router } from "express";
import { pool } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.get("/", authenticate, asyncHandler(async (_req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.name, u.email, dp.specialty
     FROM users u
     LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
     WHERE u.role = 'doctor' AND u.is_active = TRUE
     ORDER BY u.name`
  );
  res.json(result.rows.map((row) => ({ ...row, id: Number(row.id) })));
}));

export default router;
