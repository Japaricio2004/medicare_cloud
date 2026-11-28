export async function createNotification(db, { recipientId, actorId = null, type, title, body, entity = null, entityId = null }) {
  if (!recipientId) return;
  await db.query(
    `INSERT INTO notifications (recipient_id, actor_id, type, title, body, entity, entity_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [recipientId, actorId, type, title, body, entity, entityId]
  );
}
