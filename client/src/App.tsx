import { useCallback, useEffect, useState } from "react";
import { ChatWindow } from "./components/ChatWindow.tsx";
import { FileUpload } from "./components/FileUpload.tsx";
import { ProviderSelector } from "./components/ProviderSelector.tsx";
import { getConfig, listDocuments, updateConfig } from "./api/client.js";
import type { DocumentSummary, LLMProviderName } from "./types.js";

export default function App() {
  const [provider, setProvider] = useState<LLMProviderName>("ollama");
  const [availableProviders, setAvailableProviders] = useState<LLMProviderName[]>([
    "ollama",
    "openai",
  ]);
  const [providerLoading, setProviderLoading] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // ─── Load initial config & documents ─────────────────────────────────────────

  const fetchDocuments = useCallback(async () => {
    try {
      const data = await listDocuments();
      setDocuments(data.documents);
    } catch (err) {
      console.error("Failed to fetch documents:", err);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const config = await getConfig();
        setProvider(config.provider);
        setAvailableProviders(config.availableProviders);
      } catch {
        // Server not reachable yet — use defaults
      }
      await fetchDocuments();
    };
    init();
  }, [fetchDocuments]);

  // ─── Provider switch ──────────────────────────────────────────────────────────

  const handleProviderChange = async (newProvider: LLMProviderName) => {
    setProviderLoading(true);
    try {
      const config = await updateConfig(newProvider);
      setProvider(config.provider);
    } catch (err) {
      console.error("Failed to switch provider:", err);
    } finally {
      setProviderLoading(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 overflow-hidden">
      {/* ── Sidebar ── */}
      <aside
        className={`flex-shrink-0 bg-gray-850 border-r border-gray-700 flex flex-col transition-all duration-300 ${
          sidebarOpen ? "w-80" : "w-0 overflow-hidden"
        }`}
        aria-label="Sidebar"
      >
        <div className="p-4 border-b border-gray-700">
          <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
            Documents
          </h2>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <FileUpload documents={documents} onUploadComplete={fetchDocuments} />
        </div>
      </aside>

      {/* ── Main panel ── */}
      <div className="flex flex-col flex-1 min-w-0">
        {/* Header */}
        <header className="flex items-center gap-3 px-4 py-3 border-b border-gray-700 bg-gray-900 z-10">
          {/* Sidebar toggle */}
          <button
            onClick={() => setSidebarOpen((o) => !o)}
            aria-label={sidebarOpen ? "Close sidebar" : "Open sidebar"}
            className="text-gray-400 hover:text-gray-200 transition-colors p-1 rounded"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>

          {/* Title */}
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <svg
              className="h-6 w-6 text-indigo-400 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
              />
            </svg>
            <h1 className="text-base font-semibold text-gray-100 truncate">
              RAG Document Q&amp;A
            </h1>
            <span className="text-xs text-gray-500 hidden sm:inline">
              · Vector Search · Multi-provider LLM
            </span>
          </div>

          {/* Provider selector */}
          <ProviderSelector
            current={provider}
            available={availableProviders}
            loading={providerLoading}
            onChange={handleProviderChange}
          />
        </header>

        {/* Chat */}
        <main className="flex-1 min-h-0">
          <ChatWindow />
        </main>
      </div>
    </div>
  );
}
