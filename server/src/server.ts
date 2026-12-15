import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import path from "path";

import { attachAuth } from "./middleware/auth";
import authRouter from "./routes/auth";
import chatsRouter from "./routes/chats";
import documentsRouter from "./routes/documents";
import askRouter from "./routes/ask";
import configRouter from "./routes/config";
import automationsRouter from "./routes/automations";
import {
  seedDefaultAutomationsIfEmpty,
  startAutomationScheduler,
} from "./services/automationRunner";

const app = express();
const PORT = Number(process.env.PORT ?? 5050);

// ─── Middleware ───────────────────────────────────────────────────────────────

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : ["https://lexusnc.me", "http://localhost:5173"];

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(attachAuth);

// ─── API Routes ───────────────────────────────────────────────────────────────

app.use("/api/auth", authRouter);
app.use("/api/chats", chatsRouter);
app.use("/api/documents", documentsRouter);
app.use("/api/ask", askRouter);
app.use("/api/config", configRouter);
app.use("/api/automations", automationsRouter);

// ─── Health check ─────────────────────────────────────────────────────────────

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ─── Serve static client build in production ─────────────────────────────────

if (process.env.NODE_ENV === "production") {
  const clientBuild = path.join(__dirname, "../../client/dist");
  app.use(express.static(clientBuild));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(clientBuild, "index.html"));
  });
}

// ─── MongoDB connection ───────────────────────────────────────────────────────

async function startServer(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("MONGODB_URI is not set. Please add it to your .env file.");
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri);
    console.log("✅  MongoDB connected");
    await seedDefaultAutomationsIfEmpty();
    startAutomationScheduler();
  } catch (err) {
    console.error("❌  MongoDB connection failed:", err);
    process.exit(1);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀  Server running on http://localhost:${PORT}`);
    console.log(`    LLM Provider: ${process.env.LLM_PROVIDER ?? "ollama"}`);
    console.log(`    Environment:  ${process.env.NODE_ENV ?? "development"}`);
  });
}

startServer();
