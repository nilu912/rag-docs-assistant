import React, { useCallback, useRef, useState } from "react";
import { uploadDocument, deleteDocument } from "../api/client.js";
import type { DocumentSummary } from "../types.js";

interface Props {
  documents: DocumentSummary[];
  onUploadComplete: () => void;
}

export const FileUpload: React.FC<Props> = ({ documents, onUploadComplete }) => {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setUploading(true);
      setProgress(0);

      try {
        await uploadDocument(file, setProgress);
        onUploadComplete();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setUploading(false);
        setProgress(0);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [onUploadComplete]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleDelete = async (sourceFile: string) => {
    setDeletingFile(sourceFile);
    try {
      await deleteDocument(sourceFile);
      onUploadComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeletingFile(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Drop zone */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload PDF or TXT file"
        onDrop={handleDrop}
        onDragOver={(e) => e.preventDefault()}
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !uploading)
            inputRef.current?.click();
        }}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors
          ${uploading
            ? "border-gray-600 bg-gray-800 cursor-not-allowed"
            : "border-gray-600 hover:border-indigo-500 hover:bg-gray-750"
          }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt"
          className="hidden"
          onChange={handleInputChange}
          disabled={uploading}
          aria-hidden="true"
        />
        <svg
          className="mx-auto mb-2 h-8 w-8 text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
          />
        </svg>
        <p className="text-sm text-gray-300">
          {uploading ? "Uploading…" : "Drop a PDF or TXT, or click to browse"}
        </p>
        <p className="text-xs text-gray-500 mt-1">Max 20 MB</p>
      </div>

      {/* Upload progress */}
      {uploading && (
        <div aria-live="polite" aria-label={`Upload progress: ${progress}%`}>
          <div className="flex justify-between text-xs text-gray-400 mb-1">
            <span>Uploading & indexing…</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full bg-gray-700 rounded-full h-1.5">
            <div
              className="bg-indigo-500 h-1.5 rounded-full transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div
          role="alert"
          className="bg-red-900/40 border border-red-700 text-red-300 text-sm rounded-lg px-4 py-2"
        >
          {error}
        </div>
      )}

      {/* Document list */}
      {documents.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
            Uploaded documents
          </h3>
          <ul className="space-y-1" aria-label="Uploaded documents">
            {documents.map((doc) => (
              <li
                key={doc.sourceFile}
                className="flex items-center justify-between bg-gray-750 rounded-lg px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="text-gray-200 truncate font-medium">{doc.sourceFile}</p>
                  <p className="text-gray-500 text-xs">
                    {doc.chunkCount} chunks ·{" "}
                    {new Date(doc.uploadedAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  onClick={() => handleDelete(doc.sourceFile)}
                  disabled={deletingFile === doc.sourceFile}
                  aria-label={`Delete ${doc.sourceFile}`}
                  className="ml-3 flex-shrink-0 text-gray-500 hover:text-red-400 transition-colors
                             disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {deletingFile === doc.sourceFile ? (
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8v8H4z"
                      />
                    </svg>
                  ) : (
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
