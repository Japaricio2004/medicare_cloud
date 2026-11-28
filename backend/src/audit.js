import { pool } from "./db/pool.js";

export async function recordAudit({ userId = null, action, entity = null, entityId = null, req = null, metadata = {} }) {
  await pool.query(
    `INSERT INTO audit_logs (user_id, action, entity, entity_id, metadata, source_ip, user_agent)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [userId, action, entity, entityId, JSON.stringify(metadata), req?.ip || null, req?.get("user-agent")?.slice(0, 500) || null]
  );
}
