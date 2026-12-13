import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  deleteDocument,
  ingestDocumentUrl,
  updateDocumentMetadata,
  uploadDocument,
} from "../api/client.js";
import type { DocumentSummary } from "../types.js";

interface Props {
  documents: DocumentSummary[];
  folders: string[];
  onUploadComplete: () => void;
  onInspectDocument?: (sourceFile: string) => void;
  onQuizDocument?: (sourceFile: string) => void;
  onCompareDocuments?: () => void;
}

const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;
const SUPPORTED_EXTS = [
  ".pdf",
  ".txt",
  ".md",
  ".docx",
  ".csv",
  ".xlsx",
  ".xls",
  ".json",
];

function formatRelativeDate(isoDate: string): string {
  const date = new Date(isoDate);
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

function getFileBadge(doc: DocumentSummary): { label: string; style: string } {
  if (doc.sourceUrl) {
    return {
      label: "WEB",
      style: "bg-cyan-500/15 text-cyan-300 border-cyan-500/25",
    };
  }
  const idx = doc.sourceFile.lastIndexOf(".");
  const ext = idx >= 0 ? doc.sourceFile.slice(idx + 1).toUpperCase() : "DOC";

  if (ext === "PDF") {
    return {
      label: "PDF",
      style: "bg-rose-500/15 text-rose-300 border-rose-500/25",
    };
  }
  if (ext === "DOCX") {
    return {
      label: "DOCX",
      style: "bg-indigo-500/15 text-indigo-300 border-indigo-500/25",
    };
  }
  if (ext === "XLSX" || ext === "XLS" || ext === "CSV") {
    return {
      label: ext,
      style: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
    };
  }
  if (ext === "JSON") {
    return {
      label: "JSON",
      style: "bg-amber-500/15 text-amber-300 border-amber-500/25",
    };
  }
  return {
    label: ext,
    style: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  };
}

export const FileUpload: React.FC<Props> = ({
  documents,
  folders,
  onUploadComplete,
  onInspectDocument,
  onQuizDocument,
  onCompareDocuments,
}) => {
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    fileName: string;
    index: number;
    total: number;
  } | null>(null);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState("Uploading & indexing…");
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Folder & tags for new uploads / URL ingests
  const [targetFolder, setTargetFolder] = useState("General");
  const [customFolderMode, setCustomFolderMode] = useState(false);
  const [tagsInput, setTagsInput] = useState("");

  // URL import state
  const [urlInput, setUrlInput] = useState("");
  const [ingestingUrl, setIngestingUrl] = useState(false);

  // Filter & organize state
  const [activeFolderFilter, setActiveFolderFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);
  const [editingDoc, setEditingDoc] = useState<string | null>(null);
  const [editFolderVal, setEditFolderVal] = useState("General");
  const [editTagsVal, setEditTagsVal] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const totalChunks = useMemo(
    () => documents.reduce((acc, doc) => acc + doc.chunkCount, 0),
    [documents]
  );

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of documents) {
      const f = doc.folder || "General";
      map.set(f, (map.get(f) ?? 0) + 1);
    }
    return map;
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      const docFolder = d.folder || "General";
      if (activeFolderFilter !== "ALL" && docFolder !== activeFolderFilter) {
        return false;
      }
      if (!q) return true;
      const inName = d.sourceFile.toLowerCase().includes(q);
      const inFolder = docFolder.toLowerCase().includes(q);
      const inTags = (d.tags ?? []).some((t) => t.toLowerCase().includes(q));
      return inName || inFolder || inTags;
    });
  }, [documents, activeFolderFilter, searchQuery]);

  const parsedUploadTags = useMemo(
    () =>
      tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsInput]
  );

  const handleFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setError(null);
      setSuccessMsg(null);

      for (const file of files) {
        const lower = file.name.toLowerCase();
        const supported = SUPPORTED_EXTS.some((ext) => lower.endsWith(ext));
        if (!supported) {
          setError(
            `Unsupported file "${file.name}". Allowed: PDF, DOCX, XLSX, XLS, CSV, JSON, MD, TXT.`
          );
          return;
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
          setError(`"${file.name}" exceeds the 100 MB limit.`);
          return;
        }
      }

      setUploading(true);
      let totalCreatedChunks = 0;

      try {
        const folderToUse = targetFolder.trim() || "General";
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          setProgress(0);
          setStageLabel("Uploading…");
          setUploadStatus({ fileName: file.name, index: i + 1, total: files.length });
          const res = await uploadDocument(file, setProgress, setStageLabel, {
            folder: folderToUse,
            tags: parsedUploadTags,
          });
          totalCreatedChunks += res.chunksCreated;
          onUploadComplete();
        }
        setSuccessMsg(
          files.length === 1
            ? `Indexed "${files[0].name}" in "${targetFolder.trim() || "General"}" (${totalCreatedChunks} chunks).`
            : `Indexed ${files.length} files (${totalCreatedChunks} chunks total).`
        );
        setTagsInput("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setUploading(false);
        setUploadStatus(null);
        setProgress(0);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [onUploadComplete, targetFolder, parsedUploadTags]
  );

  const handleIngestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw || ingestingUrl || uploading) return;

    setError(null);
    setSuccessMsg(null);
    setIngestingUrl(true);

    try {
      const res = await ingestDocumentUrl({
        url: raw,
        folder: targetFolder.trim() || "General",
        tags: parsedUploadTags,
      });
      setUrlInput("");
      setTagsInput("");
      setSuccessMsg(
        `Imported "${res.sourceFile}" (${res.chunksCreated} chunks).`
      );
      onUploadComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "URL import failed.");
    } finally {
      setIngestingUrl(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!uploading && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleDelete = async (sourceFile: string) => {
    setDeletingFile(sourceFile);
    setError(null);
    try {
      await deleteDocument(sourceFile);
      setConfirmDeleteFile(null);
      onUploadComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeletingFile(null);
    }
  };

  const startEditingDoc = (doc: DocumentSummary) => {
    setEditingDoc(doc.sourceFile);
    setEditFolderVal(doc.folder || "General");
    setEditTagsVal((doc.tags ?? []).join(", "));
  };

  const saveMetadata = async (sourceFile: string) => {
    setSavingMeta(true);
    setError(null);
    try {
      await updateDocumentMetadata(sourceFile, {
        folder: editFolderVal.trim() || "General",
        tags: editTagsVal
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setEditingDoc(null);
      onUploadComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update folder/tags.");
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Knowledge Base Summary */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-slate-900/70 border border-slate-800/90 px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
            Documents
          </p>
          <p className="text-lg font-semibold text-slate-100 mt-0.5 tabular-nums">
            {documents.length}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/70 border border-slate-800/90 px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
            Indexed Chunks
          </p>
          <p className="text-lg font-semibold text-indigo-300 mt-0.5 tabular-nums">
            {totalChunks}
          </p>
        </div>
      </div>

      {/* Folder + Tags Assignment for New Uploads / URLs */}
      <div className="rounded-xl bg-slate-900/60 border border-slate-800/90 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-slate-400">
            Save to folder
          </label>
          <button
            type="button"
            onClick={() => {
              setCustomFolderMode((m) => !m);
              if (customFolderMode) setTargetFolder("General");
            }}
            className="text-[10px] text-indigo-400 hover:text-indigo-300"
          >
            {customFolderMode ? "Pick existing" : "+ New folder"}
          </button>
        </div>

        {customFolderMode ? (
          <input
            type="text"
            value={targetFolder}
            onChange={(e) => setTargetFolder(e.target.value)}
            placeholder="e.g. Research, Work, Finance"
            aria-label="New folder name"
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        ) : (
          <select
            value={targetFolder}
            onChange={(e) => setTargetFolder(e.target.value)}
            aria-label="Target folder"
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {Array.from(new Set(["General", ...folders])).map((f) => (
              <option key={f} value={f}>
                📁 {f}
              </option>
            ))}
          </select>
        )}

        <input
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="Optional tags (comma-separated, e.g. q4, contract)"
          aria-label="Optional document tags"
          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      {/* Drop zone */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload documents"
        onDrop={handleDrop}
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !uploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`group relative overflow-hidden border border-dashed rounded-2xl p-4 text-center cursor-pointer transition-all duration-200 ${
          uploading
            ? "border-slate-700 bg-slate-900/60 cursor-not-allowed"
            : isDragging
            ? "border-indigo-400 bg-indigo-500/10 ring-2 ring-indigo-500/30 scale-[1.01]"
            : "border-slate-700/90 bg-slate-900/40 hover:border-indigo-500/70 hover:bg-slate-900/80"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt,.md,.docx,.csv,.xlsx,.xls,.json"
          multiple
          className="hidden"
          onChange={handleInputChange}
          disabled={uploading}
          aria-hidden="true"
        />

        <div
          className={`mx-auto mb-2 h-9 w-9 rounded-xl flex items-center justify-center transition-colors ${
            isDragging
              ? "bg-indigo-500/20 text-indigo-300"
              : "bg-slate-800/90 text-slate-400 group-hover:bg-indigo-500/15 group-hover:text-indigo-300"
          }`}
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.75}
              d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
            />
          </svg>
        </div>

        <p className="text-xs sm:text-sm font-medium text-slate-200">
          {uploading
            ? "Processing & embedding…"
            : isDragging
            ? "Drop files to index"
            : "Drop files or click to upload"}
        </p>
        <p className="text-[10px] text-slate-400 mt-1.5 leading-relaxed">
          PDF · DOCX · XLSX · CSV · JSON · MD · TXT (up to 100 MB)
        </p>
      </div>

      {/* Web Page / YouTube URL Ingestion */}
      <form onSubmit={handleIngestUrl} className="flex gap-1.5">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          disabled={ingestingUrl || uploading}
          placeholder="Import web page or YouTube URL…"
          aria-label="Import web page or YouTube URL"
          className="min-w-0 flex-1 rounded-xl bg-slate-900/80 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        />
        <button
          type="submit"
          disabled={ingestingUrl || uploading || !urlInput.trim()}
          className="flex-shrink-0 px-3 py-1.5 rounded-xl bg-cyan-600/80 hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-medium transition-colors"
        >
          {ingestingUrl ? "…" : "Fetch"}
        </button>
      </form>

      {/* Upload progress */}
      {uploading && uploadStatus && (
        <div
          aria-live="polite"
          aria-label={`Upload progress: ${progress}%`}
          className="rounded-xl bg-slate-900/90 border border-indigo-500/30 p-3 space-y-2 animate-fade-up"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-200 font-medium truncate">
              {uploadStatus.total > 1
                ? `[${uploadStatus.index}/${uploadStatus.total}] `
                : ""}
              {uploadStatus.fileName}
            </span>
            <span className="text-indigo-300 font-mono tabular-nums flex-shrink-0">
              {progress}%
            </span>
          </div>
          <p className="text-[11px] text-slate-400 truncate">{stageLabel}</p>
          <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-gradient-to-r from-indigo-500 to-cyan-400 h-1.5 rounded-full transition-all duration-200"
              style={{ width: `${Math.max(progress, 8)}%` }}
            />
          </div>
        </div>
      )}

      {/* Success alert */}
      {successMsg && (
        <div
          role="status"
          className="flex items-start justify-between gap-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs rounded-xl px-3 py-2.5 animate-fade-up"
        >
          <span className="leading-relaxed">{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            aria-label="Dismiss message"
            className="text-emerald-400/70 hover:text-emerald-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Error alert */}
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs rounded-xl px-3 py-2.5 animate-fade-up"
        >
          <span className="leading-relaxed">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-red-400/70 hover:text-red-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Document list + Folder filter pills */}
      {documents.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Knowledge Base
            </h3>
            <div className="flex items-center gap-2">
              {documents.length >= 2 && onCompareDocuments && (
                <button
                  type="button"
                  onClick={onCompareDocuments}
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 transition-colors"
                >
                  Compare
                </button>
              )}
              <span className="text-[11px] text-slate-500">
                {filteredDocuments.length} of {documents.length}
              </span>
            </div>
          </div>

          {/* Folder Filter Pills */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFolderFilter("ALL")}
              className={`text-[11px] px-2 py-0.5 rounded-full border transition-colors ${
                activeFolderFilter === "ALL"
                  ? "bg-indigo-500/20 text-indigo-200 border-indigo-500/40"
                  : "bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200"
              }`}
            >
              All ({documents.length})
            </button>
            {Array.from(folderCounts.entries()).map(([folderName, count]) => (
              <button
                key={folderName}
                type="button"
                onClick={() => setActiveFolderFilter(folderName)}
                className={`text-[11px] px-2 py-0.5 rounded-full border transition-colors ${
                  activeFolderFilter === folderName
                    ? "bg-indigo-500/20 text-indigo-200 border-indigo-500/40"
                    : "bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200"
                }`}
              >
                📁 {folderName} ({count})
              </button>
            ))}
          </div>

          {documents.length > 3 && (
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, folder, or tag…"
              aria-label="Filter uploaded documents"
              className="w-full bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/70"
            />
          )}

          {filteredDocuments.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">
              No matching documents.
            </p>
          ) : (
            <ul className="space-y-1.5" aria-label="Uploaded documents">
              {filteredDocuments.map((doc) => {
                const badge = getFileBadge(doc);
                const isConfirming = confirmDeleteFile === doc.sourceFile;
                const isDeleting = deletingFile === doc.sourceFile;
                const isEditing = editingDoc === doc.sourceFile;

                return (
                  <li
                    key={doc.sourceFile}
                    className="group rounded-xl bg-slate-900/65 hover:bg-slate-900 border border-slate-800/80 hover:border-slate-700/90 px-3 py-2.5 transition-all"
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${badge.style}`}
                      >
                        {badge.label}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p
                          className="text-xs font-medium text-slate-200 truncate"
                          title={doc.sourceFile}
                        >
                          {doc.sourceFile}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {doc.chunkCount} chunk{doc.chunkCount !== 1 ? "s" : ""} ·{" "}
                          {formatRelativeDate(doc.uploadedAt)}
                        </p>

                        {/* Folder + Tags row */}
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/70">
                            📁 {doc.folder || "General"}
                          </span>
                          {(doc.tags ?? []).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20"
                            >
                              #{tag}
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingDoc(null) : startEditingDoc(doc)
                            }
                            className="text-[10px] text-slate-500 hover:text-indigo-300 px-1"
                            title="Edit folder & tags"
                          >
                            {isEditing ? "Cancel" : "Edit"}
                          </button>
                        </div>
                      </div>

                      {!isConfirming ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFile(doc.sourceFile)}
                          disabled={isDeleting}
                          aria-label={`Delete ${doc.sourceFile}`}
                          className="opacity-70 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-1 rounded-lg hover:bg-rose-500/10 transition-colors"
                        >
                          <svg
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDelete(doc.sourceFile)}
                            disabled={isDeleting}
                            className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
                          >
                            {isDeleting ? "…" : "Delete"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFile(null)}
                            disabled={isDeleting}
                            className="text-[11px] px-1.5 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Inline Metadata Editor */}
                    {isEditing && (
                      <div className="mt-2 pt-2 border-t border-slate-800 space-y-1.5">
                        <input
                          type="text"
                          value={editFolderVal}
                          onChange={(e) => setEditFolderVal(e.target.value)}
                          placeholder="Folder name"
                          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-xs text-slate-200"
                        />
                        <input
                          type="text"
                          value={editTagsVal}
                          onChange={(e) => setEditTagsVal(e.target.value)}
                          placeholder="Tags (comma-separated)"
                          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-xs text-slate-200"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingMeta}
                            onClick={() => saveMetadata(doc.sourceFile)}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
                          >
                            {savingMeta ? "Saving…" : "Save"}
                          </button>
                        </div>
                      </div>
                    )}

                    {(onInspectDocument || onQuizDocument) && (
                      <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-slate-800/70">
                        {onInspectDocument && (
                          <button
                            type="button"
                            onClick={() => onInspectDocument(doc.sourceFile)}
                            className="flex-1 text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800/70 hover:bg-slate-800 rounded-lg py-1 transition-colors"
                          >
                            Inspect Chunks
                          </button>
                        )}
                        {onQuizDocument && (
                          <button
                            type="button"
                            onClick={() => onQuizDocument(doc.sourceFile)}
                            className="flex-1 text-[11px] font-medium text-emerald-300 hover:text-emerald-200 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 rounded-lg py-1 transition-colors"
                          >
                            Study Quiz
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
