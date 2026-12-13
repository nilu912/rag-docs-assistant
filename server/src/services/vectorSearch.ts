import mongoose from "mongoose";
import { buildFolderFilter, buildOwnerFilter } from "../middleware/auth";
import type { SourceReference } from "../types";

/**
 * Name of the Atlas Vector Search index.
 */
const VECTOR_INDEX_NAME = "embedding_index";
const DEFAULT_TOP_K = 5;

export interface VectorSearchResult {
  _id: mongoose.Types.ObjectId;
  text: string;
  sourceFile: string;
  chunkIndex: number;
  ownerId?: mongoose.Types.ObjectId | null;
  score: number;
}

interface SearchIndexField {
  type?: string;
  path?: string;
  numDimensions?: number;
  similarity?: string;
}

interface SearchIndexDefinition {
  fields?: SearchIndexField[];
}

interface SearchIndexMetadata {
  name?: string;
  status?: string;
  queryable?: boolean;
  latestDefinition?: SearchIndexDefinition;
}

/**
 * Ensures the Atlas Vector Search index exists on the `chunks` collection with
 * `embedding` vector dimensions plus `ownerId` and `sourceFile` filter fields.
 */
export async function ensureVectorSearchIndex(numDimensions: number): Promise<void> {
  if (!Number.isInteger(numDimensions) || numDimensions <= 0) return;

  const collection = mongoose.connection.collection("chunks");
  const definition = {
    fields: [
      {
        type: "vector",
        path: "embedding",
        numDimensions,
        similarity: "cosine",
      },
      {
        type: "filter",
        path: "ownerId",
      },
      {
        type: "filter",
        path: "sourceFile",
      },
      {
        type: "filter",
        path: "folder",
      },
    ],
  };

  try {
    const indexes = (await collection
      .listSearchIndexes(VECTOR_INDEX_NAME)
      .toArray()) as SearchIndexMetadata[];

    if (indexes.length === 0) {
      await collection.createSearchIndex({
        name: VECTOR_INDEX_NAME,
        type: "vectorSearch",
        definition,
      });
      console.log(
        `[vectorSearch] Created Atlas search index "${VECTOR_INDEX_NAME}" (${numDimensions} dimensions)`
      );
      return;
    }

    const fields = indexes[0]?.latestDefinition?.fields ?? [];
    const existingDims = fields.find((f) => f.path === "embedding")?.numDimensions;
    const hasOwnerFilter = fields.some(
      (f) => f.type === "filter" && f.path === "ownerId"
    );
    const hasSourceFilter = fields.some(
      (f) => f.type === "filter" && f.path === "sourceFile"
    );
    const hasFolderFilter = fields.some(
      (f) => f.type === "filter" && f.path === "folder"
    );

    if (
      (existingDims && existingDims !== numDimensions) ||
      !hasOwnerFilter ||
      !hasSourceFilter ||
      !hasFolderFilter
    ) {
      await collection.updateSearchIndex(VECTOR_INDEX_NAME, definition);
      console.log(
        `[vectorSearch] Updated Atlas search index "${VECTOR_INDEX_NAME}" (${numDimensions} dimensions, ownerId/sourceFile filters)`
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[vectorSearch] Could not verify/create search index: ${message}`);
  }
}

/**
 * Checks whether the Atlas Vector Search index currently supports filtering by
 * `ownerId` and is queryable, so we never run an unfiltered $vectorSearch that
 * could leak private chunks across users.
 */
async function canUseOwnerFilteredAtlasSearch(
  collection: mongoose.mongo.Collection
): Promise<boolean> {
  try {
    const indexes = (await collection
      .listSearchIndexes(VECTOR_INDEX_NAME)
      .toArray()) as SearchIndexMetadata[];
    if (indexes.length === 0) return false;
    const idx = indexes[0];
    if (!idx.queryable) return false;
    const fields = idx.latestDefinition?.fields ?? [];
    return fields.some((f) => f.type === "filter" && f.path === "ownerId");
  } catch {
    return false;
  }
}

/**
 * Runs a MongoDB Atlas $vectorSearch aggregation (when owner-filtered index is
 * ready) or falls back to an exact in-process cosine similarity scan strictly
 * scoped to `ownerId` (`null` = public/local space) and optional `sourceFile`.
 */
export async function searchSimilarChunks(
  queryEmbedding: number[],
  topK = DEFAULT_TOP_K,
  sourceFile?: string,
  ownerId: mongoose.Types.ObjectId | null = null,
  folder?: string
): Promise<VectorSearchResult[]> {
  const collection = mongoose.connection.collection("chunks");

  // Use exact owner-scoped scan when filtering by file/folder, when querying
  // public/legacy chunks (which may omit ownerId), or until Atlas filter index is ready.
  const canAtlasFilter =
    ownerId !== null &&
    !sourceFile &&
    !folder &&
    (await canUseOwnerFilteredAtlasSearch(collection));

  if (canAtlasFilter && ownerId) {
    const pipeline = [
      {
        $vectorSearch: {
          index: VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector: queryEmbedding,
          filter: { ownerId },
          numCandidates: topK * 10,
          limit: topK,
        },
      },
      {
        $project: {
          _id: 1,
          text: 1,
          sourceFile: 1,
          chunkIndex: 1,
          ownerId: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ];

    try {
      const results = (await collection
        .aggregate(pipeline)
        .toArray()) as VectorSearchResult[];
      // Defense in depth: ensure every returned chunk matches the ownerId
      const verified = results.filter(
        (r) => r.ownerId && String(r.ownerId) === String(ownerId)
      );
      if (verified.length > 0) {
        return verified;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[vectorSearch] $vectorSearch failed, trying fallback: ${message}`);
    }
  }

  const ownerScopedFilter: Record<string, unknown> = {
    ...buildOwnerFilter(ownerId),
    ...(sourceFile ? { sourceFile } : {}),
    ...(folder ? buildFolderFilter(folder) : {}),
  };

  const totalChunks = await collection.countDocuments(ownerScopedFilter);
  if (totalChunks === 0) {
    return [];
  }

  return fallbackCosineSearch(collection, queryEmbedding, topK, ownerScopedFilter);
}

/**
 * Computes cosine similarity in-process over stored chunks matching `filter`
 * and `queryEmbedding.length`.
 */
async function fallbackCosineSearch(
  collection: mongoose.mongo.Collection,
  queryEmbedding: number[],
  topK: number,
  filter: Record<string, unknown>
): Promise<VectorSearchResult[]> {
  const targetDims = queryEmbedding.length;
  const queryNorm = vectorNorm(queryEmbedding);
  if (queryNorm === 0) return [];

  const cursor = collection.find(filter, {
    projection: { _id: 1, text: 1, sourceFile: 1, chunkIndex: 1, embedding: 1 },
  });

  const topResults: VectorSearchResult[] = [];

  for await (const doc of cursor) {
    const embedding = doc.embedding as unknown;
    if (!Array.isArray(embedding) || embedding.length !== targetDims) {
      continue;
    }

    const score = cosineSimilarity(queryEmbedding, queryNorm, embedding as number[]);
    if (!Number.isFinite(score)) continue;

    insertTopK(
      topResults,
      {
        _id: doc._id as mongoose.Types.ObjectId,
        text: String(doc.text),
        sourceFile: String(doc.sourceFile),
        chunkIndex: Number(doc.chunkIndex),
        score,
      },
      topK
    );
  }

  return topResults;
}

function vectorNorm(vec: number[]): number {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) {
    sum += vec[i] * vec[i];
  }
  return Math.sqrt(sum);
}

function cosineSimilarity(a: number[], normA: number, b: number[]): number {
  let dot = 0;
  let normBSq = 0;
  for (let i = 0; i < a.length; i++) {
    const bv = b[i];
    dot += a[i] * bv;
    normBSq += bv * bv;
  }
  const denom = normA * Math.sqrt(normBSq);
  return denom === 0 ? 0 : dot / denom;
}

function insertTopK(
  list: VectorSearchResult[],
  candidate: VectorSearchResult,
  k: number
): void {
  if (list.length < k) {
    list.push(candidate);
    list.sort((a, b) => b.score - a.score);
    return;
  }
  if (candidate.score > list[list.length - 1].score) {
    list[list.length - 1] = candidate;
    list.sort((a, b) => b.score - a.score);
  }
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
