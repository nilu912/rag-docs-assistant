import { Router, type Request, type Response } from "express";
import multer from "multer";
import path from "path";
import fs from "fs/promises";
import pdfParse from "pdf-parse";
import { Chunk } from "../models/Chunk";
import { chunkText } from "../services/chunking";
import { getActiveProvider } from "../providers/providerFactory";
import type { UploadResponse, DocumentListResponse } from "../types.js";

const router = Router();

// ─── Multer config ────────────────────────────────────────────────────────────

const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === ".pdf" || ext === ".txt") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF and TXT files are supported."));
    }
  },
});

// ─── POST /api/documents/upload ───────────────────────────────────────────────

router.post(
  "/upload",
  upload.single("file"),
  async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded." });
      return;
    }

    const { originalname, path: tempPath, mimetype } = req.file;
    const sourceFile = originalname;

    try {
      // 1. Extract text
      const rawText = await extractText(tempPath, mimetype, originalname);

      if (!rawText.trim()) {
        res.status(422).json({ error: "Could not extract any text from the uploaded file." });
        return;
      }

      // 2. Delete any existing chunks for this filename (re-upload scenario)
      await Chunk.deleteMany({ sourceFile });

      // 3. Chunk the text
      const chunks = chunkText(rawText);

      if (chunks.length === 0) {
        res.status(422).json({ error: "Document produced no text chunks after processing." });
        return;
      }

      // 4. Embed each chunk and persist
      const provider = getActiveProvider();
      const uploadedAt = new Date();

      const chunkDocs = await Promise.all(
        chunks.map(async ({ text, chunkIndex }) => {
          const embedding = await provider.generateEmbedding(text);
          return { text, embedding, sourceFile, chunkIndex, uploadedAt };
        })
      );

      await Chunk.insertMany(chunkDocs);

      const response: UploadResponse = {
        message: "Document uploaded and indexed successfully.",
        sourceFile,
        chunksCreated: chunkDocs.length,
      };
      res.status(201).json(response);
    } catch (err) {
      console.error("[upload] Error:", err);
      const message = err instanceof Error ? err.message : "Unknown error during upload.";
      res.status(500).json({ error: message });
    } finally {
      // Always clean up the temp file
      await fs.unlink(tempPath).catch(() => undefined);
    }
  }
);

// ─── GET /api/documents ───────────────────────────────────────────────────────

router.get("/", async (_req: Request, res: Response): Promise<void> => {
  try {
    const docs = await Chunk.aggregate([
      {
        $group: {
          _id: "$sourceFile",
          chunkCount: { $sum: 1 },
          uploadedAt: { $max: "$uploadedAt" },
        },
      },
      { $sort: { uploadedAt: -1 } },
      {
        $project: {
          _id: 0,
          sourceFile: "$_id",
          chunkCount: 1,
          uploadedAt: 1,
        },
      },
    ]);

    const response: DocumentListResponse = { documents: docs };
    res.json(response);
  } catch (err) {
    console.error("[documents] Error:", err);
    res.status(500).json({ error: "Failed to fetch document list." });
  }
});

// ─── DELETE /api/documents/:sourceFile ───────────────────────────────────────

router.delete("/:sourceFile", async (req: Request, res: Response): Promise<void> => {
  const { sourceFile } = req.params;
  try {
    const result = await Chunk.deleteMany({ sourceFile: decodeURIComponent(sourceFile) });
    res.json({ message: `Deleted ${result.deletedCount} chunks for "${sourceFile}".` });
  } catch (err) {
    console.error("[documents/delete] Error:", err);
    res.status(500).json({ error: "Failed to delete document." });
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function extractText(
  filePath: string,
  mimetype: string,
  originalname: string
): Promise<string> {
  const ext = path.extname(originalname).toLowerCase();

  if (ext === ".pdf" || mimetype === "application/pdf") {
    const buffer = await fs.readFile(filePath);
    const data = await pdfParse(buffer);
    return data.text;
  }

  // Plain text
  return fs.readFile(filePath, "utf-8");
}

export default router;
