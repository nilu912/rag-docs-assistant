/**
 * Shared API types — kept in sync with /shared/types.ts.
 * Duplicated here so the client's module resolution stays within /client/src.
 */

// ─── Auth / User ─────────────────────────────────────────────────────────────

export interface UserProfile {
  _id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  user: UserProfile;
  token: string;
}

export interface MeResponse {
  user: UserProfile | null;
}

// ─── Document / Chunk ────────────────────────────────────────────────────────

export interface ChunkDocument {
  _id: string;
  text: string;
  embedding: number[];
  sourceFile: string;
  chunkIndex: number;
  folder?: string;
  tags?: string[];
  sourceUrl?: string | null;
  ownerId?: string | null;
  uploadedAt: string;
}

// ─── Chat / Q&A ──────────────────────────────────────────────────────────────

export type ChatMode = "rag" | "general";

export interface ChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface UploadResponse {
  message: string;
  sourceFile: string;
  chunksCreated: number;
}

export interface UploadJobStatus {
  jobId: string;
  sourceFile: string;
  status: "processing" | "completed" | "failed";
  stage: "extracting" | "chunking" | "embedding" | "saving" | "done" | "failed";
  processedChunks: number;
  totalChunks: number;
  chunksCreated?: number;
  error?: string;
}

export interface AskRequest {
  question: string;
  mode?: ChatMode;
  sourceFile?: string;
  folder?: string;
  history?: ChatHistoryItem[];
  chatId?: string;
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
  mode?: ChatMode;
  chatId?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  provider?: LLMProviderName;
  sources?: SourceReference[];
  suggestions?: string[];
  error?: boolean;
}

export interface SuggestionsRequest {
  question: string;
  answer: string;
  mode?: ChatMode;
  history?: ChatHistoryItem[];
  chatId?: string;
}

export interface SuggestionsResponse {
  suggestions: string[];
}

// ─── Analytics & Visualization ───────────────────────────────────────────────

export interface DocumentAnalyticsRow {
  sourceFile: string;
  fileType: string;
  folder: string;
  tags: string[];
  chunkCount: number;
  wordCount: number;
  uploadedAt: string;
}

export interface ActivityPoint {
  date: string;
  chats: number;
  automations: number;
}

export interface WorkspaceAnalyticsResponse {
  totals: {
    documents: number;
    chunks: number;
    words: number;
    folders: number;
    chats: number;
    messages: number;
    automationRuns: number;
  };
  byFolder: Array<{ label: string; documents: number; chunks: number }>;
  byFileType: Array<{ label: string; count: number }>;
  documents: DocumentAnalyticsRow[];
  activity: ActivityPoint[];
}

export interface ChatSessionSummary {
  _id: string;
  title: string;
  mode: ChatMode;
  messageCount: number;
  lastMessagePreview?: string;
  updatedAt: string;
  createdAt: string;
}

export interface ChatSessionDetail {
  _id: string;
  title: string;
  mode: ChatMode;
  messages: ChatMessageRecord[];
  updatedAt: string;
  createdAt: string;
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
  folders?: string[];
}

export interface DocumentSummary {
  sourceFile: string;
  chunkCount: number;
  uploadedAt: string;
  folder?: string;
  tags?: string[];
  sourceUrl?: string | null;
}

export interface IngestUrlRequest {
  url: string;
  folder?: string;
  tags?: string[];
}

export interface UpdateDocumentMetadataRequest {
  folder?: string;
  tags?: string[];
}

export interface DocumentChunkPreview {
  chunkIndex: number;
  text: string;
  wordCount: number;
  embeddingDimensions: number;
  uploadedAt: string;
}

export interface DocumentChunksResponse {
  sourceFile: string;
  totalChunks: number;
  chunks: DocumentChunkPreview[];
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface DocumentQuizResponse {
  sourceFile: string;
  questions: QuizQuestion[];
}

export interface CompareDocumentsRequest {
  fileA: string;
  fileB: string;
  focusPrompt?: string;
}

export interface CompareDocumentsResponse {
  fileA: string;
  fileB: string;
  comparison: string;
  chunksUsedA: number;
  chunksUsedB: number;
}

// ─── Automations ─────────────────────────────────────────────────────────────

export type AutomationTrigger = "manual" | "on_upload" | "schedule";
export type AutomationScope = "rag" | "general";
export type AutomationRunStatus = "running" | "completed" | "failed";

export interface AutomationConfig {
  _id: string;
  name: string;
  description: string;
  prompt: string;
  scope: AutomationScope;
  trigger: AutomationTrigger;
  intervalMinutes?: number | null;
  enabled: boolean;
  targetFile?: string | null;
  targetFolder?: string | null;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunRecord {
  _id: string;
  automationId: string;
  automationName: string;
  status: AutomationRunStatus;
  triggeredBy: "manual" | "upload" | "schedule";
  targetFile?: string | null;
  output?: string;
  error?: string;
  sources: SourceReference[];
  durationMs?: number;
  createdAt: string;
}

export interface CreateAutomationRequest {
  name: string;
  description?: string;
  prompt: string;
  scope: AutomationScope;
  trigger: AutomationTrigger;
  intervalMinutes?: number | null;
  enabled?: boolean;
  targetFile?: string | null;
  targetFolder?: string | null;
}

export interface UpdateAutomationRequest {
  name?: string;
  description?: string;
  prompt?: string;
  scope?: AutomationScope;
  trigger?: AutomationTrigger;
  intervalMinutes?: number | null;
  enabled?: boolean;
  targetFile?: string | null;
  targetFolder?: string | null;
}

export interface AutomationListResponse {
  automations: AutomationConfig[];
  runs: AutomationRunRecord[];
}

export interface RunAutomationResponse {
  run: AutomationRunRecord;
}

// ─── Provider ────────────────────────────────────────────────────────────────

export type LLMProviderName = "ollama" | "openai";

// ─── Error ───────────────────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  details?: string;
}
