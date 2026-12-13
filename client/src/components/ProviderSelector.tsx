import React from "react";
import type { LLMProviderName } from "../types.js";

interface Props {
  current: LLMProviderName;
  available: LLMProviderName[];
  loading: boolean;
  onChange: (provider: LLMProviderName) => void;
}

const PROVIDER_META: Record<
  LLMProviderName,
  { label: string; badge: string; accent: string }
> = {
  ollama: {
    label: "Ollama",
    badge: "Local",
    accent: "bg-emerald-400",
  },
  openai: {
    label: "OpenAI",
    badge: "Cloud",
    accent: "bg-sky-400",
  },
};

export const ProviderSelector: React.FC<Props> = ({
  current,
  available,
  loading,
  onChange,
}) => {
  return (
    <div
      className="inline-flex items-center rounded-xl bg-slate-900/90 p-1 border border-slate-800 shadow-inner"
      role="group"
      aria-label="Select LLM provider"
    >
      {available.map((p) => {
        const meta = PROVIDER_META[p] ?? {
          label: p,
          badge: "",
          accent: "bg-indigo-400",
        };
        const isActive = current === p;

        return (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => {
              if (!isActive) onChange(p);
            }}
            aria-pressed={isActive}
            className={`relative flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
              isActive
                ? "bg-gradient-to-b from-slate-800 to-slate-800/90 text-white shadow-sm ring-1 ring-white/10"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full transition-opacity ${
                isActive
                  ? `${meta.accent} ${loading ? "animate-ping" : ""}`
                  : "bg-slate-600"
              }`}
            />
            <span>{meta.label}</span>
            {meta.badge && (
              <span
                className={`hidden md:inline-block text-[10px] px-1.5 py-0.5 rounded-md ${
                  isActive
                    ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                    : "bg-slate-800/80 text-slate-500"
                }`}
              >
                {meta.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
