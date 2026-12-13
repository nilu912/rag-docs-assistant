import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { ChatSession } from "../models/ChatSession";
import {
  buildFolderFilter,
  buildOwnerFilter,
  getOwnerObjectId,
} from "../middleware/auth";
import { getActiveProvider, getActiveProviderName } from "../providers/providerFactory";
import { searchSimilarChunks, toSourceReferences } from "../services/vectorSearch";
import type {
  AskRequest,
  AskResponse,
  ChatMessageRecord,
  ChatMode,
  SourceReference,
} from "../types";

const router = Router();

function formatTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function persistChatExchange(params: {
  ownerId: mongoose.Types.ObjectId | null;
  chatId?: string;
  mode: ChatMode;
  question: string;
  answer: string;
  sources: SourceReference[];
}): Promise<string | undefined> {
  const { ownerId, chatId, mode, question, answer, sources } = params;
  const provider = getActiveProviderName();
  const timestamp = formatTime();

  const userMsg: ChatMessageRecord = {
    id: crypto.randomUUID(),
    role: "user",
    content: question,
    timestamp,
  };

  const assistantMsg: ChatMessageRecord = {
    id: crypto.randomUUID(),
    role: "assistant",
    content: answer,
    timestamp,
    provider,
    sources,
  };

  if (chatId && mongoose.Types.ObjectId.isValid(chatId)) {
    const existing = await ChatSession.findOne({
      _id: chatId,
      ...buildOwnerFilter(ownerId),
    });
    if (existing) {
      if (
        existing.messages.length === 0 ||
        existing.title === "New Document Chat" ||
        existing.title === "New General Chat"
      ) {
        existing.title = question.slice(0, 70);
      }
      existing.messages.push(userMsg, assistantMsg);
      await existing.save();
      return String(existing._id);
    }
  }

  const created = await ChatSession.create({
    ownerId,
    title: question.slice(0, 70),
    mode,
    messages: [userMsg, assistantMsg],
  });
  return String(created._id);
}

// ─── POST /api/ask ────────────────────────────────────────────────────────────

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const {
    question,
    mode = "rag",
    sourceFile,
    folder,
    history,
    chatId,
  } = req.body as Partial<AskRequest>;

  if (!question || typeof question !== "string" || !question.trim()) {
    res.status(400).json({ error: "A non-empty question string is required." });
    return;
  }

  const ownerId = getOwnerObjectId(req);
  const resolvedMode: ChatMode = mode === "general" ? "general" : "rag";
  const trimmedQuestion = question.trim();

  try {
    const provider = getActiveProvider();

    if (resolvedMode === "general") {
      const safeHistory = Array.isArray(history)
        ? history.filter(
            (m) =>
              m &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string"
          )
        : [];

      const answer = await provider.generateGeneralCompletion(
        trimmedQuestion,
        safeHistory
      );

      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "general",
        question: trimmedQuestion,
        answer,
        sources: [],
      });

      const response: AskResponse = {
        answer,
        sources: [],
        mode: "general",
        chatId: savedChatId,
      };
      res.json(response);
      return;
    }

    const scopedFile =
      typeof sourceFile === "string" && sourceFile.trim()
        ? sourceFile.trim()
        : undefined;
    const scopedFolder =
      !scopedFile && typeof folder === "string" && folder.trim()
        ? folder.trim()
        : undefined;

    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
      ...(scopedFile ? { sourceFile: scopedFile } : {}),
      ...(scopedFolder ? buildFolderFilter(scopedFolder) : {}),
    };
    const chunkCount = await mongoose.connection
      .collection("chunks")
      .countDocuments(filter);

    if (chunkCount === 0) {
      const answer = scopedFile
        ? `No indexed chunks found for "${scopedFile}". Please upload it first.`
        : scopedFolder
        ? `No indexed documents found in folder "${scopedFolder}".`
        : "No documents have been uploaded yet in this workspace. Please upload a document first.";
      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "rag",
        question: trimmedQuestion,
        answer,
        sources: [],
      });
      const response: AskResponse = {
        answer,
        sources: [],
        mode: "rag",
        chatId: savedChatId,
      };
      res.json(response);
      return;
    }

    // 1. Embed the question
    const queryEmbedding = await provider.generateEmbedding(trimmedQuestion);

    // 2. Retrieve the top-k most relevant chunks strictly within owner's workspace
    const rawResults = await searchSimilarChunks(
      queryEmbedding,
      5,
      scopedFile,
      ownerId,
      scopedFolder
    );

    if (rawResults.length === 0) {
      const answer =
        "No matching document chunks were found for the active embedding model. If you switched LLM providers after uploading, please re-upload your documents.";
      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "rag",
        question: trimmedQuestion,
        answer,
        sources: [],
      });
      const response: AskResponse = {
        answer,
        sources: [],
        mode: "rag",
        chatId: savedChatId,
      };
      res.json(response);
      return;
    }

    // 3. Build context from retrieved chunks
    const contextTexts = rawResults.map((r) => r.text);

    // 4. Generate answer grounded in context
    const answer = await provider.generateCompletion(trimmedQuestion, contextTexts);
    const sources = toSourceReferences(rawResults);

    const savedChatId = await persistChatExchange({
      ownerId,
      chatId,
      mode: "rag",
      question: trimmedQuestion,
      answer,
      sources,
    });

    const response: AskResponse = {
      answer,
      sources,
      mode: "rag",
      chatId: savedChatId,
    };

    res.json(response);
  } catch (err) {
    console.error("[ask] Error:", err);
    const message = err instanceof Error ? err.message : "Unknown error during Q&A.";
    res.status(500).json({ error: message });
  }
});

// ─── POST /api/ask/stream (SSE live token streaming) ─────────────────────────

function sendSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.post("/stream", async (req: Request, res: Response): Promise<void> => {
  const {
    question,
    mode = "rag",
    sourceFile,
    folder,
    history,
    chatId,
  } = req.body as Partial<AskRequest>;

  if (!question || typeof question !== "string" || !question.trim()) {
    res.status(400).json({ error: "A non-empty question string is required." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const ownerId = getOwnerObjectId(req);
  const resolvedMode: ChatMode = mode === "general" ? "general" : "rag";
  const trimmedQuestion = question.trim();

  try {
    const provider = getActiveProvider();

    if (resolvedMode === "general") {
      sendSse(res, "status", { stage: "Generating response…" });
      const safeHistory = Array.isArray(history)
        ? history.filter(
            (m) =>
              m &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string"
          )
        : [];

      const answer = await provider.generateGeneralCompletionStream(
        trimmedQuestion,
        safeHistory,
        (token) => sendSse(res, "token", { token })
      );

      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "general",
        question: trimmedQuestion,
        answer,
        sources: [],
      });

      sendSse(res, "done", {
        answer,
        sources: [],
        mode: "general",
        chatId: savedChatId,
      });
      res.end();
      return;
    }

    const scopedFile =
      typeof sourceFile === "string" && sourceFile.trim()
        ? sourceFile.trim()
        : undefined;
    const scopedFolder =
      !scopedFile && typeof folder === "string" && folder.trim()
        ? folder.trim()
        : undefined;

    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
      ...(scopedFile ? { sourceFile: scopedFile } : {}),
      ...(scopedFolder ? buildFolderFilter(scopedFolder) : {}),
    };
    const chunkCount = await mongoose.connection
      .collection("chunks")
      .countDocuments(filter);

    if (chunkCount === 0) {
      const answer = scopedFile
        ? `No indexed chunks found for "${scopedFile}". Please upload it first.`
        : scopedFolder
        ? `No indexed documents found in folder "${scopedFolder}".`
        : "No documents have been uploaded yet in this workspace. Please upload a document first.";
      sendSse(res, "token", { token: answer });
      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "rag",
        question: trimmedQuestion,
        answer,
        sources: [],
      });
      sendSse(res, "done", {
        answer,
        sources: [],
        mode: "rag",
        chatId: savedChatId,
      });
      res.end();
      return;
    }

    sendSse(res, "status", { stage: "Searching vector index…" });
    const queryEmbedding = await provider.generateEmbedding(trimmedQuestion);
    const rawResults = await searchSimilarChunks(
      queryEmbedding,
      5,
      scopedFile,
      ownerId,
      scopedFolder
    );

    if (rawResults.length === 0) {
      const answer =
        "No matching document chunks were found for the active embedding model. If you switched LLM providers after uploading, please re-upload your documents.";
      sendSse(res, "token", { token: answer });
      const savedChatId = await persistChatExchange({
        ownerId,
        chatId,
        mode: "rag",
        question: trimmedQuestion,
        answer,
        sources: [],
      });
      sendSse(res, "done", {
        answer,
        sources: [],
        mode: "rag",
        chatId: savedChatId,
      });
      res.end();
      return;
    }

    const sources = toSourceReferences(rawResults);
    sendSse(res, "sources", { sources });
    sendSse(res, "status", { stage: "Generating grounded answer…" });

    const answer = await provider.generateCompletionStream(
      trimmedQuestion,
      rawResults.map((r) => r.text),
      (token) => sendSse(res, "token", { token })
    );

    const savedChatId = await persistChatExchange({
      ownerId,
      chatId,
      mode: "rag",
      question: trimmedQuestion,
      answer,
      sources,
    });

    sendSse(res, "done", {
      answer,
      sources,
      mode: "rag",
      chatId: savedChatId,
    });
    res.end();
  } catch (err) {
    console.error("[ask/stream] Error:", err);
    const message =
      err instanceof Error ? err.message : "Unknown error during streaming Q&A.";
    sendSse(res, "error", { error: message });
    res.end();
  }
});

export default router;
