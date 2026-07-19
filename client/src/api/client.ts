import type {
  AskRequest,
  AskResponse,
  ConfigResponse,
  ConfigUpdateRequest,
  DocumentListResponse,
  UploadResponse,
  LLMProviderName,
} from "../types.js";

const BASE = "/api";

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

// ─── Documents ────────────────────────────────────────────────────────────────

export async function uploadDocument(
  file: File,
  onProgress?: (pct: number) => void
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/documents/upload`);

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
        try {
          const body = JSON.parse(xhr.responseText);
          reject(new Error(body.error ?? `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      }
    };

    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(formData);
  });
}

export async function listDocuments(): Promise<DocumentListResponse> {
  const res = await fetch(`${BASE}/documents`);
  return handleResponse<DocumentListResponse>(res);
}

export async function deleteDocument(sourceFile: string): Promise<void> {
  const res = await fetch(`${BASE}/documents/${encodeURIComponent(sourceFile)}`, {
    method: "DELETE",
  });
  await handleResponse<unknown>(res);
}

// ─── Q&A ──────────────────────────────────────────────────────────────────────

export async function askQuestion(payload: AskRequest): Promise<AskResponse> {
  const res = await fetch(`${BASE}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<AskResponse>(res);
}

// ─── Config ───────────────────────────────────────────────────────────────────

export async function getConfig(): Promise<ConfigResponse> {
  const res = await fetch(`${BASE}/config`);
  return handleResponse<ConfigResponse>(res);
}

export async function updateConfig(provider: LLMProviderName): Promise<ConfigResponse> {
  const payload: ConfigUpdateRequest = { provider };
  const res = await fetch(`${BASE}/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<ConfigResponse>(res);
}
