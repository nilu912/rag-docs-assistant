import React, { useMemo, useState } from "react";
import type { ChatSessionSummary } from "../types.js";

interface Props {
  chats: ChatSessionSummary[];
  activeChatId: string | null;
  isAuthenticated: boolean;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onDeleteChat: (chatId: string) => void;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  const diffMins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return d.toLocaleDateString();
}

export const ChatHistoryPanel: React.FC<Props> = ({
  chats,
  activeChatId,
  isAuthenticated,
  onSelectChat,
  onNewChat,
  onDeleteChat,
}) => {
  const [query, setQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview ?? "").toLowerCase().includes(q)
    );
  }, [chats, query]);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteChat(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div
        className={`rounded-xl px-3 py-2 text-[11px] border ${
          isAuthenticated
            ? "bg-indigo-500/10 border-indigo-500/25 text-indigo-200"
            : "bg-amber-500/10 border-amber-500/25 text-amber-200"
        }`}
      >
        {isAuthenticated
          ? "Private history — only visible to your account."
          : "Public local history — shared with local users."}
      </div>

      <button
        type="button"
        onClick={onNewChat}
        className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2 transition-colors"
      >
        <span>+ New Chat</span>
      </button>

      {chats.length > 3 && (
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search chat history…"
          aria-label="Search chat history"
          className="w-full bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
          {chats.length === 0
            ? "No saved chats yet. Start asking questions to build history."
            : `No chats match "${query}".`}
        </div>
      ) : (
        <ul className="space-y-1.5" aria-label="Chat history">
          {filtered.map((chat) => {
            const active = chat._id === activeChatId;
            return (
              <li
                key={chat._id}
                onClick={() => onSelectChat(chat._id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectChat(chat._id);
                  }
                }}
                className={`group rounded-xl p-2.5 border cursor-pointer transition-all ${
                  active
                    ? "bg-indigo-500/15 border-indigo-500/40"
                    : "bg-slate-900/65 hover:bg-slate-900 border-slate-800/80 hover:border-slate-700"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 ${
                          chat.mode === "general"
                            ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/25"
                            : "bg-indigo-500/15 text-indigo-300 border-indigo-500/25"
                        }`}
                      >
                        {chat.mode === "general" ? "Chat" : "RAG"}
                      </span>
                      <p className="text-xs font-medium text-slate-200 truncate">
                        {chat.title}
                      </p>
                    </div>
                    {chat.lastMessagePreview && (
                      <p className="text-[11px] text-slate-500 truncate mt-1">
                        {chat.lastMessagePreview}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-500 mt-1">
                      {chat.messageCount} msg{chat.messageCount !== 1 ? "s" : ""} ·{" "}
                      {formatShortTime(chat.updatedAt)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleDelete(e, chat._id)}
                    disabled={deletingId === chat._id}
                    aria-label={`Delete chat ${chat.title}`}
                    className="opacity-60 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-1 rounded-lg hover:bg-rose-500/10 transition-colors"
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
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
