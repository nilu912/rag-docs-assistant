import React, { useEffect, useMemo, useState } from "react";
import { getDocumentChunks } from "../api/client.js";
import { InteractiveTable, parsePipeOrCsvRows } from "./RichDataViews.tsx";
import type { DocumentChunkPreview } from "../types.js";

interface Props {
  sourceFile: string | null;
  onClose: () => void;
  onAskAboutChunk: (sourceFile: string, chunkSnippet: string) => void;
  onStartQuiz: (sourceFile: string) => void;
}

function highlightMatches(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        className="bg-indigo-500/35 text-indigo-100 rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const DocumentInspectorModal: React.FC<Props> = ({
  sourceFile,
  onClose,
  onAskAboutChunk,
  onStartQuiz,
}) => {
  const [chunks, setChunks] = useState<DocumentChunkPreview[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"chunks" | "table">("chunks");

  useEffect(() => {
    if (!sourceFile) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSearch("");

    getDocumentChunks(sourceFile)
      .then((res) => {
        if (cancelled) return;
        setChunks(res.chunks);
        setTotalChunks(res.totalChunks);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load chunks.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceFile]);

  const totalWords = useMemo(
    () => chunks.reduce((sum, c) => sum + c.wordCount, 0),
    [chunks]
  );

  const filteredChunks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter((c) => c.text.toLowerCase().includes(q));
  }, [chunks, search]);

  const combinedTable = useMemo(() => {
    if (chunks.length === 0) return null;
    const joined = chunks.map((c) => c.text).join("\n");
    return parsePipeOrCsvRows(joined);
  }, [chunks]);

  if (!sourceFile) return null;

  const dims = chunks[0]?.embeddingDimensions ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspecting ${sourceFile}`}
    >
      <div className="w-full max-w-4xl max-h-[88dvh] flex flex-col rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                INSPECTOR
              </span>
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {sourceFile}
              </h2>
            </div>
            {!loading && !error && (
              <p className="text-xs text-slate-400 mt-1">
                {totalChunks} chunk{totalChunks !== 1 ? "s" : ""} ·{" "}
                {totalWords.toLocaleString()} words
                {dims > 0 ? ` · ${dims}-dim vectors` : ""}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {combinedTable && (
              <div className="inline-flex rounded-xl bg-slate-900 p-0.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode("chunks")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    viewMode === "chunks"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Chunks
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    viewMode === "table"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Table &amp; Chart
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartQuiz(sourceFile);
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white text-xs font-semibold shadow-sm transition-all"
            >
              Generate Quiz
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-5 py-3 border-b border-slate-800/70 bg-slate-900/80 flex items-center gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search text inside indexed chunks…"
            aria-label="Search inside document chunks"
            className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <span className="text-xs text-slate-400 flex-shrink-0">
            {filteredChunks.length} / {chunks.length} shown
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 chat-scroll">
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-slate-800/50 animate-pulse"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-sm text-rose-200">
              {error}
            </div>
          ) : viewMode === "table" && combinedTable ? (
            <InteractiveTable data={combinedTable} />
          ) : filteredChunks.length === 0 ? (
            <p className="text-center text-sm text-slate-500 py-10">
              No chunks match "{search}".
            </p>
          ) : (
            filteredChunks.map((chunk) => (
              <div
                key={chunk.chunkIndex}
                className="rounded-xl bg-slate-950/70 border border-slate-800/90 hover:border-slate-700 p-4 space-y-2 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-indigo-300 bg-indigo-500/15 border border-indigo-500/25 px-2 py-0.5 rounded-md">
                      Chunk #{chunk.chunkIndex}
                    </span>
                    <span className="text-xs text-slate-500">
                      {chunk.wordCount} words
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const preview = chunk.text.slice(0, 140).trim();
                      onAskAboutChunk(sourceFile, preview);
                      onClose();
                    }}
                    className="text-xs font-medium text-indigo-300 hover:text-white px-2.5 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-600 border border-indigo-500/25 transition-colors"
                  >
                    Ask AI about this →
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {highlightMatches(chunk.text, search)}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
