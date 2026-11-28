import { Router } from "express";
import os from "node:os";
import { pool } from "../db/pool.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { recordAudit } from "../audit.js";

const router = Router();

router.get("/", authenticate, authorize("admin"), asyncHandler(async (req, res) => {
  const checkedAt = new Date().toISOString();
  let database = { status: "error", detail: "Sin respuesta" };
  try {
    const result = await pool.query("SELECT NOW() AS database_time");
    database = { status: "ok", detail: "Conectada", checkedAt: result.rows[0].database_time };
  } catch {
    // Expose only a health state, never connection details.
  }
  const chimeConfigured = process.env.VIDEO_PROVIDER === "chime" && Boolean(process.env.CHIME_MEDIA_REGION);
  const s3Configured = Boolean(process.env.MEDICAL_DOCUMENTS_BUCKET && process.env.AWS_REGION);
  const documentStorageMode = process.env.MEDICAL_DOCUMENTS_STORAGE || (s3Configured ? "s3" : "unavailable");
  const documentsConfigured = documentStorageMode === "local" || (documentStorageMode === "s3" && s3Configured);
  const mfaCounts = await pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE mfa_enabled)::int AS enabled FROM users WHERE is_active = TRUE");
  const mfaEnabled = Number(mfaCounts.rows[0].enabled);
  const activeAccounts = Number(mfaCounts.rows[0].total);
  res.json({
    checkedAt,
    api: { status: "ok", uptimeSeconds: Math.floor(process.uptime()), node: process.version, memory: process.memoryUsage().rss },
    database,
    services: [
      { id: "video", name: process.env.VIDEO_PROVIDER === "chime" ? "Amazon Chime SDK" : "Videoconsulta WebRTC", status: chimeConfigured || process.env.VIDEO_PROVIDER !== "chime" ? "configured" : "needs_setup", detail: chimeConfigured ? `Región ${process.env.CHIME_MEDIA_REGION} definida; el acceso se comprueba al iniciar una sala.` : process.env.VIDEO_PROVIDER === "chime" ? "Falta configurar región multimedia e IAM" : "Proveedor WebRTC configurado; la conexión depende de la red y los dispositivos." },
      { id: "documents", name: "Documentos clínicos", status: documentsConfigured ? "configured" : "needs_setup", detail: documentsConfigured ? documentStorageMode === "s3" ? "S3 configurado; acceso comprobado al guardar cada archivo." : "Almacenamiento local configurado." : "La carga de documentos no está disponible." },
      { id: "his", name: "Integración HIS / HCE", status: "not_connected", detail: "No existe un adaptador conectado. Requiere endpoint, autenticación, formato y contrato de la clínica." },
      { id: "pacs", name: "Integración PACS / DICOM", status: "not_connected", detail: "Se pueden guardar archivos DICOM; el PACS y la VPN de la clínica aún no están conectados." },
      { id: "backup", name: "Respaldos", status: "needs_setup", detail: "Configura un plan AWS Backup para RDS/S3 y alarmas CloudWatch; esta app no ejecuta ni confirma snapshots." },
      { id: "mfa", name: "MFA por cuenta", status: activeAccounts > 0 && mfaEnabled === activeAccounts ? "configured" : "needs_setup", detail: `${mfaEnabled} de ${activeAccounts} cuentas activas usan MFA TOTP. Para exigir Cognito MFA, configura el proveedor de identidad de AWS.` }
    ],
    host: { platform: os.platform(), arch: os.arch(), totalMemory: os.totalmem() }
  });
  await recordAudit({ userId: req.user.id, action: "operations.view", entity: "operations", req }).catch(() => {});
}));

export default router;
