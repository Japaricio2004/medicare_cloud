import { Router } from "express";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { recordAudit } from "../audit.js";

const router = Router();

router.get("/", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.metadata, a.source_ip, a.user_agent, a.created_at,
            u.name AS actor_name, u.email AS actor_email, u.role AS actor_role
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.created_at DESC LIMIT 200`
  );
  res.json(result.rows.map(row => ({ ...row, id: Number(row.id), entity_id: row.entity_id ? Number(row.entity_id) : null })));
  await recordAudit({ userId: req.user.id, action: "audit.view", entity: "audit_log", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

export default router;
