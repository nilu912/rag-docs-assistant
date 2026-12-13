import express, {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import multer from "multer";
import path from "path";
import fs from "fs/promises";
import { createReadStream, createWriteStream } from "fs";
import { Chunk } from "../models/Chunk";
import { ChatSession } from "../models/ChatSession";
import { AutomationRun } from "../models/AutomationRun";
import { buildOwnerFilter, getOwnerObjectId } from "../middleware/auth";
import { chunkText } from "../services/chunking";
import {
  extractTextFromFile,
  isSupportedDocument,
} from "../services/textExtractor";
import { ingestWebUrl } from "../services/urlIngestor";
import { ensureVectorSearchIndex } from "../services/vectorSearch";
import { triggerUploadAutomations } from "../services/automationRunner";
import { getActiveProvider } from "../providers/providerFactory";
import type {
  ActivityPoint,
  CompareDocumentsRequest,
  CompareDocumentsResponse,
  DocumentAnalyticsRow,
  DocumentChunksResponse,
  DocumentListResponse,
  DocumentQuizResponse,
  IngestUrlRequest,
  QuizQuestion,
  UpdateDocumentMetadataRequest,
  UploadJobStatus,
  UploadResponse,
  WorkspaceAnalyticsResponse,
} from "../types";

const router = Router();

const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
const EMBED_CONCURRENCY = 4;
const INSERT_BATCH_SIZE = 200;
const SESSIONS_ROOT = path.resolve("uploads", "sessions");

interface UploadSession {
  uploadId: string;
  ownerKey: string;
  fileName: string;
  fileSize: number;
  totalParts: number;
  folder: string;
  tags: string[];
  receivedParts: Set<number>;
  dir: string;
  createdAt: number;
}

interface InternalUploadJob extends UploadJobStatus {
  ownerKey: string;
}

const uploadSessions = new Map<string, UploadSession>();
const uploadJobs = new Map<string, InternalUploadJob>();

function ownerToKey(ownerId: mongoose.Types.ObjectId | null): string {
  return ownerId ? String(ownerId) : "public";
}

function normalizeFolder(raw: unknown): string {
  if (typeof raw !== "string") return "General";
  const trimmed = raw.trim().slice(0, 48);
  return trimmed || "General";
}

function normalizeTags(raw: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.filter((v): v is string => typeof v === "string");
  } else if (typeof raw === "string") {
    list = raw.split(",");
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const clean = item.trim().slice(0, 30);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      result.push(clean);
    }
    if (result.length >= 10) break;
  }
  return result;
}

// ─── Multer config ────────────────────────────────────────────────────────────

const upload = multer({
  dest: "uploads/",
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (isSupportedDocument(file.originalname)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          "Unsupported file type. Allowed: PDF, DOCX, XLSX, XLS, CSV, JSON, MD, TXT."
        )
      );
    }
  },
});

// ─── Chunked Upload Endpoints ─────────────────────────────────────────────────

router.post("/upload/init", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const { fileName, fileSize, totalParts, folder, tags } = (req.body ?? {}) as {
    fileName?: unknown;
    fileSize?: unknown;
    totalParts?: unknown;
    folder?: unknown;
    tags?: unknown;
  };

  if (
    typeof fileName !== "string" ||
    !fileName.trim() ||
    !isSupportedDocument(fileName)
  ) {
    res.status(400).json({
      error:
        "Unsupported file type. Allowed: PDF, DOCX, XLSX, XLS, CSV, JSON, MD, TXT.",
    });
    return;
  }

  const sizeNum = Number(fileSize);
  const partsNum = Number(totalParts);
  if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > MAX_FILE_SIZE_BYTES) {
    res.status(413).json({
      error: `File size must be between 1 byte and ${Math.round(
        MAX_FILE_SIZE_BYTES / (1024 * 1024)
      )} MB.`,
    });
    return;
  }

  if (!Number.isInteger(partsNum) || partsNum < 1 || partsNum > 1000) {
    res.status(400).json({ error: "Invalid totalParts count." });
    return;
  }

  const uploadId = crypto.randomUUID();
  const safeBaseName = path.basename(fileName.trim());
  const dir = path.join(SESSIONS_ROOT, uploadId);

  try {
    await fs.mkdir(dir, { recursive: true });
    uploadSessions.set(uploadId, {
      uploadId,
      ownerKey: ownerToKey(ownerId),
      fileName: safeBaseName,
      fileSize: sizeNum,
      totalParts: partsNum,
      folder: normalizeFolder(folder),
      tags: normalizeTags(tags),
      receivedParts: new Set(),
      dir,
      createdAt: Date.now(),
    });
    res.status(201).json({ uploadId });
  } catch (err) {
    console.error("[upload/init] Error:", err);
    res.status(500).json({ error: "Failed to initialize upload session." });
  }
});

router.post(
  "/upload/part/:uploadId/:partIndex",
  express.raw({ type: "application/octet-stream", limit: "2mb" }),
  async (req: Request, res: Response): Promise<void> => {
    const ownerId = getOwnerObjectId(req);
    const { uploadId, partIndex } = req.params;
    const session = uploadSessions.get(uploadId);

    if (!session || session.ownerKey !== ownerToKey(ownerId)) {
      res.status(404).json({ error: "Upload session not found or expired." });
      return;
    }

    const idx = Number(partIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= session.totalParts) {
      res.status(400).json({ error: "Invalid part index." });
      return;
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "Empty part payload." });
      return;
    }

    try {
      const partPath = path.join(session.dir, `part_${idx}`);
      const partBytes = new Uint8Array(
        req.body.buffer,
        req.body.byteOffset,
        req.body.byteLength
      );
      await fs.writeFile(partPath, partBytes);
      session.receivedParts.add(idx);
      res.json({ receivedPart: idx });
    } catch (err) {
      console.error("[upload/part] Error:", err);
      res.status(500).json({ error: "Failed to write upload part." });
    }
  }
);

router.post(
  "/upload/complete/:uploadId",
  async (req: Request, res: Response): Promise<void> => {
    const ownerId = getOwnerObjectId(req);
    const ownerKey = ownerToKey(ownerId);
    const { uploadId } = req.params;
    const session = uploadSessions.get(uploadId);

    if (!session || session.ownerKey !== ownerKey) {
      res.status(404).json({ error: "Upload session not found or expired." });
      return;
    }

    if (session.receivedParts.size !== session.totalParts) {
      res.status(400).json({
        error: `Missing upload parts (${session.receivedParts.size}/${session.totalParts} received).`,
      });
      return;
    }

    const ext = path.extname(session.fileName).toLowerCase();
    const assembledPath = path.join(session.dir, `assembled${ext}`);

    try {
      await assembleParts(session, assembledPath);
      uploadSessions.delete(uploadId);

      const jobId = crypto.randomUUID();
      const job: InternalUploadJob = {
        jobId,
        ownerKey,
        sourceFile: session.fileName,
        status: "processing",
        stage: "extracting",
        processedChunks: 0,
        totalChunks: 0,
      };
      uploadJobs.set(jobId, job);

      void (async () => {
        try {
          job.stage = "extracting";
          const rawText = await extractTextFromFile(
            assembledPath,
            "",
            session.fileName
          );
          const chunksCreated = await indexRawText({
            rawText,
            sourceFile: session.fileName,
            ownerId,
            folder: session.folder,
            tags: session.tags,
            sourceUrl: null,
            onProgress: (update) => {
              Object.assign(job, update);
            },
          });
          job.status = "completed";
          job.stage = "done";
          job.chunksCreated = chunksCreated;
        } catch (err) {
          console.error("[upload/job] Error:", err);
          job.status = "failed";
          job.stage = "failed";
          job.error =
            err instanceof Error ? err.message : "Failed to process uploaded file.";
        } finally {
          await fs
            .rm(session.dir, { recursive: true, force: true })
            .catch(() => undefined);
          setTimeout(() => uploadJobs.delete(jobId), 15 * 60_000);
        }
      })();

      const { ownerKey: _omit, ...publicJob } = job;
      res.status(202).json(publicJob);
    } catch (err) {
      console.error("[upload/complete] Error:", err);
      await fs
        .rm(session.dir, { recursive: true, force: true })
        .catch(() => undefined);
      uploadSessions.delete(uploadId);
      res.status(500).json({ error: "Failed to assemble uploaded file." });
    }
  }
);

router.get("/upload/status/:jobId", (req: Request, res: Response): void => {
  const ownerKey = ownerToKey(getOwnerObjectId(req));
  const job = uploadJobs.get(req.params.jobId);
  if (!job || job.ownerKey !== ownerKey) {
    res.status(404).json({ error: "Upload job not found." });
    return;
  }
  const { ownerKey: _omit, ...publicJob } = job;
  res.json(publicJob);
});

// ─── POST /api/documents/upload (direct upload) ───────────────────────────────

router.post(
  "/upload",
  upload.single("file"),
  async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded." });
      return;
    }

    const ownerId = getOwnerObjectId(req);
    const { originalname, path: tempPath, mimetype } = req.file;
    const sourceFile = path.basename(originalname);
    const folder = normalizeFolder((req.body as Record<string, unknown>)?.folder);
    const tags = normalizeTags((req.body as Record<string, unknown>)?.tags);

    try {
      const rawText = await extractTextFromFile(tempPath, mimetype, sourceFile);
      const chunksCreated = await indexRawText({
        rawText,
        sourceFile,
        ownerId,
        folder,
        tags,
        sourceUrl: null,
      });

      const response: UploadResponse = {
        message: "Document uploaded and indexed successfully.",
        sourceFile,
        chunksCreated,
      };
      res.status(201).json(response);
    } catch (err) {
      console.error("[upload] Error:", err);
      const message =
        err instanceof Error ? err.message : "Unknown error during upload.";
      const status =
        message.includes("Could not extract") || message.includes("no text chunks")
          ? 422
          : 500;
      res.status(status).json({ error: message });
    } finally {
      await fs.unlink(tempPath).catch(() => undefined);
    }
  }
);

// ─── POST /api/documents/ingest-url ───────────────────────────────────────────

router.post("/ingest-url", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const { url, folder, tags } = (req.body ?? {}) as Partial<IngestUrlRequest>;

  if (!url || typeof url !== "string" || !url.trim()) {
    res.status(400).json({ error: "A valid http(s) URL is required." });
    return;
  }

  try {
    const ingested = await ingestWebUrl(url);
    const chunksCreated = await indexRawText({
      rawText: ingested.text,
      sourceFile: ingested.sourceFile,
      ownerId,
      folder: normalizeFolder(folder),
      tags: normalizeTags(tags),
      sourceUrl: ingested.sourceUrl,
    });

    const response: UploadResponse = {
      message: "Web page indexed successfully.",
      sourceFile: ingested.sourceFile,
      chunksCreated,
    };
    res.status(201).json(response);
  } catch (err) {
    console.error("[ingest-url] Error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to ingest URL content.";
    const status =
      message.includes("Invalid URL") ||
      message.includes("allowed") ||
      message.includes("restricted") ||
      message.includes("supported")
        ? 400
        : 500;
    res.status(status).json({ error: message });
  }
});

// Return clean JSON errors for Multer limit / filter errors
router.use((err: unknown, _req: Request, res: Response, next: NextFunction): void => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        error: `File too large. Maximum supported size is ${Math.round(
          MAX_FILE_SIZE_BYTES / (1024 * 1024)
        )} MB.`,
      });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  next(err);
});

// ─── GET /api/documents ───────────────────────────────────────────────────────

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);

  try {
    const docs = await Chunk.aggregate([
      { $match: buildOwnerFilter(ownerId) },
      {
        $group: {
          _id: "$sourceFile",
          chunkCount: { $sum: 1 },
          uploadedAt: { $max: "$uploadedAt" },
          folder: { $first: { $ifNull: ["$folder", "General"] } },
          tags: { $first: { $ifNull: ["$tags", []] } },
          sourceUrl: { $first: { $ifNull: ["$sourceUrl", null] } },
        },
      },
      { $sort: { uploadedAt: -1 } },
      {
        $project: {
          _id: 0,
          sourceFile: "$_id",
          chunkCount: 1,
          uploadedAt: 1,
          folder: 1,
          tags: 1,
          sourceUrl: 1,
        },
      },
    ]);

    const folderSet = new Set<string>(["General"]);
    for (const d of docs) {
      if (typeof d.folder === "string" && d.folder.trim()) {
        folderSet.add(d.folder.trim());
      }
    }

    const response: DocumentListResponse = {
      documents: docs,
      folders: Array.from(folderSet),
    };
    res.json(response);
  } catch (err) {
    console.error("[documents] Error:", err);
    res.status(500).json({ error: "Failed to fetch document list." });
  }
});

// ─── GET /api/documents/analytics ─────────────────────────────────────────────

router.get("/analytics", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const ownerFilter = buildOwnerFilter(ownerId);

  try {
    const [chunkDocs, chatSessions, automationRuns] = await Promise.all([
      Chunk.find(ownerFilter, {
        sourceFile: 1,
        folder: 1,
        tags: 1,
        sourceUrl: 1,
        text: 1,
        uploadedAt: 1,
      }).lean(),
      ChatSession.find(ownerFilter, { messages: 1, createdAt: 1 }).lean(),
      AutomationRun.find(ownerFilter, { createdAt: 1 }).lean(),
    ]);

    const docMap = new Map<
      string,
      {
        sourceFile: string;
        fileType: string;
        folder: string;
        tags: string[];
        chunkCount: number;
        wordCount: number;
        uploadedAt: Date;
      }
    >();

    for (const c of chunkDocs) {
      const words = c.text.trim() ? c.text.trim().split(/\s+/).length : 0;
      const existing = docMap.get(c.sourceFile);
      if (existing) {
        existing.chunkCount += 1;
        existing.wordCount += words;
        if (c.uploadedAt > existing.uploadedAt) {
          existing.uploadedAt = c.uploadedAt;
        }
      } else {
        const ext = c.sourceUrl
          ? "WEB"
          : (path.extname(c.sourceFile).slice(1).toUpperCase() || "DOC");
        docMap.set(c.sourceFile, {
          sourceFile: c.sourceFile,
          fileType: ext,
          folder: c.folder || "General",
          tags: Array.isArray(c.tags) ? c.tags : [],
          chunkCount: 1,
          wordCount: words,
          uploadedAt: c.uploadedAt,
        });
      }
    }

    const docRows: DocumentAnalyticsRow[] = Array.from(docMap.values())
      .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())
      .map((d) => ({
        ...d,
        uploadedAt: d.uploadedAt.toISOString(),
      }));

    const folderMap = new Map<string, { documents: number; chunks: number }>();
    const typeMap = new Map<string, number>();
    let totalWords = 0;

    for (const d of docRows) {
      totalWords += d.wordCount;
      const fEntry = folderMap.get(d.folder) ?? { documents: 0, chunks: 0 };
      fEntry.documents += 1;
      fEntry.chunks += d.chunkCount;
      folderMap.set(d.folder, fEntry);

      typeMap.set(d.fileType, (typeMap.get(d.fileType) ?? 0) + 1);
    }

    // 7-day activity timeline
    const activityMap = new Map<string, ActivityPoint>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000);
      const key = d.toISOString().slice(0, 10);
      activityMap.set(key, { date: key, chats: 0, automations: 0 });
    }

    let totalMessages = 0;
    for (const chat of chatSessions) {
      totalMessages += Array.isArray(chat.messages) ? chat.messages.length : 0;
      const key = chat.createdAt.toISOString().slice(0, 10);
      const pt = activityMap.get(key);
      if (pt) pt.chats += 1;
    }

    for (const run of automationRuns) {
      const key = run.createdAt.toISOString().slice(0, 10);
      const pt = activityMap.get(key);
      if (pt) pt.automations += 1;
    }

    const response: WorkspaceAnalyticsResponse = {
      totals: {
        documents: docRows.length,
        chunks: chunkDocs.length,
        words: totalWords,
        folders: folderMap.size,
        chats: chatSessions.length,
        messages: totalMessages,
        automationRuns: automationRuns.length,
      },
      byFolder: Array.from(folderMap.entries()).map(([label, stats]) => ({
        label,
        documents: stats.documents,
        chunks: stats.chunks,
      })),
      byFileType: Array.from(typeMap.entries()).map(([label, count]) => ({
        label,
        count,
      })),
      documents: docRows,
      activity: Array.from(activityMap.values()),
    };

    res.json(response);
  } catch (err) {
    console.error("[documents/analytics] Error:", err);
    res.status(500).json({ error: "Failed to load workspace analytics." });
  }
});

// ─── PATCH /api/documents/:sourceFile/metadata ────────────────────────────────

router.patch(
  "/:sourceFile/metadata",
  async (req: Request, res: Response): Promise<void> => {
    const ownerId = getOwnerObjectId(req);
    const decodedFile = decodeURIComponent(req.params.sourceFile);
    const { folder, tags } = (req.body ??
      {}) as Partial<UpdateDocumentMetadataRequest>;

    const updates: Record<string, unknown> = {};
    if (folder !== undefined) {
      updates.folder = normalizeFolder(folder);
    }
    if (tags !== undefined) {
      updates.tags = normalizeTags(tags);
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No metadata updates provided." });
      return;
    }

    try {
      const result = await Chunk.updateMany(
        { sourceFile: decodedFile, ...buildOwnerFilter(ownerId) },
        { $set: updates }
      );
      if (result.matchedCount === 0) {
        res.status(404).json({ error: `Document "${decodedFile}" not found.` });
        return;
      }
      res.json({
        sourceFile: decodedFile,
        ...updates,
        updatedChunks: result.modifiedCount,
      });
    } catch (err) {
      console.error("[documents/metadata] Error:", err);
      res.status(500).json({ error: "Failed to update document metadata." });
    }
  }
);

// ─── GET /api/documents/:sourceFile/chunks ───────────────────────────────────

router.get("/:sourceFile/chunks", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const decodedFile = decodeURIComponent(req.params.sourceFile);

  try {
    const rawChunks = await Chunk.find(
      { sourceFile: decodedFile, ...buildOwnerFilter(ownerId) },
      { text: 1, chunkIndex: 1, uploadedAt: 1, embedding: 1 }
    )
      .sort({ chunkIndex: 1 })
      .limit(250)
      .lean();

    if (rawChunks.length === 0) {
      res.status(404).json({ error: `Document "${decodedFile}" not found.` });
      return;
    }

    const totalChunks = await Chunk.countDocuments({
      sourceFile: decodedFile,
      ...buildOwnerFilter(ownerId),
    });

    const response: DocumentChunksResponse = {
      sourceFile: decodedFile,
      totalChunks,
      chunks: rawChunks.map((c) => ({
        chunkIndex: c.chunkIndex,
        text: c.text,
        wordCount: c.text.trim() ? c.text.trim().split(/\s+/).length : 0,
        embeddingDimensions: Array.isArray(c.embedding) ? c.embedding.length : 0,
        uploadedAt: c.uploadedAt.toISOString(),
      })),
    };
    res.json(response);
  } catch (err) {
    console.error("[documents/chunks] Error:", err);
    res.status(500).json({ error: "Failed to load document chunks." });
  }
});

// ─── POST /api/documents/:sourceFile/quiz ────────────────────────────────────

router.post("/:sourceFile/quiz", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const decodedFile = decodeURIComponent(req.params.sourceFile);

  try {
    const docs = await Chunk.find(
      { sourceFile: decodedFile, ...buildOwnerFilter(ownerId) },
      { text: 1, chunkIndex: 1 }
    )
      .sort({ chunkIndex: 1 })
      .limit(6)
      .lean();

    if (docs.length === 0) {
      res.status(404).json({ error: `Document "${decodedFile}" not found.` });
      return;
    }

    const provider = getActiveProvider();
    const quizPrompt = `Based strictly on the provided document context, generate 5 multiple-choice quiz questions to test understanding of the key facts.
Return ONLY a valid JSON array (no markdown fences, no commentary) using this exact structure:
[
  {
    "question": "Clear question text?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "explanation": "Brief explanation referencing the document."
  }
]`;

    const rawOutput = await provider.generateCompletion(
      quizPrompt,
      docs.map((d) => d.text)
    );

    const parsed = extractQuizQuestions(rawOutput);
    if (parsed.length === 0) {
      res.status(502).json({
        error:
          "Could not parse quiz questions from the active LLM response. Try again.",
      });
      return;
    }

    const response: DocumentQuizResponse = {
      sourceFile: decodedFile,
      questions: parsed,
    };
    res.json(response);
  } catch (err) {
    console.error("[documents/quiz] Error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to generate quiz.";
    res.status(500).json({ error: message });
  }
});

// ─── POST /api/documents/compare ──────────────────────────────────────────────

router.post("/compare", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const { fileA, fileB, focusPrompt } = (req.body ??
    {}) as Partial<CompareDocumentsRequest>;

  if (
    typeof fileA !== "string" ||
    !fileA.trim() ||
    typeof fileB !== "string" ||
    !fileB.trim()
  ) {
    res.status(400).json({ error: "Both fileA and fileB are required." });
    return;
  }

  const nameA = fileA.trim();
  const nameB = fileB.trim();
  if (nameA === nameB) {
    res.status(400).json({ error: "Select two different documents to compare." });
    return;
  }

  try {
    const ownerFilter = buildOwnerFilter(ownerId);
    const [chunksA, chunksB] = await Promise.all([
      Chunk.find({ sourceFile: nameA, ...ownerFilter }, { text: 1, chunkIndex: 1 })
        .sort({ chunkIndex: 1 })
        .limit(5)
        .lean(),
      Chunk.find({ sourceFile: nameB, ...ownerFilter }, { text: 1, chunkIndex: 1 })
        .sort({ chunkIndex: 1 })
        .limit(5)
        .lean(),
    ]);

    if (chunksA.length === 0 || chunksB.length === 0) {
      res.status(404).json({
        error: "One or both selected documents were not found in this workspace.",
      });
      return;
    }

    const combinedContext = [
      `=== DOCUMENT A (${nameA}) ===\n` +
        chunksA.map((c) => `[A#${c.chunkIndex}] ${c.text}`).join("\n\n"),
      `=== DOCUMENT B (${nameB}) ===\n` +
        chunksB.map((c) => `[B#${c.chunkIndex}] ${c.text}`).join("\n\n"),
    ];

    const focusLine =
      typeof focusPrompt === "string" && focusPrompt.trim()
        ? `\nSpecific comparison focus: ${focusPrompt.trim()}`
        : "";

    const prompt = `Compare Document A ("${nameA}") and Document B ("${nameB}") strictly based on the provided context.${focusLine}

Structure your answer clearly with these markdown headings:
### Overview
### Key Similarities
### Key Differences
### Unique to ${nameA}
### Unique to ${nameB}`;

    const provider = getActiveProvider();
    const comparison = await provider.generateCompletion(prompt, combinedContext);

    const response: CompareDocumentsResponse = {
      fileA: nameA,
      fileB: nameB,
      comparison,
      chunksUsedA: chunksA.length,
      chunksUsedB: chunksB.length,
    };
    res.json(response);
  } catch (err) {
    console.error("[documents/compare] Error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to compare documents.";
    res.status(500).json({ error: message });
  }
});

// ─── DELETE /api/documents/:sourceFile ───────────────────────────────────────

router.delete("/:sourceFile", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const { sourceFile } = req.params;
  try {
    const result = await Chunk.deleteMany({
      sourceFile: decodeURIComponent(sourceFile),
      ...buildOwnerFilter(ownerId),
    });
    res.json({ message: `Deleted ${result.deletedCount} chunks for "${sourceFile}".` });
  } catch (err) {
    console.error("[documents/delete] Error:", err);
    res.status(500).json({ error: "Failed to delete document." });
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function assembleParts(
  session: UploadSession,
  targetPath: string
): Promise<void> {
  const out = createWriteStream(targetPath);
  try {
    for (let i = 0; i < session.totalParts; i++) {
      const partPath = path.join(session.dir, `part_${i}`);
      await new Promise<void>((resolve, reject) => {
        const reader = createReadStream(partPath);
        reader.on("error", reject);
        reader.on("end", resolve);
        reader.pipe(out, { end: false });
      });
    }
    await new Promise<void>((resolve, reject) => {
      out.on("error", reject);
      out.on("finish", resolve);
      out.end();
    });
  } catch (err) {
    out.destroy();
    throw err;
  }
}

async function indexRawText(params: {
  rawText: string;
  sourceFile: string;
  ownerId: mongoose.Types.ObjectId | null;
  folder: string;
  tags: string[];
  sourceUrl: string | null;
  onProgress?: (update: Partial<UploadJobStatus>) => void;
}): Promise<number> {
  const { rawText, sourceFile, ownerId, folder, tags, sourceUrl, onProgress } =
    params;

  if (!rawText.trim()) {
    throw new Error("Could not extract any text from the uploaded source.");
  }

  onProgress?.({ stage: "chunking" });
  const chunks = chunkText(rawText);
  if (chunks.length === 0) {
    throw new Error("Document produced no text chunks after processing.");
  }

  // Delete any existing chunks for this sourceFile within the same owner's workspace
  await Chunk.deleteMany({ sourceFile, ...buildOwnerFilter(ownerId) });

  const provider = getActiveProvider();
  const uploadedAt = new Date();
  let processed = 0;

  onProgress?.({
    stage: "embedding",
    totalChunks: chunks.length,
    processedChunks: 0,
  });

  const chunkDocs = new Array<{
    text: string;
    embedding: number[];
    sourceFile: string;
    chunkIndex: number;
    folder: string;
    tags: string[];
    sourceUrl: string | null;
    ownerId: mongoose.Types.ObjectId | null;
    uploadedAt: Date;
  }>(chunks.length);

  let cursor = 0;
  const workerCount = Math.min(EMBED_CONCURRENCY, chunks.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < chunks.length) {
        const idx = cursor++;
        const { text, chunkIndex } = chunks[idx];
        const embedding = await provider.generateEmbedding(text);
        chunkDocs[idx] = {
          text,
          embedding,
          sourceFile,
          chunkIndex,
          folder,
          tags,
          sourceUrl,
          ownerId,
          uploadedAt,
        };
        processed++;
        onProgress?.({ processedChunks: processed });
      }
    })
  );

  onProgress?.({ stage: "saving" });
  for (let i = 0; i < chunkDocs.length; i += INSERT_BATCH_SIZE) {
    await Chunk.insertMany(chunkDocs.slice(i, i + INSERT_BATCH_SIZE));
  }

  await ensureVectorSearchIndex(chunkDocs[0].embedding.length);
  triggerUploadAutomations(sourceFile, ownerId);

  return chunkDocs.length;
}

function extractQuizQuestions(raw: string): QuizQuestion[] {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end <= start) return [];

  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1)) as unknown[];
    if (!Array.isArray(arr)) return [];

    return arr
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object")
      )
      .map((item) => {
        const question =
          typeof item.question === "string" ? item.question.trim() : "";
        const options = Array.isArray(item.options)
          ? item.options
              .filter(
                (o): o is string => typeof o === "string" && o.trim().length > 0
              )
              .slice(0, 4)
          : [];
        const rawIdx = Number(item.correctIndex);
        const correctIndex =
          Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length
            ? rawIdx
            : 0;
        const explanation =
          typeof item.explanation === "string" ? item.explanation.trim() : "";
        return { question, options, correctIndex, explanation };
      })
      .filter((q) => q.question.length > 0 && q.options.length >= 2)
      .slice(0, 5);
  } catch {
    return [];
  }
}

export default router;
