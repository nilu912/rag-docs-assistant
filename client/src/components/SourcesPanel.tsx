import React, { useState } from "react";
import type { SourceReference } from "../types.js";

interface Props {
  sources: SourceReference[];
}

export const SourcesPanel: React.FC<Props> = ({ sources }) => {
  const [open, setOpen] = useState(false);

  if (sources.length === 0) return null;

  return (
    <div className="mt-2 border border-gray-700 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-3 py-2 bg-gray-800
                   hover:bg-gray-750 text-xs text-gray-400 transition-colors"
      >
        <span className="font-medium">
          Sources ({sources.length} chunk{sources.length !== 1 ? "s" : ""})
        </span>
        <svg
          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <ul className="divide-y divide-gray-700 bg-gray-900" aria-label="Source chunks">
          {sources.map((src, i) => (
            <li key={`${src.sourceFile}-${src.chunkIndex}`} className="p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-indigo-400">
                  [{i + 1}] {src.sourceFile}
                </span>
                <span className="text-xs text-gray-500">
                  chunk #{src.chunkIndex} · score {src.similarityScore.toFixed(3)}
                </span>
              </div>
              <p className="text-xs text-gray-400 line-clamp-3 leading-relaxed">{src.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
