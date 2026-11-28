import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { pool } from "./db/pool.js";
import authRoutes from "./routes/auth.js";
import doctorRoutes from "./routes/doctors.js";
import appointmentRoutes from "./routes/appointments.js";
import triageRoutes from "./routes/triage.js";
import consultationRoutes from "./routes/consultations.js";
import dashboardRoutes from "./routes/dashboard.js";
import userRoutes from "./routes/users.js";
import notificationRoutes from "./routes/notifications.js";
import auditRoutes from "./routes/audit.js";
import operationsRoutes from "./routes/operations.js";
import documentRoutes from "./routes/documents.js";
import clinicalRecordRoutes from "./routes/clinical-records.js";

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN?.split(",") || "http://localhost:5173",
  credentials: false
}));
app.use(express.json({ limit: "1mb" }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Demasiados intentos. Intenta nuevamente en unos minutos." }
});

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", service: "MediCare Cloud API", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "disconnected" });
  }
});

app.use("/api/auth/login", loginLimiter);
app.use("/api/auth/mfa", loginLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/triage", triageRoutes);
app.use("/api/consultations", consultationRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/users", userRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/operations", operationsRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/clinical-records", clinicalRecordRoutes);

app.use((req, res) => {
  res.status(404).json({ message: `Ruta no encontrada: ${req.method} ${req.path}` });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = Number(error.status);
  const safeStatus = Number.isInteger(status) && status >= 400 && status < 600 ? status : 500;
  res.status(safeStatus).json({ message: safeStatus !== 500 || process.env.NODE_ENV !== "production" ? error.message || "Error interno del servidor." : "Ocurrió un error interno." });
});

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`MediCare Cloud API disponible en puerto ${port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} recibido; cerrando conexiones del servidor.`);
  const forceExit = setTimeout(() => process.exit(1), 10000);
  forceExit.unref();
  server.close(async (error) => {
    if (error) {
      console.error("Error al cerrar el servidor:", error.message);
      process.exitCode = 1;
    }
    try {
      await pool.end();
    } catch (poolError) {
      console.error("Error al cerrar PostgreSQL:", poolError.message);
      process.exitCode = 1;
    } finally {
      clearTimeout(forceExit);
    }
  });
}

process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
process.on("SIGINT", () => { void shutdown("SIGINT"); });
