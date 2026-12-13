import { useCallback, useEffect, useState } from "react";
import { AnalyticsPanel } from "./components/AnalyticsPanel.tsx";
import { AuthModal } from "./components/AuthModal.tsx";
import { AutomationsPanel } from "./components/AutomationsPanel.tsx";
import { ChatHistoryPanel } from "./components/ChatHistoryPanel.tsx";
import { ChatWindow } from "./components/ChatWindow.tsx";
import { CommandPalette } from "./components/CommandPalette.tsx";
import { CompareModal } from "./components/CompareModal.tsx";
import { DocumentInspectorModal } from "./components/DocumentInspectorModal.tsx";
import { FileUpload } from "./components/FileUpload.tsx";
import { ProviderSelector } from "./components/ProviderSelector.tsx";
import { QuizModal } from "./components/QuizModal.tsx";
import {
  checkHealth,
  deleteChat,
  getChat,
  getConfig,
  getMe,
  listChats,
  listDocuments,
  logoutUser,
  updateConfig,
} from "./api/client.js";
import type {
  ChatMessageRecord,
  ChatMode,
  ChatSessionSummary,
  DocumentSummary,
  LLMProviderName,
  UserProfile,
} from "./types.js";

type WorkspaceTab = "rag" | "general" | "automations" | "analytics";
type SidebarTab = "documents" | "history";

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("rag");
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("documents");

  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [inspectFile, setInspectFile] = useState<string | null>(null);
  const [quizFile, setQuizFile] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [prefillPrompt, setPrefillPrompt] = useState<{
    id: string;
    text: string;
    sourceFile?: string;
  } | null>(null);

  const [provider, setProvider] = useState<LLMProviderName>("ollama");
  const [availableProviders, setAvailableProviders] = useState<LLMProviderName[]>([
    "ollama",
    "openai",
  ]);
  const [providerLoading, setProviderLoading] = useState(false);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [folders, setFolders] = useState<string[]>(["General"]);
  const [chats, setChats] = useState<ChatSessionSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [loadedMessages, setLoadedMessages] = useState<
    ChatMessageRecord[] | null
  >(null);

  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [automationRefreshSignal, setAutomationRefreshSignal] = useState(0);

  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const workspaceKey = user ? user._id : "public";

  const fetchDocuments = useCallback(async () => {
    try {
      const data = await listDocuments();
      setDocuments(data.documents);
      setFolders(data.folders ?? ["General"]);
    } catch (err) {
      console.error("Failed to fetch documents:", err);
    }
  }, []);

  const fetchChats = useCallback(async () => {
    try {
      const data = await listChats();
      setChats(data.chats);
    } catch (err) {
      console.error("Failed to fetch chat history:", err);
    }
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    await Promise.all([fetchDocuments(), fetchChats()]);
    setAutomationRefreshSignal((n) => n + 1);
  }, [fetchDocuments, fetchChats]);

  const handleUploadComplete = useCallback(async () => {
    await fetchDocuments();
    setAutomationRefreshSignal((n) => n + 1);
  }, [fetchDocuments]);

  useEffect(() => {
    const init = async () => {
      const healthy = await checkHealth();
      setServerOnline(healthy);

      try {
        const [meRes, config] = await Promise.all([getMe(), getConfig()]);
        setUser(meRes.user);
        setProvider(config.provider);
        setAvailableProviders(config.availableProviders);
      } catch {
        // Server not reachable yet — use defaults
      }
      await Promise.all([fetchDocuments(), fetchChats()]);
    };
    init();
  }, [fetchDocuments, fetchChats]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileDrawerOpen]);

  // Global Ctrl+K / Cmd+K command palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleProviderChange = async (newProvider: LLMProviderName) => {
    setProviderLoading(true);
    setProviderError(null);
    try {
      const config = await updateConfig(newProvider);
      setProvider(config.provider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to switch provider.";
      setProviderError(message);
    } finally {
      setProviderLoading(false);
    }
  };

  const handleAuthenticated = async (authenticatedUser: UserProfile) => {
    setUser(authenticatedUser);
    setActiveChatId(null);
    setLoadedMessages(null);
    await refreshWorkspaceData();
  };

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setActiveChatId(null);
    setLoadedMessages(null);
    await refreshWorkspaceData();
  };

  const handleSelectChat = async (chatId: string) => {
    try {
      const detail = await getChat(chatId);
      setActiveTab(detail.mode);
      setActiveChatId(detail._id);
      setLoadedMessages(detail.messages);
      setMobileDrawerOpen(false);
    } catch (err) {
      console.error("Failed to load chat session:", err);
    }
  };

  const handleNewChat = () => {
    setActiveChatId(null);
    setLoadedMessages(null);
    if (activeTab === "automations" || activeTab === "analytics") {
      setActiveTab("rag");
    }
    setMobileDrawerOpen(false);
  };

  const handleDeleteChat = async (chatId: string) => {
    try {
      await deleteChat(chatId);
      if (activeChatId === chatId) {
        setActiveChatId(null);
        setLoadedMessages(null);
      }
      await fetchChats();
    } catch (err) {
      console.error("Failed to delete chat:", err);
    }
  };

  const handleChatSaved = useCallback(
    (savedId: string, _mode: ChatMode) => {
      setActiveChatId(savedId);
      void fetchChats();
    },
    [fetchChats]
  );

  const handleSidebarToggle = () => {
    if (window.innerWidth < 1024) {
      setMobileDrawerOpen((o) => !o);
    } else {
      setDesktopSidebarOpen((o) => !o);
    }
  };

  return (
    <div className="relative flex h-[100dvh] bg-slate-950 text-slate-100 overflow-hidden">
      {/* Subtle ambient background glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-indigo-600/10 blur-3xl" />
        <div className="absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
      </div>

      {/* ── Mobile Drawer Backdrop ── */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── Sidebar (Documents + Chat History) ── */}
      <aside
        aria-label="Workspace Sidebar"
        className={`fixed inset-y-0 left-0 z-40 w-80 max-w-[85vw] bg-slate-950/95 backdrop-blur-xl border-r border-slate-800/80 flex flex-col transition-all duration-300 ease-out
          ${mobileDrawerOpen ? "translate-x-0" : "-translate-x-full"}
          lg:static lg:z-10 lg:translate-x-0 lg:flex-shrink-0
          ${
            desktopSidebarOpen
              ? "lg:w-80 lg:opacity-100"
              : "lg:w-0 lg:border-r-0 lg:overflow-hidden lg:opacity-0"
          }`}
      >
        {/* Sidebar Header & Tabs */}
        <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-800/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-2 w-2 rounded-full flex-shrink-0 ${
                  user ? "bg-indigo-400" : "bg-amber-400"
                }`}
              />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
                {user ? `${user.name}'s Vault` : "Public Local Space"}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={refreshWorkspaceData}
                title="Refresh documents and chat history"
                aria-label="Refresh documents and chat history"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              </button>

              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close sidebar"
                className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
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
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-slate-900 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => setSidebarTab("documents")}
              className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                sidebarTab === "documents"
                  ? "bg-slate-800 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Documents ({documents.length})
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("history")}
              className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                sidebarTab === "history"
                  ? "bg-slate-800 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              History ({chats.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 chat-scroll">
          {sidebarTab === "documents" ? (
            <FileUpload
              documents={documents}
              folders={folders}
              onUploadComplete={handleUploadComplete}
              onInspectDocument={(file) => {
                setInspectFile(file);
                setMobileDrawerOpen(false);
              }}
              onQuizDocument={(file) => {
                setQuizFile(file);
                setMobileDrawerOpen(false);
              }}
              onCompareDocuments={() => {
                setCompareOpen(true);
                setMobileDrawerOpen(false);
              }}
            />
          ) : (
            <ChatHistoryPanel
              chats={chats}
              activeChatId={activeChatId}
              isAuthenticated={Boolean(user)}
              onSelectChat={handleSelectChat}
              onNewChat={handleNewChat}
              onDeleteChat={handleDeleteChat}
            />
          )}
        </div>
      </aside>

      {/* ── Main panel ── */}
      <div className="relative z-10 flex flex-col flex-1 min-w-0">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleSidebarToggle}
              aria-label="Toggle workspace sidebar"
              className="relative text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors p-2 rounded-xl border border-slate-800/80"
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
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
              {documents.length > 0 && (
                <span className="lg:hidden absolute -top-1 -right-1 h-4 min-w-[1rem] px-1 rounded-full bg-indigo-500 text-[10px] font-semibold text-white flex items-center justify-center">
                  {documents.length}
                </span>
              )}
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 p-[1px] flex-shrink-0 shadow-md shadow-indigo-950/50">
                <div className="h-full w-full rounded-[11px] bg-slate-950 flex items-center justify-center">
                  <svg
                    className="h-4 w-4 text-indigo-300"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.7}
                      d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                    />
                  </svg>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm sm:text-base font-semibold text-white truncate tracking-tight">
                    AI Docs Studio
                  </h1>
                  <span
                    className={`hidden md:inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                      serverOnline === true
                        ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                        : serverOnline === false
                        ? "bg-rose-500/10 text-rose-300 border-rose-500/25"
                        : "bg-slate-800/80 text-slate-400 border-slate-700"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        serverOnline === true
                          ? "bg-emerald-400"
                          : serverOnline === false
                          ? "bg-rose-400"
                          : "bg-slate-500 animate-pulse"
                      }`}
                    />
                    {serverOnline === true
                      ? "Online"
                      : serverOnline === false
                      ? "Offline"
                      : "Checking"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Workspace Mode Tabs */}
          <nav
            aria-label="Workspace modes"
            className="order-3 w-full sm:w-auto sm:order-2 flex items-center justify-center rounded-xl bg-slate-900/90 p-1 border border-slate-800"
          >
            {(
              [
                { id: "rag", label: "RAG Docs" },
                { id: "general", label: "General Chat" },
                { id: "automations", label: "Automations" },
                { id: "analytics", label: "Analytics" },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    active
                      ? tab.id === "general"
                        ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/30 shadow-sm"
                        : "bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 shadow-sm"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Command Palette + Provider + Auth */}
          <div className="order-2 sm:order-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Quick Search & Actions (Ctrl+K)"
              aria-label="Open command palette"
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <svg
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
                />
              </svg>
              <kbd className="text-[10px] font-mono text-slate-500">⌘K</kbd>
            </button>

            <ProviderSelector
              current={provider}
              available={availableProviders}
              loading={providerLoading}
              onChange={handleProviderChange}
            />

            {user ? (
              <div className="flex items-center gap-1.5 pl-1">
                <span
                  title={`Signed in as ${user.email}`}
                  className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-200"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                  Private · {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white text-xs font-semibold shadow-sm transition-all"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        {/* Provider switch error toast */}
        {providerError && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-200"
          >
            <span>{providerError}</span>
            <button
              type="button"
              onClick={() => setProviderError(null)}
              className="text-rose-300 hover:text-white"
              aria-label="Dismiss provider error"
            >
              ✕
            </button>
          </div>
        )}

        {/* Active Workspace View */}
        <main className="flex-1 min-h-0">
          {activeTab === "automations" ? (
            <AutomationsPanel
              documents={documents}
              refreshSignal={automationRefreshSignal}
            />
          ) : activeTab === "analytics" ? (
            <AnalyticsPanel
              refreshSignal={automationRefreshSignal}
              onInspectDocument={(file) => setInspectFile(file)}
              onQuizDocument={(file) => setQuizFile(file)}
            />
          ) : (
            <ChatWindow
              mode={activeTab}
              documents={documents}
              folders={folders}
              provider={provider}
              activeChatId={activeChatId}
              loadedMessages={loadedMessages}
              workspaceKey={workspaceKey}
              prefillPrompt={prefillPrompt}
              onChatSaved={handleChatSaved}
              onNewChat={handleNewChat}
              onOpenSidebar={() => {
                setSidebarTab("documents");
                setMobileDrawerOpen(true);
              }}
            />
          )}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <DocumentInspectorModal
        sourceFile={inspectFile}
        onClose={() => setInspectFile(null)}
        onAskAboutChunk={(file, snippet) => {
          setActiveTab("rag");
          setPrefillPrompt({
            id: `${Date.now()}`,
            sourceFile: file,
            text: `Explain this section from "${file}": "${snippet}..."`,
          });
        }}
        onStartQuiz={(file) => setQuizFile(file)}
      />

      <QuizModal sourceFile={quizFile} onClose={() => setQuizFile(null)} />

      <CompareModal
        open={compareOpen}
        documents={documents}
        onClose={() => setCompareOpen(false)}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        documents={documents}
        chats={chats}
        onSwitchTab={(tab) => setActiveTab(tab)}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onInspectDocument={(file) => setInspectFile(file)}
        onQuizDocument={(file) => setQuizFile(file)}
        onCompareDocuments={() => setCompareOpen(true)}
      />
    </div>
  );
}
