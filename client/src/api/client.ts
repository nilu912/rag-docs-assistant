import type {
  AskRequest,
  AskResponse,
  AuthResponse,
  AutomationConfig,
  AutomationListResponse,
  ChatMode,
  ChatSessionDetail,
  ChatSessionSummary,
  CompareDocumentsRequest,
  CompareDocumentsResponse,
  ConfigResponse,
  ConfigUpdateRequest,
  CreateAutomationRequest,
  DocumentChunksResponse,
  DocumentListResponse,
  DocumentQuizResponse,
  IngestUrlRequest,
  MeResponse,
  RunAutomationResponse,
  SourceReference,
  SuggestionsRequest,
  SuggestionsResponse,
  UpdateAutomationRequest,
  UpdateDocumentMetadataRequest,
  UploadJobStatus,
  UploadResponse,
  WorkspaceAnalyticsResponse,
  LLMProviderName,
} from "../types.js";

const BASE = "/api";
const TOKEN_STORAGE_KEY = "rag_auth_token";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  return fetch(input, {
    ...init,
    credentials: "include",
    headers: buildAuthHeaders(
      init.headers as Record<string, string> | undefined
    ),
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      message = body.error ?? message;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export async function getMe(): Promise<MeResponse> {
  const res = await apiFetch(`${BASE}/auth/me`);
  return handleResponse<MeResponse>(res);
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  const res = await apiFetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<AuthResponse>(res);
  setAuthToken(data.token);
  return data;
}

export async function registerUser(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  const res = await apiFetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<AuthResponse>(res);
  setAuthToken(data.token);
  return data;
}

export async function logoutUser(): Promise<void> {
  try {
    await apiFetch(`${BASE}/auth/logout`, { method: "POST" });
  } finally {
    setAuthToken(null);
  }
}

// ─── Documents ────────────────────────────────────────────────────────────────

const CHUNK_UPLOAD_THRESHOLD = 450 * 1024; // 450 KB
const UPLOAD_PART_SIZE = 512 * 1024; // 512 KB (safely under nginx 1 MB default)

function formatUploadError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {
    // Not JSON
  }
  if (status === 413) {
    return "File exceeded proxy body size limit (413 Request Entity Too Large).";
  }
  return `Upload failed (HTTP ${status}).`;
}

export async function uploadDocument(
  file: File,
  onProgress?: (pct: number) => void,
  onStage?: (label: string) => void,
  options?: { folder?: string; tags?: string[] }
): Promise<UploadResponse> {
  if (file.size <= CHUNK_UPLOAD_THRESHOLD) {
    onStage?.("Uploading & indexing…");
    return uploadSingleRequest(file, onProgress, options);
  }
  return uploadInParts(file, onProgress, onStage, options);
}

async function uploadSingleRequest(
  file: File,
  onProgress?: (pct: number) => void,
  options?: { folder?: string; tags?: string[] }
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    if (options?.folder) formData.append("folder", options.folder);
    if (options?.tags && options.tags.length > 0) {
      formData.append("tags", options.tags.join(","));
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/documents/upload`);
    xhr.withCredentials = true;

    const token = getAuthToken();
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }

    if (onProgress) {
      xhr.upload.addEventListener("progress", (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      });
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as UploadResponse);
        } catch {
          reject(new Error("Invalid JSON response from server."));
        }
      } else {
        reject(new Error(formatUploadError(xhr.status, xhr.responseText)));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(formData);
  });
}

async function uploadInParts(
  file: File,
  onProgress?: (pct: number) => void,
  onStage?: (label: string) => void,
  options?: { folder?: string; tags?: string[] }
): Promise<UploadResponse> {
  const totalParts = Math.ceil(file.size / UPLOAD_PART_SIZE);

  onStage?.("Initializing upload…");
  const initRes = await apiFetch(`${BASE}/documents/upload/init`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      fileSize: file.size,
      totalParts,
      folder: options?.folder,
      tags: options?.tags,
    }),
  });
  const { uploadId } = await handleResponse<{ uploadId: string }>(initRes);

  for (let partIndex = 0; partIndex < totalParts; partIndex++) {
    onStage?.(`Uploading part ${partIndex + 1}/${totalParts}…`);
    const start = partIndex * UPLOAD_PART_SIZE;
    const end = Math.min(start + UPLOAD_PART_SIZE, file.size);
    const slice = file.slice(start, end);

    const partRes = await apiFetch(
      `${BASE}/documents/upload/part/${encodeURIComponent(uploadId)}/${partIndex}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: slice,
      }
    );

    if (!partRes.ok) {
      const text = await partRes.text();
      throw new Error(formatUploadError(partRes.status, text));
    }

    onProgress?.(Math.round(((partIndex + 1) / totalParts) * 50));
  }

  onStage?.("Assembling file…");
  const completeRes = await apiFetch(
    `${BASE}/documents/upload/complete/${encodeURIComponent(uploadId)}`,
    { method: "POST" }
  );
  const job = await handleResponse<UploadJobStatus>(completeRes);

  while (true) {
    await new Promise((r) => setTimeout(r, 1200));
    const statusRes = await apiFetch(
      `${BASE}/documents/upload/status/${encodeURIComponent(job.jobId)}`
    );
    const current = await handleResponse<UploadJobStatus>(statusRes);

    if (current.stage === "extracting") {
      onStage?.("Extracting document text…");
      onProgress?.(55);
    } else if (current.stage === "chunking") {
      onStage?.("Splitting into semantic chunks…");
      onProgress?.(60);
    } else if (current.stage === "embedding") {
      const total = Math.max(1, current.totalChunks);
      const pct = 60 + Math.round((current.processedChunks / total) * 35);
      onStage?.(
        `Embedding chunk ${current.processedChunks}/${current.totalChunks}…`
      );
      onProgress?.(pct);
    } else if (current.stage === "saving") {
      onStage?.("Saving vectors to MongoDB…");
      onProgress?.(98);
    }

    if (current.status === "completed") {
      onProgress?.(100);
      return {
        message: "Document uploaded and indexed successfully.",
        sourceFile: current.sourceFile,
        chunksCreated: current.chunksCreated ?? current.totalChunks,
      };
    }

    if (current.status === "failed") {
      throw new Error(current.error ?? "Document processing failed.");
    }
  }
}

export async function listDocuments(): Promise<DocumentListResponse> {
  const res = await apiFetch(`${BASE}/documents`);
  return handleResponse<DocumentListResponse>(res);
}

export async function deleteDocument(sourceFile: string): Promise<void> {
  const res = await apiFetch(
    `${BASE}/documents/${encodeURIComponent(sourceFile)}`,
    { method: "DELETE" }
  );
  await handleResponse<unknown>(res);
}

export async function getDocumentChunks(
  sourceFile: string
): Promise<DocumentChunksResponse> {
  const res = await apiFetch(
    `${BASE}/documents/${encodeURIComponent(sourceFile)}/chunks`
  );
  return handleResponse<DocumentChunksResponse>(res);
}

export async function generateDocumentQuiz(
  sourceFile: string
): Promise<DocumentQuizResponse> {
  const res = await apiFetch(
    `${BASE}/documents/${encodeURIComponent(sourceFile)}/quiz`,
    { method: "POST" }
  );
  return handleResponse<DocumentQuizResponse>(res);
}

export async function ingestDocumentUrl(
  payload: IngestUrlRequest
): Promise<UploadResponse> {
  const res = await apiFetch(`${BASE}/documents/ingest-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<UploadResponse>(res);
}

export async function updateDocumentMetadata(
  sourceFile: string,
  payload: UpdateDocumentMetadataRequest
): Promise<void> {
  const res = await apiFetch(
    `${BASE}/documents/${encodeURIComponent(sourceFile)}/metadata`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  await handleResponse<unknown>(res);
}

export async function compareDocuments(
  payload: CompareDocumentsRequest
): Promise<CompareDocumentsResponse> {
  const res = await apiFetch(`${BASE}/documents/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<CompareDocumentsResponse>(res);
}

export async function getWorkspaceAnalytics(): Promise<WorkspaceAnalyticsResponse> {
  const res = await apiFetch(`${BASE}/documents/analytics`);
  return handleResponse<WorkspaceAnalyticsResponse>(res);
}

// ─── Q&A & Chat History ───────────────────────────────────────────────────────

export async function askQuestion(payload: AskRequest): Promise<AskResponse> {
  const res = await apiFetch(`${BASE}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<AskResponse>(res);
}

export async function askQuestionStream(
  payload: AskRequest,
  handlers: {
    onStatus?: (stage: string) => void;
    onSources?: (sources: SourceReference[]) => void;
    onToken?: (token: string) => void;
    onDone?: (result: AskResponse) => void;
  }
): Promise<AskResponse> {
  const res = await apiFetch(`${BASE}/ask/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    return handleResponse<AskResponse>(res);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    return askQuestion(payload);
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: AskResponse | null = null;
  let accumulatedText = "";
  let streamedSources: SourceReference[] = [];

  const dispatchEvent = (rawBlock: string) => {
    const lines = rawBlock.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === "status" && typeof parsed.stage === "string") {
      handlers.onStatus?.(parsed.stage);
    } else if (eventName === "sources" && Array.isArray(parsed.sources)) {
      streamedSources = parsed.sources as SourceReference[];
      handlers.onSources?.(streamedSources);
    } else if (eventName === "token" && typeof parsed.token === "string") {
      accumulatedText += parsed.token;
      handlers.onToken?.(parsed.token);
    } else if (eventName === "done") {
      finalResult = parsed as unknown as AskResponse;
      handlers.onDone?.(finalResult);
    } else if (eventName === "error") {
      throw new Error(
        typeof parsed.error === "string"
          ? parsed.error
          : "Streaming error occurred."
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) dispatchEvent(block);
    }
  }

  if (buffer.trim()) {
    dispatchEvent(buffer.trim());
  }

  return (
    finalResult ?? {
      answer: accumulatedText.trim(),
      sources: streamedSources,
      mode: payload.mode,
    }
  );
}

export async function getFollowUpSuggestions(
  payload: SuggestionsRequest
): Promise<SuggestionsResponse> {
  const res = await apiFetch(`${BASE}/ask/suggestions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SuggestionsResponse>(res);
}

export async function listChats(
  mode?: ChatMode
): Promise<{ chats: ChatSessionSummary[] }> {
  const query = mode ? `?mode=${encodeURIComponent(mode)}` : "";
  const res = await apiFetch(`${BASE}/chats${query}`);
  return handleResponse<{ chats: ChatSessionSummary[] }>(res);
}

export async function getChat(id: string): Promise<ChatSessionDetail> {
  const res = await apiFetch(`${BASE}/chats/${encodeURIComponent(id)}`);
  return handleResponse<ChatSessionDetail>(res);
}

export async function deleteChat(id: string): Promise<void> {
  const res = await apiFetch(`${BASE}/chats/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await handleResponse<unknown>(res);
}

// ─── Config ───────────────────────────────────────────────────────────────────

export async function getConfig(): Promise<ConfigResponse> {
  const res = await apiFetch(`${BASE}/config`);
  return handleResponse<ConfigResponse>(res);
}

export async function updateConfig(provider: LLMProviderName): Promise<ConfigResponse> {
  const payload: ConfigUpdateRequest = { provider };
  const res = await apiFetch(`${BASE}/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<ConfigResponse>(res);
}

// ─── Health ───────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await apiFetch(`${BASE}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

// ─── Automations ──────────────────────────────────────────────────────────────

export async function listAutomations(): Promise<AutomationListResponse> {
  const res = await apiFetch(`${BASE}/automations`);
  return handleResponse<AutomationListResponse>(res);
}

export async function createAutomation(
  payload: CreateAutomationRequest
): Promise<AutomationConfig> {
  const res = await apiFetch(`${BASE}/automations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<AutomationConfig>(res);
}

export async function updateAutomation(
  id: string,
  payload: UpdateAutomationRequest
): Promise<AutomationConfig> {
  const res = await apiFetch(`${BASE}/automations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<AutomationConfig>(res);
}

export async function runAutomation(
  id: string,
  targetFile?: string | null
): Promise<RunAutomationResponse> {
  const res = await apiFetch(
    `${BASE}/automations/${encodeURIComponent(id)}/run`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(targetFile !== undefined ? { targetFile } : {}),
    }
  );
  return handleResponse<RunAutomationResponse>(res);
}

export async function deleteAutomation(id: string): Promise<void> {
  const res = await apiFetch(`${BASE}/automations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await handleResponse<unknown>(res);
}

export async function clearAutomationRuns(): Promise<void> {
  const res = await apiFetch(`${BASE}/automations/runs/clear`, {
    method: "DELETE",
  });
  await handleResponse<unknown>(res);
}
