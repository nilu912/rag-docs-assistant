import React, { useCallback, useEffect, useState } from "react";
import {
  clearAutomationRuns,
  createAutomation,
  deleteAutomation,
  listAutomations,
  runAutomation,
  updateAutomation,
} from "../api/client.js";
import { SourcesPanel } from "./SourcesPanel.tsx";
import type {
  AutomationConfig,
  AutomationRunRecord,
  AutomationScope,
  AutomationTrigger,
  DocumentSummary,
} from "../types.js";

interface Props {
  documents: DocumentSummary[];
  refreshSignal?: number;
}

const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  manual: "Manual",
  on_upload: "On Upload",
  schedule: "Scheduled",
};

export const AutomationsPanel: React.FC<Props> = ({
  documents,
  refreshSignal = 0,
}) => {
  const [automations, setAutomations] = useState<AutomationConfig[]>([]);
  const [runs, setRuns] = useState<AutomationRunRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [selectedFiles, setSelectedFiles] = useState<Record<string, string>>({});

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [scope, setScope] = useState<AutomationScope>("rag");
  const [trigger, setTrigger] = useState<AutomationTrigger>("manual");
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [targetFile, setTargetFile] = useState("");
  const [creating, setCreating] = useState(false);
  const [copiedRunId, setCopiedRunId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      const data = await listAutomations();
      setAutomations(data.automations);
      setRuns(data.runs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load automations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll, refreshSignal]);

  // Poll briefly if any background run is currently executing
  useEffect(() => {
    const hasRunning = runs.some((r) => r.status === "running");
    if (!hasRunning) return;
    const timer = setInterval(fetchAll, 2500);
    return () => clearInterval(timer);
  }, [runs, fetchAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;

    setCreating(true);
    setError(null);
    try {
      await createAutomation({
        name: name.trim(),
        description: description.trim(),
        prompt: prompt.trim(),
        scope,
        trigger,
        intervalMinutes: trigger === "schedule" ? intervalMinutes : null,
        enabled: true,
        targetFile: scope === "rag" && targetFile ? targetFile : null,
      });
      setName("");
      setDescription("");
      setPrompt("");
      setTargetFile("");
      setShowCreate(false);
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create automation.");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleEnabled = async (auto: AutomationConfig) => {
    try {
      await updateAutomation(auto._id, { enabled: !auto.enabled });
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update automation.");
    }
  };

  const handleRun = async (auto: AutomationConfig) => {
    setRunningIds((prev) => ({ ...prev, [auto._id]: true }));
    setError(null);
    try {
      const overrideFile = selectedFiles[auto._id];
      await runAutomation(
        auto._id,
        auto.scope === "rag"
          ? overrideFile !== undefined
            ? overrideFile || null
            : undefined
          : null
      );
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Automation run failed.");
    } finally {
      setRunningIds((prev) => ({ ...prev, [auto._id]: false }));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAutomation(id);
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete automation.");
    }
  };

  const handleClearRuns = async () => {
    try {
      await clearAutomationRuns();
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear run history.");
    }
  };

  const copyOutput = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRunId(id);
      setTimeout(() => setCopiedRunId((c) => (c === id ? null : c)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 chat-scroll bg-grid-pattern">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
              AI Workflows &amp; Automations
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Run one-click extractions, auto-process newly uploaded documents, or
              schedule recurring prompts.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white text-xs sm:text-sm font-medium shadow-md shadow-indigo-950/40 transition-all self-start sm:self-auto"
          >
            <span>{showCreate ? "Close Builder" : "+ New Automation"}</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200"
          >
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              ✕
            </button>
          </div>
        )}

        {/* Create Automation Form */}
        {showCreate && (
          <form
            onSubmit={handleCreate}
            className="rounded-2xl bg-slate-900/90 border border-indigo-500/30 p-4 sm:p-5 space-y-4 animate-fade-up shadow-xl"
          >
            <h3 className="text-sm font-semibold text-white">Create Automation</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Contract Risk Reviewer"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this workflow produce?"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as AutomationScope)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  <option value="rag">RAG Documents</option>
                  <option value="general">General LLM</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Trigger</label>
                <select
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  <option value="manual">Manual (1-click)</option>
                  <option value="on_upload">Auto on Document Upload</option>
                  <option value="schedule">Recurring Schedule</option>
                </select>
              </div>

              {trigger === "schedule" ? (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Interval (minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={intervalMinutes}
                    onChange={(e) =>
                      setIntervalMinutes(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              ) : scope === "rag" ? (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Target Document
                  </label>
                  <select
                    value={targetFile}
                    onChange={(e) => setTargetFile(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    <option value="">All Documents</option>
                    {documents.map((d) => (
                      <option key={d.sourceFile} value={d.sourceFile}>
                        {d.sourceFile}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div />
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Instruction Prompt
              </label>
              <textarea
                required
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Write the prompt that should run automatically or on demand…"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !name.trim() || !prompt.trim()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                {creating ? "Saving…" : "Save Automation"}
              </button>
            </div>
          </form>
        )}

        {/* Workflows Grid */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Configured Workflows ({automations.length})
          </h3>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="h-36 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {automations.map((auto) => {
                const isRunning = Boolean(runningIds[auto._id]);
                const fileOverride =
                  selectedFiles[auto._id] ?? auto.targetFile ?? "";

                return (
                  <div
                    key={auto._id}
                    className="rounded-2xl bg-slate-900/80 border border-slate-800/90 hover:border-slate-700 p-4 flex flex-col justify-between gap-3 transition-all"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-white truncate">
                            {auto.name}
                          </h4>
                          {auto.description && (
                            <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                              {auto.description}
                            </p>
                          )}
                        </div>

                        {auto.trigger !== "manual" && (
                          <button
                            type="button"
                            onClick={() => handleToggleEnabled(auto)}
                            role="switch"
                            aria-checked={auto.enabled}
                            title={
                              auto.enabled
                                ? "Disable automatic trigger"
                                : "Enable automatic trigger"
                            }
                            className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${
                              auto.enabled ? "bg-indigo-600" : "bg-slate-700"
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                auto.enabled ? "translate-x-4" : "translate-x-1"
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            auto.scope === "rag"
                              ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                              : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                          }`}
                        >
                          {auto.scope === "rag" ? "RAG Docs" : "General LLM"}
                        </span>

                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                            auto.trigger === "on_upload" && auto.enabled
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-slate-800 text-slate-300 border-slate-700"
                          }`}
                        >
                          {TRIGGER_LABELS[auto.trigger]}
                          {auto.trigger === "schedule" && auto.intervalMinutes
                            ? ` · ${auto.intervalMinutes}m`
                            : ""}
                        </span>

                        {auto.lastRunAt && (
                          <span className="text-[10px] text-slate-500">
                            Last run {new Date(auto.lastRunAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 bg-slate-950/60 border border-slate-800/70 rounded-xl px-2.5 py-2 line-clamp-2 font-mono">
                        {auto.prompt}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {auto.scope === "rag" ? (
                        <select
                          value={fileOverride}
                          onChange={(e) =>
                            setSelectedFiles((prev) => ({
                              ...prev,
                              [auto._id]: e.target.value,
                            }))
                          }
                          aria-label={`Target document for ${auto.name}`}
                          className="min-w-0 flex-1 rounded-xl bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        >
                          <option value="">All Documents</option>
                          {documents.map((d) => (
                            <option key={d.sourceFile} value={d.sourceFile}>
                              {d.sourceFile}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Runs on active LLM
                        </span>
                      )}

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRun(auto)}
                          disabled={isRunning}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                        >
                          {isRunning ? "Running…" : "▶ Run"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(auto._id)}
                          aria-label={`Delete ${auto.name}`}
                          className="p-1.5 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        >
                          <svg
                            className="h-4 w-4"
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
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Run Outputs */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Execution Results ({runs.length})
            </h3>
            {runs.length > 0 && (
              <button
                type="button"
                onClick={handleClearRuns}
                className="text-xs text-slate-400 hover:text-rose-300 transition-colors"
              >
                Clear history
              </button>
            )}
          </div>

          {runs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center text-xs text-slate-500">
              No automation runs yet. Click <span className="text-slate-300">▶ Run</span>{" "}
              on any workflow above or enable <span className="text-slate-300">On Upload</span>.
            </div>
          ) : (
            <div className="space-y-3">
              {runs.map((run) => (
                <div
                  key={run._id}
                  className="rounded-2xl bg-slate-900/80 border border-slate-800/90 p-4 space-y-2.5 animate-fade-up"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full flex-shrink-0 ${
                          run.status === "completed"
                            ? "bg-emerald-400"
                            : run.status === "failed"
                            ? "bg-rose-400"
                            : "bg-amber-400 animate-ping"
                        }`}
                      />
                      <span className="text-sm font-semibold text-white truncate">
                        {run.automationName}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 capitalize">
                        {run.triggeredBy}
                      </span>
                      {run.targetFile && (
                        <span className="text-[11px] text-indigo-300 truncate max-w-[200px]">
                          · {run.targetFile}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      {typeof run.durationMs === "number" && (
                        <span>{(run.durationMs / 1000).toFixed(1)}s</span>
                      )}
                      <span>
                        {new Date(run.createdAt).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {run.output && (
                        <button
                          type="button"
                          onClick={() => copyOutput(run._id, run.output ?? "")}
                          className="text-slate-400 hover:text-white px-2 py-0.5 rounded bg-slate-800/80"
                        >
                          {copiedRunId === run._id ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                  </div>

                  {run.status === "running" && (
                    <p className="text-xs text-amber-300 animate-pulse">
                      Executing workflow…
                    </p>
                  )}

                  {run.error && (
                    <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                      {run.error}
                    </p>
                  )}

                  {run.output && (
                    <div className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap bg-slate-950/60 border border-slate-800/70 rounded-xl p-3">
                      {run.output}
                    </div>
                  )}

                  {run.sources && run.sources.length > 0 && (
                    <SourcesPanel sources={run.sources} />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
