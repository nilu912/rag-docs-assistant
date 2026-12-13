import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getWorkspaceAnalytics } from "../api/client.js";
import {
  InteractiveChart,
  InteractiveTable,
  KpiCardsBlock,
} from "./RichDataViews.tsx";
import type { WorkspaceAnalyticsResponse } from "../types.js";

interface Props {
  refreshSignal?: number;
  onInspectDocument?: (sourceFile: string) => void;
  onQuizDocument?: (sourceFile: string) => void;
}

export const AnalyticsPanel: React.FC<Props> = ({
  refreshSignal = 0,
  onInspectDocument,
  onQuizDocument,
}) => {
  const [data, setData] = useState<WorkspaceAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getWorkspaceAnalytics();
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load analytics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics, refreshSignal]);

  const folderChartSpec = useMemo(() => {
    if (!data || data.byFolder.length === 0) return null;
    return {
      type: "bar" as const,
      title: "Documents & Chunks by Folder",
      labels: data.byFolder.map((f) => f.label),
      datasets: [
        { label: "Documents", values: data.byFolder.map((f) => f.documents) },
        { label: "Chunks", values: data.byFolder.map((f) => f.chunks) },
      ],
    };
  }, [data]);

  const fileTypeChartSpec = useMemo(() => {
    if (!data || data.byFileType.length === 0) return null;
    return {
      type: "pie" as const,
      title: "Knowledge Base by Format",
      labels: data.byFileType.map((t) => t.label),
      datasets: [
        { label: "Files", values: data.byFileType.map((t) => t.count) },
      ],
    };
  }, [data]);

  const activityChartSpec = useMemo(() => {
    if (!data || data.activity.length === 0) return null;
    return {
      type: "line" as const,
      title: "7-Day Workspace Activity",
      labels: data.activity.map((a) => a.date.slice(5)),
      datasets: [
        { label: "Chats", values: data.activity.map((a) => a.chats) },
        { label: "Automations", values: data.activity.map((a) => a.automations) },
      ],
    };
  }, [data]);

  const topDocsChartSpec = useMemo(() => {
    if (!data || data.documents.length === 0) return null;
    const top = [...data.documents]
      .sort((a, b) => b.wordCount - a.wordCount)
      .slice(0, 8);
    return {
      type: "bar" as const,
      title: "Word Volume per Document",
      labels: top.map((d) =>
        d.sourceFile.length > 16 ? `${d.sourceFile.slice(0, 15)}…` : d.sourceFile
      ),
      datasets: [
        { label: "Words", values: top.map((d) => d.wordCount) },
      ],
    };
  }, [data]);

  const tableData = useMemo(() => {
    if (!data) return null;
    return {
      headers: [
        "Document",
        "Type",
        "Folder",
        "Chunks",
        "Words",
        "Tags",
        "Uploaded",
      ],
      rows: data.documents.map((d) => [
        d.sourceFile,
        d.fileType,
        d.folder,
        String(d.chunkCount),
        String(d.wordCount),
        d.tags.join(", ") || "-",
        new Date(d.uploadedAt).toLocaleDateString(),
      ]),
    };
  }, [data]);

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 chat-scroll bg-grid-pattern">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
              Knowledge &amp; Activity Analytics
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Interactive graphs, format breakdowns, and tabular insights across
              your workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors disabled:opacity-50"
          >
            {loading ? "Refreshing…" : "Refresh Analytics"}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-56 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : data ? (
          <>
            <KpiCardsBlock
              metrics={[
                { label: "Documents", value: data.totals.documents },
                { label: "Indexed Chunks", value: data.totals.chunks },
                {
                  label: "Total Words",
                  value: data.totals.words.toLocaleString(),
                },
                { label: "Folders", value: data.totals.folders },
                { label: "Chat Threads", value: data.totals.chats },
                { label: "Automation Runs", value: data.totals.automationRuns },
              ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {folderChartSpec && <InteractiveChart spec={folderChartSpec} />}
              {fileTypeChartSpec && <InteractiveChart spec={fileTypeChartSpec} />}
              {topDocsChartSpec && <InteractiveChart spec={topDocsChartSpec} />}
              {activityChartSpec && <InteractiveChart spec={activityChartSpec} />}
            </div>

            {tableData && tableData.rows.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Document Inventory Table
                  </h3>
                  {(onInspectDocument || onQuizDocument) && (
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span>
                        Quick actions: click{" "}
                        <span className="text-slate-300">Inspect</span> or{" "}
                        <span className="text-emerald-300">Quiz</span> in the
                        sidebar
                      </span>
                    </div>
                  )}
                </div>
                <InteractiveTable data={tableData} />
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};
