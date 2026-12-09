import cors from "cors";
import express from "express";

import healthRoutes from "./routes/healthRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import transactionsRoutes from "./routes/transactionsRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import budgetsRoutes from "./routes/budgetsRoutes.js";
import goalsRoutes from "./routes/goalsRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import assistantRoutes from "./routes/assistantRoutes.js";
import notificationsRoutes from "./routes/notificationsRoutes.js";
import reportsRoutes from "./routes/reportsRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import anomaliesRoutes from "./routes/anomaliesRoutes.js";

import {
  errorHandler,
  notFound,
} from "./middleware/errorHandler.js";

const app = express();

// =========================
// REQUEST LOGGING
// =========================

app.use((req, res, next) => {
  console.log("INCOMING REQUEST:", req.method, req.url);
  next();
});

// =========================
// CORS CONFIGURATION
// =========================

app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "https://finsightaiweb.vercel.app",
    ],
    credentials: true,
  }),
);

// =========================
// MIDDLEWARE
// =========================

app.use(express.json());

// =========================
// API ROUTES
// =========================

app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/transactions", transactionsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/budgets", budgetsRoutes);
app.use("/api/goals", goalsRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/anomalies", anomaliesRoutes);

// =========================
// ERROR HANDLING
// =========================

app.use(notFound);
app.use(errorHandler);

export default app;
