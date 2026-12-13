import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { ChatSession } from "../models/ChatSession";
import { buildOwnerFilter, getOwnerObjectId } from "../middleware/auth";
import type {
  ChatMode,
  ChatSessionDetail,
  ChatSessionSummary,
} from "../types";

const router = Router();

// ─── GET /api/chats ───────────────────────────────────────────────────────────

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const modeParam = req.query.mode;

  const filter: Record<string, unknown> = { ...buildOwnerFilter(ownerId) };
  if (modeParam === "rag" || modeParam === "general") {
    filter.mode = modeParam;
  }

  try {
    const sessions = await ChatSession.find(filter)
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();

    const summaries: ChatSessionSummary[] = sessions.map((s) => {
      const last = s.messages[s.messages.length - 1];
      return {
        _id: String(s._id),
        title: s.title,
        mode: s.mode,
        messageCount: s.messages.length,
        lastMessagePreview: last ? last.content.slice(0, 90) : undefined,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      };
    });

    res.json({ chats: summaries });
  } catch (err) {
    console.error("[chats] List error:", err);
    res.status(500).json({ error: "Failed to fetch chat history." });
  }
});

// ─── GET /api/chats/:id ───────────────────────────────────────────────────────

router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: "Invalid chat ID." });
    return;
  }

  const ownerId = getOwnerObjectId(req);

  try {
    const session = await ChatSession.findOne({
      _id: id,
      ...buildOwnerFilter(ownerId),
    }).lean();

    if (!session) {
      res.status(404).json({ error: "Chat session not found." });
      return;
    }

    const detail: ChatSessionDetail = {
      _id: String(session._id),
      title: session.title,
      mode: session.mode,
      messages: session.messages,
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
    res.json(detail);
  } catch (err) {
    console.error("[chats] Detail error:", err);
    res.status(500).json({ error: "Failed to load chat session." });
  }
});

// ─── POST /api/chats ──────────────────────────────────────────────────────────

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const { title, mode = "rag" } = (req.body ?? {}) as {
    title?: unknown;
    mode?: unknown;
  };

  const resolvedMode: ChatMode = mode === "general" ? "general" : "rag";
  const resolvedTitle =
    typeof title === "string" && title.trim()
      ? title.trim().slice(0, 80)
      : resolvedMode === "rag"
      ? "New Document Chat"
      : "New General Chat";

  try {
    const created = await ChatSession.create({
      ownerId,
      title: resolvedTitle,
      mode: resolvedMode,
      messages: [],
    });

    const detail: ChatSessionDetail = {
      _id: String(created._id),
      title: created.title,
      mode: created.mode,
      messages: created.messages,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
    res.status(201).json(detail);
  } catch (err) {
    console.error("[chats] Create error:", err);
    res.status(500).json({ error: "Failed to create chat session." });
  }
});

// ─── DELETE /api/chats/:id ────────────────────────────────────────────────────

router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: "Invalid chat ID." });
    return;
  }

  const ownerId = getOwnerObjectId(req);

  try {
    const deleted = await ChatSession.findOneAndDelete({
      _id: id,
      ...buildOwnerFilter(ownerId),
    });

    if (!deleted) {
      res.status(404).json({ error: "Chat session not found." });
      return;
    }

    res.json({ message: "Chat session deleted." });
  } catch (err) {
    console.error("[chats] Delete error:", err);
    res.status(500).json({ error: "Failed to delete chat session." });
  }
});

export default router;
