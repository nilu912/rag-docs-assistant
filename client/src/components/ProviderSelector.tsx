import React from "react";
import type { LLMProviderName } from "../types.js";

interface Props {
  current: LLMProviderName;
  available: LLMProviderName[];
  loading: boolean;
  onChange: (provider: LLMProviderName) => void;
}

const PROVIDER_LABELS: Record<LLMProviderName, string> = {
  ollama: "Ollama (local)",
  openai: "OpenAI (cloud)",
};

export const ProviderSelector: React.FC<Props> = ({
  current,
  available,
  loading,
  onChange,
}) => {
  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="provider-select"
        className="text-sm font-medium text-gray-300 whitespace-nowrap"
      >
        LLM Provider:
      </label>
      <select
        id="provider-select"
        value={current}
        disabled={loading}
        onChange={(e) => onChange(e.target.value as LLMProviderName)}
        className="bg-gray-700 border border-gray-600 text-gray-100 text-sm rounded-lg
                   px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500
                   disabled:opacity-50 disabled:cursor-not-allowed"
        aria-label="Select LLM provider"
      >
        {available.map((p) => (
          <option key={p} value={p}>
            {PROVIDER_LABELS[p] ?? p}
          </option>
        ))}
      </select>
      {loading && (
        <span className="text-xs text-gray-400 animate-pulse">Switching…</span>
      )}
    </div>
  );
};
