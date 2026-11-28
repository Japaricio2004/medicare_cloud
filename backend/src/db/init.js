import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { pool } from "./pool.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schema = await fs.readFile(path.join(__dirname, "schema.sql"), "utf8");

try {
  await pool.query(schema);
  console.log("Esquema de MediCare Cloud creado/verificado correctamente.");
} catch (error) {
  console.error("No se pudo inicializar la base de datos:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
