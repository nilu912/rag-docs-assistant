import React, { useEffect, useState } from "react";
import { compareDocuments } from "../api/client.js";
import type { CompareDocumentsResponse, DocumentSummary } from "../types.js";

interface Props {
  open: boolean;
  documents: DocumentSummary[];
  onClose: () => void;
}

export const CompareModal: React.FC<Props> = ({ open, documents, onClose }) => {
  const [fileA, setFileA] = useState("");
  const [fileB, setFileB] = useState("");
  const [focusPrompt, setFocusPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompareDocumentsResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (documents.length >= 2) {
      setFileA((prev) =>
        documents.some((d) => d.sourceFile === prev) ? prev : documents[0].sourceFile
      );
      setFileB((prev) =>
        documents.some((d) => d.sourceFile === prev) ? prev : documents[1].sourceFile
      );
    }
  }, [open, documents]);

  if (!open) return null;

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileA || !fileB || fileA === fileB) {
      setError("Please select two different documents.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await compareDocuments({
        fileA,
        fileB,
        focusPrompt: focusPrompt.trim() || undefined,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comparison failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.comparison);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-label="Compare two documents"
    >
      <div className="w-full max-w-3xl max-h-[88dvh] flex flex-col rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-slate-950/60">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                COMPARE
              </span>
              <h2 className="text-sm sm:text-base font-semibold text-white">
                Side-by-Side Document Comparison
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Identify similarities, differences, and unique details across two documents.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 chat-scroll">
          {documents.length < 2 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
              Upload at least 2 documents in this workspace to compare them side by side.
            </div>
          ) : (
            <form onSubmit={handleCompare} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Document A
                  </label>
                  <select
                    value={fileA}
                    onChange={(e) => setFileA(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    {documents.map((d) => (
                      <option key={`a-${d.sourceFile}`} value={d.sourceFile}>
                        {d.sourceFile}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Document B
                  </label>
                  <select
                    value={fileB}
                    onChange={(e) => setFileB(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    {documents.map((d) => (
                      <option key={`b-${d.sourceFile}`} value={d.sourceFile}>
                        {d.sourceFile}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  placeholder="Optional focus (e.g. Compare qualifications, pricing, or risks)…"
                  className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <button
                  type="submit"
                  disabled={loading || !fileA || !fileB || fileA === fileB}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-all"
                >
                  {loading ? "Comparing…" : "Run Comparison"}
                </button>
              </div>
            </form>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {loading && (
            <div className="py-10 text-center space-y-2">
              <div className="mx-auto h-8 w-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
              <p className="text-xs text-slate-400">
                Analyzing both documents with active LLM…
              </p>
            </div>
          )}

          {result && (
            <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 space-y-3 animate-fade-up">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <span className="text-xs text-slate-400">
                  Compared <strong className="text-slate-200">{result.fileA}</strong> (
                  {result.chunksUsedA} chunks) vs{" "}
                  <strong className="text-slate-200">{result.fileB}</strong> (
                  {result.chunksUsedB} chunks)
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  {copied ? "Copied!" : "Copy Report"}
                </button>
              </div>

              <div className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                {result.comparison}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
