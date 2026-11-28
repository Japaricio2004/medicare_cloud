import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.get("/", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT id, type, title, body, entity, entity_id, read_at, created_at,
            (SELECT COUNT(*)::int FROM notifications WHERE recipient_id = $1 AND read_at IS NULL) AS unread_count
     FROM notifications WHERE recipient_id = $1
     ORDER BY created_at DESC LIMIT 40`, [req.user.id]
  );
  res.json({ items: result.rows.map(row => ({ ...row, id: Number(row.id), entity_id: row.entity_id ? Number(row.entity_id) : null })), unreadCount: result.rows[0]?.unread_count ?? 0 });
}));

router.patch("/read-all", authenticate, asyncHandler(async (req, res) => {
  await pool.query("UPDATE notifications SET read_at = NOW() WHERE recipient_id = $1 AND read_at IS NULL", [req.user.id]);
  res.json({ success: true });
}));

router.patch("/:id/read", authenticate, asyncHandler(async (req, res) => {
  const parsed = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!parsed.success) return res.status(400).json({ message: "Notificación no válida." });
  const result = await pool.query(
    "UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND recipient_id = $2 RETURNING id",
    [parsed.data, req.user.id]
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Notificación no encontrada." });
  res.json({ success: true });
}));

export default router;
