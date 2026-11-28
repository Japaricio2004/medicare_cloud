import express, { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { recordAudit } from "../audit.js";

const router = Router();
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_DICOM_BYTES = 100 * 1024 * 1024;
const allowedTypes = new Map([
  ["application/pdf", new Set([".pdf"])],
  ["image/jpeg", new Set([".jpg", ".jpeg"])],
  ["image/png", new Set([".png"])],
  ["application/dicom", new Set([".dcm", ".dicom"])],
]);
const categories = new Set(["medical_record", "prescription", "lab_result", "imaging", "other"]);
let s3Client;

function s3Configured() {
  return Boolean(process.env.MEDICAL_DOCUMENTS_BUCKET && process.env.AWS_REGION);
}

function storageProvider() {
  const configured = process.env.MEDICAL_DOCUMENTS_STORAGE?.trim().toLowerCase();
  if (configured === "local") return "local";
  if (configured === "s3") return s3Configured() ? "s3" : "unavailable";
  return s3Configured() ? "s3" : "unavailable";
}

function localStorageEnabled() {
  return storageProvider() === "local";
}

function localFilePath(objectKey) {
  const storageRoot = path.resolve(process.env.MEDICAL_DOCUMENTS_LOCAL_PATH || path.join(process.cwd(), "data", "medical-documents"));
  const filePath = path.resolve(storageRoot, ...String(objectKey).split(/[\\/]+/));
  if (!filePath.startsWith(storageRoot + path.sep)) {
    throw Object.assign(new Error("No se pudo acceder al documento."), { status: 400 });
  }
  return filePath;
}

function getS3() {
  if (storageProvider() !== "s3") {
    throw Object.assign(new Error("El almacenamiento de documentos no está disponible."), { status: 503 });
  }
  s3Client ||= new S3Client({ region: process.env.AWS_REGION });
  return s3Client;
}

function fileSignatureMatches(document, bytes) {
  if (!Buffer.isBuffer(bytes)) return false;
  if (document.content_type === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (document.content_type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (document.content_type === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (document.content_type === "application/dicom") return bytes.length >= 132 && bytes.subarray(128, 132).toString("ascii") === "DICM";
  return false;
}

async function verifyS3FileSignature(document) {
  const response = await getS3().send(new GetObjectCommand({
    Bucket: process.env.MEDICAL_DOCUMENTS_BUCKET,
    Key: document.object_key,
    Range: "bytes=0-131"
  }));
  const bytes = Buffer.from(await response.Body.transformToByteArray());
  return fileSignatureMatches(document, bytes);
}

async function canAccessDocument(user, documentId) {
  const result = await pool.query(
    `SELECT md.* FROM medical_documents md
     WHERE md.id = $1 AND md.status = 'ready' AND (
       $2 = 'admin' OR
       ($2 = 'patient' AND md.owner_id = $3) OR
       ($2 = 'doctor' AND EXISTS (
         SELECT 1 FROM appointments a WHERE a.patient_id = md.owner_id AND a.doctor_id = $3
       ))
     )`, [documentId, user.role, user.id]
  );
  return result.rows[0] || null;
}

router.get("/", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT md.id, md.owner_id, md.appointment_id, md.category, md.original_name,
            md.content_type, md.size_bytes, md.created_at, owner.name AS owner_name, uploader.name AS uploader_name
     FROM medical_documents md
     JOIN users owner ON owner.id = md.owner_id
     JOIN users uploader ON uploader.id = md.uploaded_by
     WHERE md.status = 'ready' AND (
       $1 = 'admin' OR
       ($1 = 'patient' AND md.owner_id = $2) OR
       ($1 = 'doctor' AND EXISTS (
         SELECT 1 FROM appointments a WHERE a.patient_id = md.owner_id AND a.doctor_id = $2
       ))
     )
     ORDER BY md.created_at DESC LIMIT 250`, [req.user.role, req.user.id]
  );
  res.json(result.rows.map(row => ({ ...row, id: Number(row.id), owner_id: Number(row.owner_id), appointment_id: row.appointment_id ? Number(row.appointment_id) : null, size_bytes: Number(row.size_bytes) })));
  await recordAudit({ userId: req.user.id, action: "document.list_access", entity: "medical_document", req, metadata: { recordCount: result.rows.length } }).catch(() => {});
}));

router.post("/upload-url", authenticate, asyncHandler(async (req, res) => {
  const provider = storageProvider();
  if (provider === "unavailable") return res.status(503).json({ message: "No se puede guardar el documento en este momento." });
  const schema = z.object({
    ownerId: z.coerce.number().int().positive().optional(),
    appointmentId: z.coerce.number().int().positive().optional(),
    category: z.string().refine(value => categories.has(value)),
    fileName: z.string().trim().min(1).max(180),
    contentType: z.string().min(1).max(120),
    sizeBytes: z.coerce.number().int().positive()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Completa los datos del documento." });
  const { category, contentType, sizeBytes } = parsed.data;
  const cleanName = path.basename(parsed.data.fileName).replace(/[\r\n"\\]/g, "_");
  const extension = path.extname(cleanName).toLowerCase();
  if (!allowedTypes.get(contentType)?.has(extension)) return res.status(415).json({ message: "Formato no permitido. Usa PDF, JPG, PNG o archivos de imagen médica." });
  const maxBytes = contentType === "application/dicom" ? MAX_DICOM_BYTES : MAX_DOCUMENT_BYTES;
  if (sizeBytes > maxBytes) return res.status(413).json({ message: `El límite para este archivo es ${Math.floor(maxBytes / 1024 / 1024)} MB.` });

  let ownerId = Number(req.user.id);
  if (req.user.role === "doctor" || req.user.role === "admin") {
    ownerId = Number(parsed.data.ownerId);
    if (!Number.isSafeInteger(ownerId) || ownerId < 1) return res.status(400).json({ message: "Selecciona un paciente." });
  }
  const owner = await pool.query("SELECT id FROM users WHERE id = $1 AND role = 'patient' AND is_active = TRUE", [ownerId]);
  if (!owner.rows[0]) return res.status(404).json({ message: "Paciente no encontrado o inactivo." });

  if (req.user.role === "doctor") {
    const assigned = await pool.query("SELECT 1 FROM appointments WHERE patient_id = $1 AND doctor_id = $2 LIMIT 1", [ownerId, req.user.id]);
    if (!assigned.rows[0]) return res.status(403).json({ message: "Solo puedes gestionar documentos de pacientes asignados a tu agenda." });
  }
  if (parsed.data.appointmentId) {
    const appointment = await pool.query(
      `SELECT id FROM appointments WHERE id = $1 AND patient_id = $2
       AND ($3 <> 'doctor' OR doctor_id = $4)`,
      [parsed.data.appointmentId, ownerId, req.user.role, req.user.id]
    );
    if (!appointment.rows[0]) return res.status(403).json({ message: "La cita no pertenece al paciente o no está asignada a tu cuenta." });
  }

  const objectKey = `medical/${ownerId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}${extension}`;
  const insert = await pool.query(
    `INSERT INTO medical_documents (owner_id, uploaded_by, appointment_id, category, original_name, object_key, content_type, size_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ownerId, req.user.id, parsed.data.appointmentId || null, category, cleanName, objectKey, contentType, sizeBytes]
  );
  if (provider === "local") {
    return res.set("Cache-Control", "no-store").status(201).json({
      documentId: Number(insert.rows[0].id),
      uploadMode: "local",
      uploadUrl: "/api/documents/" + Number(insert.rows[0].id) + "/local-content",
      uploadHeaders: { "Content-Type": contentType }
    });
  }
  const encryption = { ServerSideEncryption: "aws:kms", ...(process.env.MEDICAL_DOCUMENTS_KMS_KEY_ID ? { SSEKMSKeyId: process.env.MEDICAL_DOCUMENTS_KMS_KEY_ID } : {}) };
  const command = new PutObjectCommand({ Bucket: process.env.MEDICAL_DOCUMENTS_BUCKET, Key: objectKey, ContentType: contentType, ...encryption });
  const uploadUrl = await getSignedUrl(getS3(), command, { expiresIn: 300 });
  res.set("Cache-Control", "no-store").status(201).json({
    documentId: Number(insert.rows[0].id), uploadMode: "s3", uploadUrl,
    uploadHeaders: { "Content-Type": contentType, "x-amz-server-side-encryption": encryption.ServerSideEncryption, ...(encryption.SSEKMSKeyId ? { "x-amz-server-side-encryption-aws-kms-key-id": encryption.SSEKMSKeyId } : {}) }
  });
}));

router.put("/:id/local-content", authenticate, express.raw({ type: () => true, limit: "100mb" }), asyncHandler(async (req, res) => {
  if (!localStorageEnabled()) return res.status(404).json({ message: "No se encontró la ruta de carga." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Documento no válido." });
  const pending = await pool.query(
    "SELECT * FROM medical_documents WHERE id = $1 AND status = 'pending' AND uploaded_by = $2",
    [id, req.user.id]
  );
  if (!pending.rows[0]) return res.status(404).json({ message: "Carga no encontrada o ya procesada." });
  const document = pending.rows[0];
  const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const contentType = String(req.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const maxBytes = document.content_type === "application/dicom" ? MAX_DICOM_BYTES : MAX_DOCUMENT_BYTES;
  if (contentType !== document.content_type || bytes.length !== Number(document.size_bytes) || bytes.length > maxBytes) {
    return res.status(422).json({ message: "El archivo recibido no coincide con los datos seleccionados." });
  }
  if (!fileSignatureMatches(document, bytes)) {
    return res.status(415).json({ message: "El contenido del archivo no coincide con su formato." });
  }
  const destination = localFilePath(document.object_key);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const temporary = destination + "." + crypto.randomUUID() + ".tmp";
  await fs.writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
  await fs.rename(temporary, destination);
  res.status(204).end();
}));

router.post("/:id/complete", authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Documento no válido." });
  const pending = await pool.query("SELECT * FROM medical_documents WHERE id = $1 AND status = 'pending' AND uploaded_by = $2", [id, req.user.id]);
  if (!pending.rows[0]) return res.status(404).json({ message: "Carga no encontrada o ya procesada." });
  const document = pending.rows[0];
  if (storageProvider() === "local") {
    let localStats;
    let localBytes;
    try {
      const filePath = localFilePath(document.object_key);
      [localStats, localBytes] = await Promise.all([fs.stat(filePath), fs.readFile(filePath)]);
    } catch (error) {
      if (error.code === "ENOENT") return res.status(422).json({ message: "No se recibió el archivo. Inténtalo nuevamente." });
      throw error;
    }
    if (Number(localStats.size) !== Number(document.size_bytes)) {
      return res.status(422).json({ message: "El archivo recibido no coincide con los datos declarados." });
    }
    if (!fileSignatureMatches(document, localBytes)) {
      return res.status(415).json({ message: "El contenido del archivo no coincide con su formato." });
    }
  } else if (storageProvider() === "s3") {
    const head = await getS3().send(new HeadObjectCommand({ Bucket: process.env.MEDICAL_DOCUMENTS_BUCKET, Key: document.object_key }));
    if (Number(head.ContentLength) !== Number(document.size_bytes) || head.ContentType !== document.content_type) {
      return res.status(422).json({ message: "El archivo recibido no coincide con los datos declarados." });
    }
    if (!(await verifyS3FileSignature(document))) return res.status(415).json({ message: "El contenido del archivo no coincide con su formato declarado." });
  } else {
    return res.status(503).json({ message: "No se puede comprobar el documento en este momento." });
  }
  await pool.query("UPDATE medical_documents SET status = 'ready' WHERE id = $1", [id]);
  await pool.query(
    "INSERT INTO audit_logs (user_id, action, entity, entity_id) VALUES ($1, 'document.uploaded', 'medical_document', $2)",
    [req.user.id, id]
  );
  res.json({ success: true, documentId: id });
}));

router.get("/:id/download", authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Documento no válido." });
  const document = await canAccessDocument(req.user, id);
  if (!document) return res.status(404).json({ message: "Documento no encontrado o no autorizado." });
  if (storageProvider() === "local") {
    const filePath = localFilePath(document.object_key);
    await recordAudit({ userId: req.user.id, action: "document.downloaded", entity: "medical_document", entityId: id, req }).catch(() => {});
    res.set("Cache-Control", "no-store").type(document.content_type);
    return res.download(filePath, document.original_name);
  }
  const command = new GetObjectCommand({
    Bucket: process.env.MEDICAL_DOCUMENTS_BUCKET,
    Key: document.object_key,
    ResponseContentDisposition: `attachment; filename="${document.original_name.replace(/[\r\n"\\]/g, "_")}"`
  });
  await recordAudit({ userId: req.user.id, action: "document.downloaded", entity: "medical_document", entityId: id, req }).catch(() => {});
  res.set("Cache-Control", "no-store").json({ url: await getSignedUrl(getS3(), command, { expiresIn: 60 }) });
}));

export default router;
