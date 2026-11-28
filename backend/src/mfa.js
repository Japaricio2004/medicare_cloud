import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";

function encryptionKey() {
  const value = process.env.MFA_ENCRYPTION_KEY || "";
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, "hex");
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 32) return decoded;
  throw Object.assign(new Error("Configura MFA_ENCRYPTION_KEY con 32 bytes aleatorios en hexadecimal."), { status: 503 });
}

export function encryptMfaSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptMfaSecret(value) {
  const [version, encodedIv, encodedTag, encodedCiphertext] = String(value || "").split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext) throw new Error("Secreto MFA almacenado no válido.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedCiphertext, "base64url")), decipher.final()]).toString("utf8");
}

export function createTotp(secret, email) {
  return new OTPAuth.TOTP({ issuer: "MediCare Cloud", label: email, algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
}

export async function createMfaSetup(email) {
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  const totp = createTotp(secret, email);
  return { secret, qrCodeDataUrl: await QRCode.toDataURL(totp.toString()), encryptedSecret: encryptMfaSecret(secret) };
}

export function verifyTotp(secret, email, token) {
  if (!/^\d{6}$/.test(String(token || ""))) return false;
  return createTotp(secret, email).validate({ token: String(token), window: 1 }) !== null;
}
