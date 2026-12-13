import React, { useState } from "react";
import type { SourceReference } from "../types.js";

interface Props {
  sources: SourceReference[];
}

function getScoreStyle(score: number): {
  badge: string;
  bar: string;
} {
  if (score >= 0.75) {
    return {
      badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
      bar: "bg-emerald-400",
    };
  }
  if (score >= 0.5) {
    return {
      badge: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
      bar: "bg-indigo-400",
    };
  }
  return {
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    bar: "bg-amber-400",
  };
}

export const SourcesPanel: React.FC<Props> = ({ sources }) => {
  const [open, setOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (sources.length === 0) return null;

  const topScore = Math.max(...sources.map((s) => s.similarityScore));
  const topPct = Math.max(0, Math.min(100, Math.round(topScore * 100)));
  const topStyle = getScoreStyle(topScore);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const copyExcerpt = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="mt-3 border border-slate-800 rounded-xl overflow-hidden bg-slate-950/50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-900/80 hover:bg-slate-900 text-xs text-slate-300 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <svg
            className="h-3.5 w-3.5 text-indigo-400 flex-shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
          <span className="font-medium truncate">
            {sources.length} Source{sources.length !== 1 ? "s" : ""} retrieved
          </span>
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${topStyle.badge}`}
          >
            Top {topPct}%
          </span>
        </div>

        <svg
          className={`h-4 w-4 text-slate-500 transition-transform duration-200 flex-shrink-0 ${
            open ? "rotate-180" : ""
          }`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <ul className="divide-y divide-slate-800/80" aria-label="Source chunks">
          {sources.map((src, i) => {
            const key = `${src.sourceFile}-${src.chunkIndex}-${i}`;
            const pct = Math.max(0, Math.min(100, Math.round(src.similarityScore * 100)));
            const style = getScoreStyle(src.similarityScore);
            const isExpanded = Boolean(expandedKeys[key]);
            const isLong = src.text.length > 220;

            return (
              <li key={key} className="p-3 space-y-2 bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                      [{i + 1}]
                    </span>
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {src.sourceFile}
                    </span>
                    <span className="text-[11px] text-slate-500 flex-shrink-0">
                      Chunk #{src.chunkIndex}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <div className="w-14 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${style.bar}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {src.similarityScore.toFixed(3)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyExcerpt(key, src.text)}
                      className="text-[11px] text-slate-400 hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
                    >
                      {copiedKey === key ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                <p
                  className={`text-xs text-slate-400 leading-relaxed whitespace-pre-wrap ${
                    !isExpanded ? "line-clamp-3" : ""
                  }`}
                >
                  {src.text}
                </p>

                {isLong && (
                  <button
                    type="button"
                    onClick={() => toggleExpand(key)}
                    className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    {isExpanded ? "Show less" : "Show full chunk"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
