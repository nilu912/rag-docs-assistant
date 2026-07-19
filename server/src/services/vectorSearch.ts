import mongoose from "mongoose";
import type { SourceReference } from "../types";

/**
 * Name of the Atlas Vector Search index.
 * Must match exactly what you create in the MongoDB Atlas UI or via the API.
 *
 * Index definition (create in Atlas UI → Search → Create Index → JSON editor):
 * {
 *   "fields": [
 *     {
 *       "type": "vector",
 *       "path": "embedding",
 *       "numDimensions": <embedding_dimensions>,   // 768 for nomic-embed-text, 1536 for text-embedding-3-small
 *       "similarity": "cosine"
 *     }
 *   ]
 * }
 */
const VECTOR_INDEX_NAME = "embedding_index";
const DEFAULT_TOP_K = 5;

export interface VectorSearchResult {
  _id: mongoose.Types.ObjectId;
  text: string;
  sourceFile: string;
  chunkIndex: number;
  score: number;
}

/**
 * Runs a MongoDB Atlas $vectorSearch aggregation to find the `topK` chunks
 * most semantically similar to `queryEmbedding`.
 */
export async function searchSimilarChunks(
  queryEmbedding: number[],
  topK = DEFAULT_TOP_K
): Promise<VectorSearchResult[]> {
  // Access the underlying native collection for the $vectorSearch stage
  const collection = mongoose.connection.collection("chunks");

  const pipeline = [
    {
      $vectorSearch: {
        index: VECTOR_INDEX_NAME,
        path: "embedding",
        queryVector: queryEmbedding,
        numCandidates: topK * 10, // examine more candidates for better recall
        limit: topK,
      },
    },
    {
      $project: {
        _id: 1,
        text: 1,
        sourceFile: 1,
        chunkIndex: 1,
        score: { $meta: "vectorSearchScore" },
      },
    },
  ];

  let results: unknown[];
  try {
    results = await collection.aggregate(pipeline).toArray();
  } catch (err) {
    console.error("[vectorSearch] Aggregation error:", err);
    throw err;
  }

  console.log(`[vectorSearch] Query returned ${results.length} results`);
  if (results.length === 0) {
    // Log a sample doc so we can verify chunks exist and check embedding dimensions
    const sample = await collection.findOne({}, { projection: { text: 1, sourceFile: 1, embeddingLength: { $size: "$embedding" } } });
    console.log("[vectorSearch] Sample chunk in collection:", JSON.stringify(sample));
    console.log("[vectorSearch] Query embedding dimensions:", queryEmbedding.length);
  }

  return results as VectorSearchResult[];
}

/**
 * Converts raw vector search results to the SourceReference shape used in
 * API responses.
 */
export function toSourceReferences(results: VectorSearchResult[]): SourceReference[] {
  return results.map((r) => ({
    sourceFile: r.sourceFile,
    chunkIndex: r.chunkIndex,
    similarityScore: r.score,
    text: r.text,
  }));
}
