/**
 * Shared API types — kept in sync with /shared/types.ts.
 * Duplicated here so the client's module resolution stays within /client/src.
 */

// ─── Document / Chunk ────────────────────────────────────────────────────────

export interface ChunkDocument {
  _id: string;
  text: string;
  embedding: number[];
  sourceFile: string;
  chunkIndex: number;
  uploadedAt: string;
}

// ─── API request / response shapes ───────────────────────────────────────────

export interface UploadResponse {
  message: string;
  sourceFile: string;
  chunksCreated: number;
}

export interface AskRequest {
  question: string;
}

export interface SourceReference {
  sourceFile: string;
  chunkIndex: number;
  similarityScore: number;
  text: string;
}

export interface AskResponse {
  answer: string;
  sources: SourceReference[];
}

export interface ConfigResponse {
  provider: LLMProviderName;
  availableProviders: LLMProviderName[];
}

export interface ConfigUpdateRequest {
  provider: LLMProviderName;
}

export interface DocumentListResponse {
  documents: DocumentSummary[];
}

export interface DocumentSummary {
  sourceFile: string;
  chunkCount: number;
  uploadedAt: string;
}

// ─── Provider ────────────────────────────────────────────────────────────────

export type LLMProviderName = "ollama" | "openai";

// ─── Error ───────────────────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  details?: string;
}
