import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ChatSessionSummary, DocumentSummary } from "../types.js";

export interface CommandItem {
  id: string;
  group: "Actions" | "Documents" | "Chat History";
  title: string;
  subtitle?: string;
  onSelect: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  documents: DocumentSummary[];
  chats: ChatSessionSummary[];
  onSwitchTab: (tab: "rag" | "general" | "automations" | "analytics") => void;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onInspectDocument: (sourceFile: string) => void;
  onQuizDocument: (sourceFile: string) => void;
  onCompareDocuments?: () => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  onClose,
  documents,
  chats,
  onSwitchTab,
  onNewChat,
  onSelectChat,
  onInspectDocument,
  onQuizDocument,
  onCompareDocuments,
}) => {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      {
        id: "act-new-chat",
        group: "Actions",
        title: "Start New Chat",
        subtitle: "Clear active thread and start fresh",
        onSelect: () => onNewChat(),
      },
      {
        id: "act-rag",
        group: "Actions",
        title: "Switch to RAG Docs Mode",
        subtitle: "Grounded answers with document citations",
        onSelect: () => onSwitchTab("rag"),
      },
      {
        id: "act-general",
        group: "Actions",
        title: "Switch to General Chat Mode",
        subtitle: "Multi-turn AI chat without document restrictions",
        onSelect: () => onSwitchTab("general"),
      },
      {
        id: "act-auto",
        group: "Actions",
        title: "Open Automations Studio",
        subtitle: "Run workflows, upload triggers, and schedules",
        onSelect: () => onSwitchTab("automations"),
      },
      {
        id: "act-analytics",
        group: "Actions",
        title: "Open Analytics & Graphs",
        subtitle: "View interactive charts, word metrics, and document tables",
        onSelect: () => onSwitchTab("analytics"),
      },
      ...(documents.length >= 2 && onCompareDocuments
        ? [
            {
              id: "act-compare",
              group: "Actions" as const,
              title: "Compare Two Documents",
              subtitle: "Side-by-side differences and similarities",
              onSelect: () => onCompareDocuments(),
            },
          ]
        : []),
    ];

    const docItems: CommandItem[] = documents.flatMap((d) => [
      {
        id: `doc-inspect-${d.sourceFile}`,
        group: "Documents" as const,
        title: `Inspect: ${d.sourceFile}`,
        subtitle: `${d.chunkCount} indexed chunks`,
        onSelect: () => onInspectDocument(d.sourceFile),
      },
      {
        id: `doc-quiz-${d.sourceFile}`,
        group: "Documents" as const,
        title: `Study Quiz: ${d.sourceFile}`,
        subtitle: "Generate interactive multiple-choice questions",
        onSelect: () => onQuizDocument(d.sourceFile),
      },
    ]);

    const chatItems: CommandItem[] = chats.slice(0, 12).map((c) => ({
      id: `chat-${c._id}`,
      group: "Chat History" as const,
      title: c.title,
      subtitle: `${c.mode.toUpperCase()} · ${c.messageCount} messages`,
      onSelect: () => onSelectChat(c._id),
    }));

    const all = [...actions, ...docItems, ...chatItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.subtitle ?? "").toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [
    documents,
    chats,
    query,
    onNewChat,
    onSwitchTab,
    onInspectDocument,
    onQuizDocument,
    onSelectChat,
    onCompareDocuments,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) =>
        items.length > 0 ? (i - 1 + items.length) % items.length : 0
      );
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/70 backdrop-blur-sm animate-fade-up"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-700/90 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <svg
            className="h-4 w-4 text-slate-400 flex-shrink-0"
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
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documents, chat history, quizzes, or actions…"
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 chat-scroll">
          {items.length === 0 ? (
            <p className="text-center text-xs text-slate-500 py-8">
              No matching commands or items.
            </p>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                    selected
                      ? "bg-indigo-600/25 border border-indigo-500/40 text-white"
                      : "border border-transparent text-slate-300 hover:bg-slate-800/60"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-medium truncate">
                      {item.title}
                    </p>
                    {item.subtitle && (
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-800/90 text-slate-400 flex-shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
