import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { recordAudit } from "../audit.js";
import { createMfaSetup, decryptMfaSecret, verifyTotp } from "../mfa.js";
import crypto from "node:crypto";

const router = Router();

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(180).optional(),
  accountType: z.enum(["patient", "staff"]).optional(),
  email: z.string().trim().email().max(180).optional(),
  password: z.string().min(6).max(72)
}).refine((data) => Boolean(data.identifier || data.email), {
  message: "Ingresa tu DNI o nombre de usuario."
});

function authPayload(user) {
  const payload = {
    id: Number(user.id),
    name: user.name,
    email: user.email,
    role: user.role
  };
  if (user.role === "patient") {
    payload.documentNumber = user.document_number ?? user.documentNumber ?? null;
  } else {
    payload.username = user.email.split("@")[0].toLowerCase();
  }
  return payload;
}

router.post("/login", asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Ingresa un DNI o nombre de usuario y una contraseña válida." });
  }

  const { password, accountType } = parsed.data;
  const identifier = (parsed.data.identifier || parsed.data.email || "").trim();
  let result;

  if (accountType === "patient") {
    const dni = identifier.replace(/\D/g, "");
    if (/^\d{8}$/.test(dni)) {
      result = await pool.query(
        "SELECT u.id, u.name, u.email, u.password_hash, u.role, u.phone, u.is_active, u.mfa_enabled, pp.document_number FROM users u INNER JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.role = 'patient' AND REGEXP_REPLACE(COALESCE(pp.document_number, ''), '[^0-9]', '', 'g') = $1",
        [dni]
      );
    } else if (z.string().email().safeParse(identifier).success) {
      // Legacy patient accounts without a valid DNI may still use their registered email.
      result = await pool.query(
        "SELECT u.id, u.name, u.email, u.password_hash, u.role, u.phone, u.is_active, u.mfa_enabled, pp.document_number FROM users u LEFT JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.role = 'patient' AND LOWER(u.email) = LOWER($1) AND (pp.document_number IS NULL OR pp.document_number !~ '^[0-9]{8}$')",
        [identifier]
      );
    } else {
      return res.status(400).json({ message: "Ingresa tu DNI de 8 dígitos o el correo registrado en tu cuenta." });
    }
  } else if (accountType === "staff") {
    result = await pool.query(
      "SELECT id, name, email, password_hash, role, phone, is_active, mfa_enabled FROM users WHERE role IN ('doctor', 'admin') AND LOWER(SPLIT_PART(email, '@', 1)) = LOWER($1)",
      [identifier]
    );
  } else {
    // Backward compatibility for clients that still submit the full email.
    result = await pool.query(
      "SELECT id, name, email, password_hash, role, phone, is_active, mfa_enabled FROM users WHERE LOWER(email) = LOWER($1)",
      [parsed.data.email || identifier]
    );
    if (result.rows[0]?.role === "patient") {
      const profile = await pool.query("SELECT document_number FROM patient_profiles WHERE user_id = $1", [result.rows[0].id]);
      result.rows[0].document_number = profile.rows[0]?.document_number || null;
    }
  }

  const user = result.rows[0];

  if (!user || !(await bcrypt.compare(password, user.password_hash)) || !user.is_active) {
    await recordAudit({ action: "auth.login_failed", entity: "auth", req }).catch(() => {});
    return res.status(401).json({ message: "Usuario, DNI o contraseña incorrectos." });
  }

  const payload = authPayload(user);
  if (user.mfa_enabled) {
    const challengeToken = jwt.sign({ ...payload, stage: "mfa" }, process.env.JWT_SECRET, { expiresIn: "5m" });
    await recordAudit({ userId: user.id, action: "auth.mfa_challenge", entity: "auth", entityId: user.id, req }).catch(() => {});
    return res.set("Cache-Control", "no-store").json({ mfaRequired: true, challengeToken, user: { email: user.email } });
  }
  const token = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "8h"
  });

  await recordAudit({ userId: user.id, action: "auth.login", entity: "auth", entityId: user.id, req }).catch(() => {});

  res.json({ token, user: payload });
}));

router.post("/mfa/verify", asyncHandler(async (req, res) => {
  const parsed = z.object({ challengeToken: z.string().min(20), code: z.string().regex(/^(\d{6}|[A-F0-9]{10})$/i) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Ingresa el código de seis dígitos." });
  let challenge;
  try { challenge = jwt.verify(parsed.data.challengeToken, process.env.JWT_SECRET); }
  catch { return res.status(401).json({ message: "El reto MFA expiró. Inicia sesión nuevamente." }); }
  if (challenge.stage !== "mfa") return res.status(401).json({ message: "Reto MFA no válido." });
  const result = await pool.query("SELECT u.id, u.name, u.email, u.role, u.mfa_secret_encrypted, u.mfa_recovery_codes, u.is_active, pp.document_number FROM users u LEFT JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.id = $1", [challenge.id]);
  const user = result.rows[0];
  if (!user?.is_active || !user.mfa_secret_encrypted) return res.status(401).json({ message: "No se pudo validar el segundo factor." });
  let valid = false;
  try { valid = /^\d{6}$/.test(parsed.data.code) && verifyTotp(decryptMfaSecret(user.mfa_secret_encrypted), user.email, parsed.data.code); }
  catch { return res.status(503).json({ message: "La configuración de seguridad MFA no está disponible." }); }
  let recoveryUsed = false;
  if (!valid) {
    const hashedRecovery = crypto.createHash("sha256").update(parsed.data.code.toUpperCase()).digest("hex");
    const recoveryCodes = Array.isArray(user.mfa_recovery_codes) ? user.mfa_recovery_codes : [];
    if (recoveryCodes.includes(hashedRecovery)) {
      const remaining = recoveryCodes.filter(code => code !== hashedRecovery);
      const consumed = await pool.query(
        "UPDATE users SET mfa_recovery_codes = $1::jsonb WHERE id = $2 AND mfa_recovery_codes = $3::jsonb RETURNING id",
        [JSON.stringify(remaining), user.id, JSON.stringify(recoveryCodes)]
      );
      valid = consumed.rowCount === 1;
      recoveryUsed = valid;
    }
  }
  if (!valid) {
    await recordAudit({ userId: user.id, action: "auth.mfa_failed", entity: "auth", entityId: user.id, req }).catch(() => {});
    return res.status(401).json({ message: "Código de seguridad incorrecto o vencido." });
  }
  const payload = authPayload(user);
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "8h" });
  await recordAudit({ userId: user.id, action: recoveryUsed ? "auth.login_mfa_recovery" : "auth.login_mfa", entity: "auth", entityId: user.id, req }).catch(() => {});
  res.set("Cache-Control", "no-store").json({ token, user: payload });
}));

router.get("/mfa/status", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query("SELECT mfa_enabled FROM users WHERE id = $1", [req.user.id]);
  res.json({ enabled: Boolean(result.rows[0]?.mfa_enabled), method: "totp" });
}));

router.post("/mfa/setup", authenticate, asyncHandler(async (req, res) => {
  const current = await pool.query("SELECT email, mfa_enabled FROM users WHERE id = $1", [req.user.id]);
  if (current.rows[0]?.mfa_enabled) return res.status(409).json({ message: "MFA ya está activado para esta cuenta." });
  const setup = await createMfaSetup(current.rows[0].email);
  await pool.query("UPDATE users SET mfa_pending_secret_encrypted = $1 WHERE id = $2", [setup.encryptedSecret, req.user.id]);
  await recordAudit({ userId: req.user.id, action: "security.mfa_setup_started", entity: "user", entityId: req.user.id, req }).catch(() => {});
  res.set("Cache-Control", "no-store").json({ secret: setup.secret, qrCodeDataUrl: setup.qrCodeDataUrl });
}));

router.post("/mfa/enable", authenticate, asyncHandler(async (req, res) => {
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Ingresa el código de seis dígitos." });
  const result = await pool.query("SELECT email, mfa_enabled, mfa_pending_secret_encrypted FROM users WHERE id = $1", [req.user.id]);
  const user = result.rows[0];
  if (user.mfa_enabled) return res.status(409).json({ message: "MFA ya está activado." });
  if (!user.mfa_pending_secret_encrypted) return res.status(409).json({ message: "Inicia la configuración de MFA nuevamente." });
  let secret;
  try { secret = decryptMfaSecret(user.mfa_pending_secret_encrypted); }
  catch { return res.status(503).json({ message: "La configuración de seguridad MFA no está disponible." }); }
  if (!verifyTotp(secret, user.email, parsed.data.code)) return res.status(400).json({ message: "El código no es correcto. Revisa tu aplicación autenticadora." });
  const recoveryCodes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString("hex").toUpperCase());
  const recoveryHashes = recoveryCodes.map(code => crypto.createHash("sha256").update(code).digest("hex"));
  await pool.query("UPDATE users SET mfa_enabled = TRUE, mfa_secret_encrypted = mfa_pending_secret_encrypted, mfa_pending_secret_encrypted = NULL, mfa_recovery_codes = $1::jsonb WHERE id = $2", [JSON.stringify(recoveryHashes), req.user.id]);
  await recordAudit({ userId: req.user.id, action: "security.mfa_enabled", entity: "user", entityId: req.user.id, req }).catch(() => {});
  res.set("Cache-Control", "no-store").json({ enabled: true, recoveryCodes });
}));

router.post("/mfa/disable", authenticate, asyncHandler(async (req, res) => {
  const parsed = z.object({ password: z.string().min(6), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Ingresa tu contraseña y el código MFA." });
  const result = await pool.query("SELECT email, password_hash, mfa_enabled, mfa_secret_encrypted FROM users WHERE id = $1", [req.user.id]);
  const user = result.rows[0];
  if (!user?.mfa_enabled) return res.status(409).json({ message: "MFA no está activado." });
  if (!(await bcrypt.compare(parsed.data.password, user.password_hash))) return res.status(401).json({ message: "Contraseña incorrecta." });
  let valid = false;
  try { valid = verifyTotp(decryptMfaSecret(user.mfa_secret_encrypted), user.email, parsed.data.code); }
  catch { return res.status(503).json({ message: "La configuración de seguridad MFA no está disponible." }); }
  if (!valid) return res.status(401).json({ message: "Código MFA incorrecto." });
  await pool.query("UPDATE users SET mfa_enabled = FALSE, mfa_secret_encrypted = NULL, mfa_pending_secret_encrypted = NULL WHERE id = $1", [req.user.id]);
  await recordAudit({ userId: req.user.id, action: "security.mfa_disabled", entity: "user", entityId: req.user.id, req }).catch(() => {});
  res.json({ enabled: false });
}));

router.post("/register", asyncHandler(async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(180),
    password: z.string().min(8).max(72),
    documentNumber: z.string().regex(/^\d{8}$/)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Revisa los datos. Ingresa un DNI de 8 dígitos y una contraseña de al menos 8 caracteres." });
  }

  const { name, email, password, documentNumber } = parsed.data;
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, LOWER($2), $3, 'patient')
       RETURNING id, name, email, role`,
      [name, email, passwordHash]
    );
    const user = authPayload({ ...result.rows[0], documentNumber });
    await client.query(
      "INSERT INTO patient_profiles (user_id, document_number) VALUES ($1, $2)",
      [user.id, documentNumber]
    );
    await client.query("COMMIT");

    await recordAudit({ userId: user.id, action: "auth.register", entity: "user", entityId: user.id, req }).catch(() => {});

    const token = jwt.sign(user, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || "8h"
    });
    res.status(201).json({ token, user });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") {
      return res.status(409).json({ message: "Ya existe una cuenta con ese correo o DNI." });
    }
    throw error;
  } finally {
    client.release();
  }
}));

router.get("/me", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    "SELECT u.id, u.name, u.email, u.role, u.phone, pp.document_number FROM users u LEFT JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.id = $1",
    [req.user.id]
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Usuario no encontrado." });
  res.json({ user: { ...authPayload(result.rows[0]), phone: result.rows[0].phone } });
}));

export default router;
