import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";

export async function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: "Inicia sesión para continuar." });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "La sesión expiró o no es válida." });
  }

  try {
    const active = await pool.query("SELECT name, email, role, is_active FROM users WHERE id = $1", [req.user.id]);
    if (!active.rows[0]?.is_active) {
      return res.status(401).json({ message: "La cuenta está desactivada o la sesión ya no es válida." });
    }
    req.user.name = active.rows[0].name;
    req.user.email = active.rows[0].email;
    req.user.role = active.rows[0].role;
    next();
  } catch (error) {
    next(error);
  }
}

export function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: "No tienes permisos para realizar esta acción." });
    }
    next();
  };
}
