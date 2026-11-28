import fs from "node:fs";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const { Pool } = pg;
const connectionConfig = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.PGHOST || "localhost",
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || "medicare_cloud",
      user: process.env.PGUSER || "medicare_user",
      password: process.env.PGPASSWORD
    };
const ssl = process.env.DATABASE_SSL === "true"
  ? {
      rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
      ...(process.env.DATABASE_SSL_CA_FILE
        ? { ca: fs.readFileSync(process.env.DATABASE_SSL_CA_FILE, "utf8") }
        : {})
    }
  : undefined;

export const pool = new Pool({ ...connectionConfig, ssl });

pool.on("error", (error) => {
  console.error("Error inesperado en el pool de PostgreSQL:", error);
});
