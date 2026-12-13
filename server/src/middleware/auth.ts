import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { Session } from "../models/Session";
import { User } from "../models/User";
import type { UserProfile } from "../types";

export const SESSION_COOKIE_NAME = "rag_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile | null;
      sessionTokenHash?: string | null;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
}

/**
 * Optional auth middleware: attaches `req.user` if a valid session token is
 * present, or sets `req.user = null` for anonymous local-space requests.
 */
export async function attachAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  req.user = null;
  req.sessionTokenHash = null;

  const rawToken = extractToken(req);
  if (!rawToken) {
    next();
    return;
  }

  try {
    const tokenHash = hashSessionToken(rawToken);
    const session = await Session.findOne({
      tokenHash,
      expiresAt: { $gt: new Date() },
    }).lean();

    if (!session) {
      next();
      return;
    }

    const user = await User.findById(session.userId)
      .select({ name: 1, email: 1, createdAt: 1 })
      .lean();

    if (user) {
      req.user = {
        _id: String(user._id),
        name: user.name,
        email: user.email,
        createdAt: user.createdAt.toISOString(),
      };
      req.sessionTokenHash = tokenHash;
    }
  } catch (err) {
    console.error("[auth] Session lookup error:", err);
  }

  next();
}

export function getOwnerObjectId(req: Request): mongoose.Types.ObjectId | null {
  if (!req.user?._id) return null;
  return new mongoose.Types.ObjectId(req.user._id);
}

/**
 * Builds a MongoDB query filter isolating private user records from the
 * shared public/local workspace (`ownerId: null` or missing `ownerId`).
 */
export function buildOwnerFilter(
  ownerId: mongoose.Types.ObjectId | null
): Record<string, unknown> {
  if (ownerId) {
    return { ownerId };
  }
  return { $or: [{ ownerId: null }, { ownerId: { $exists: false } }] };
}

/**
 * Builds a MongoDB folder filter where "General" also matches legacy chunks
 * uploaded before folders were introduced.
 */
export function buildFolderFilter(folder: string): Record<string, unknown> {
  if (folder === "General") {
    return {
      $or: [
        { folder: "General" },
        { folder: null },
        { folder: { $exists: false } },
      ],
    };
  }
  return { folder };
}
