import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { getActiveProvider } from "../providers/providerFactory";
import { searchSimilarChunks, toSourceReferences } from "../services/vectorSearch";
import type { AskRequest, AskResponse } from "../types";

const router = Router();

// ─── POST /api/ask ────────────────────────────────────────────────────────────

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const { question } = req.body as Partial<AskRequest>;

  if (!question || typeof question !== "string" || !question.trim()) {
    res.status(400).json({ error: "A non-empty question string is required." });
    return;
  }

  const trimmedQuestion = question.trim();

  try {
    const provider = getActiveProvider();

    // Diagnostic: count chunks so we know if upload actually landed
    const chunkCount = await mongoose.connection.collection("chunks").countDocuments();
    console.log(`[ask] Total chunks in DB: ${chunkCount}`);

    // 1. Embed the question
    const queryEmbedding = await provider.generateEmbedding(trimmedQuestion);
    console.log(`[ask] Question embedding dimensions: ${queryEmbedding.length}`);

    // 2. Retrieve the top-k most relevant chunks
    const rawResults = await searchSimilarChunks(queryEmbedding, 5);

    if (rawResults.length === 0) {
      const response: AskResponse = {
        answer:
          "No documents have been uploaded yet, or no relevant content was found. Please upload a document first.",
        sources: [],
      };
      res.json(response);
      return;
    }

    // 3. Build context from retrieved chunks
    const contextTexts = rawResults.map((r) => r.text);

    // 4. Generate answer grounded in context
    const answer = await provider.generateCompletion(trimmedQuestion, contextTexts);

    const response: AskResponse = {
      answer,
      sources: toSourceReferences(rawResults),
    };

    res.json(response);
  } catch (err) {
    console.error("[ask] Error:", err);
    const message = err instanceof Error ? err.message : "Unknown error during Q&A.";
    res.status(500).json({ error: message });
  }
});

export default router;
