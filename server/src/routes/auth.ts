import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import { User } from "../models/User";
import { Session } from "../models/Session";
import {
  hashPassword,
  hashSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  verifyPassword,
} from "../middleware/auth";
import { seedDefaultAutomationsForOwner } from "../services/automationRunner";
import type { AuthResponse, MeResponse } from "../types";

const router = Router();

function setSessionCookie(res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_MS,
    path: "/",
  });
}

// ─── POST /api/auth/register ──────────────────────────────────────────────────

router.post("/register", async (req: Request, res: Response): Promise<void> => {
  const { name, email, password } = (req.body ?? {}) as {
    name?: unknown;
    email?: unknown;
    password?: unknown;
  };

  if (typeof name !== "string" || name.trim().length < 2) {
    res.status(400).json({ error: "Name must be at least 2 characters." });
    return;
  }

  if (
    typeof email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    res.status(400).json({ error: "Please provide a valid email address." });
    return;
  }

  if (typeof password !== "string" || password.length < 6) {
    res.status(400).json({ error: "Password must be at least 6 characters." });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
    });

    // Give each new private workspace starter automation recipes
    await seedDefaultAutomationsForOwner(user._id).catch(() => undefined);

    const rawToken = crypto.randomBytes(32).toString("hex");
    await Session.create({
      tokenHash: hashSessionToken(rawToken),
      userId: user._id,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    setSessionCookie(res, rawToken);

    const response: AuthResponse = {
      token: rawToken,
      user: {
        _id: String(user._id),
        name: user.name,
        email: user.email,
        createdAt: user.createdAt.toISOString(),
      },
    };
    res.status(201).json(response);
  } catch (err) {
    console.error("[auth/register] Error:", err);
    res.status(500).json({ error: "Failed to create account." });
  }
});

// ─── POST /api/auth/login ─────────────────────────────────────────────────────

router.post("/login", async (req: Request, res: Response): Promise<void> => {
  const { email, password } = (req.body ?? {}) as {
    email?: unknown;
    password?: unknown;
  };

  if (typeof email !== "string" || typeof password !== "string") {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const user = await User.findOne({ email: normalizedEmail });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    await Session.create({
      tokenHash: hashSessionToken(rawToken),
      userId: user._id,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    setSessionCookie(res, rawToken);

    const response: AuthResponse = {
      token: rawToken,
      user: {
        _id: String(user._id),
        name: user.name,
        email: user.email,
        createdAt: user.createdAt.toISOString(),
      },
    };
    res.json(response);
  } catch (err) {
    console.error("[auth/login] Error:", err);
    res.status(500).json({ error: "Login failed." });
  }
});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

router.post("/logout", async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.sessionTokenHash) {
      await Session.deleteOne({ tokenHash: req.sessionTokenHash });
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    res.json({ ok: true });
  } catch (err) {
    console.error("[auth/logout] Error:", err);
    res.status(500).json({ error: "Logout failed." });
  }
});

// ─── GET /api/auth/me ─────────────────────────────────────────────────────────

router.get("/me", (req: Request, res: Response): void => {
  const response: MeResponse = { user: req.user ?? null };
  res.json(response);
});

export default router;
