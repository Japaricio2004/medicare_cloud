import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { pool } from "./pool.js";

dotenv.config();
try {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "Administración MediCare";
  const existing = await pool.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
  if (!email || !password) {
    if (!existing.rows.length) throw new Error("Configura ADMIN_EMAIL y ADMIN_PASSWORD (mínimo 12 caracteres) en backend/.env.");
    console.log("Ya existe un administrador; no se modificaron cuentas.");
  } else {
    if (password.length < 12) throw new Error("ADMIN_PASSWORD debe tener al menos 12 caracteres.");
    const account = await pool.query("SELECT role FROM users WHERE email = $1", [email]);
    if (account.rows.length) {
      if (account.rows[0].role !== "admin") throw new Error("ADMIN_EMAIL pertenece a una cuenta sin rol administrador.");
      console.log("El administrador configurado ya existe; no se modificó su contraseña.");
    } else {
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')",
      [name, email, hash]
    );
    console.log("Cuenta administradora inicial creada.");
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
