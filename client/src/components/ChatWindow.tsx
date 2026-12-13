import React, { useEffect, useMemo, useRef, useState } from "react";
import { askQuestionStream, getFollowUpSuggestions } from "../api/client.js";
import {
  InteractiveChart,
  InteractiveJsonBlock,
  InteractiveTable,
  KpiCardsBlock,
  parseChartSpec,
  parseKpiCards,
  parsePipeOrCsvRows,
} from "./RichDataViews.tsx";
import { SourcesPanel } from "./SourcesPanel.tsx";
import type {
  ChatHistoryItem,
  ChatMessageRecord,
  ChatMode,
  DocumentSummary,
  LLMProviderName,
} from "../types.js";
import { v4 as uuidv4 } from "uuid";

interface Props {
  mode: ChatMode;
  documents: DocumentSummary[];
  folders: string[];
  provider: LLMProviderName;
  activeChatId: string | null;
  loadedMessages: ChatMessageRecord[] | null;
  workspaceKey: string; // changes when user signs in/out so local state resets cleanly
  prefillPrompt?: { id: string; text: string; sourceFile?: string } | null;
  onChatSaved: (chatId: string, mode: ChatMode) => void;
  onNewChat: () => void;
  onOpenSidebar?: () => void;
}

const RAG_STARTER_PROMPTS = [
  "Summarize the main points of my uploaded documents.",
  "What are the key requirements, qualifications, or rules mentioned?",
  "Extract important dates, metrics, or contact details.",
  "Explain the core topic as a concise bulleted brief.",
];

const GENERAL_STARTER_PROMPTS = [
  "Help me brainstorm 5 ways to organize a technical project.",
  "Explain vector embeddings and cosine similarity simply.",
  "Write a clean TypeScript helper for debouncing API calls.",
  "Draft a concise, professional follow-up email template.",
];

/**
 * Lightweight safe inline renderer for **bold** and `code` spans.
 */
function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-950/80 border border-slate-700/70 font-mono text-[12px] text-indigo-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Safe structured renderer for assistant text (charts, KPIs, interactive tables,
 * JSON views, code blocks, lists, headings, paragraphs).
 */
const FormattedMessage: React.FC<{ content: string }> = ({ content }) => {
  const blocks = useMemo(() => {
    const segments: Array<
      | { type: "code"; lang: string; value: string }
      | { type: "text"; value: string }
    > = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = fenceRegex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        segments.push({
          type: "text",
          value: content.slice(lastIndex, match.index),
        });
      }
      segments.push({
        type: "code",
        lang: (match[1] || "text").toLowerCase(),
        value: match[2].replace(/\n$/, ""),
      });
      lastIndex = fenceRegex.lastIndex;
    }

    if (lastIndex < content.length) {
      segments.push({ type: "text", value: content.slice(lastIndex) });
    }
    return segments;
  }, [content]);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-200">
      {blocks.map((block, bIdx) => {
        if (block.type === "code") {
          if (block.lang === "chart") {
            const spec = parseChartSpec(block.value);
            if (spec) return <InteractiveChart key={bIdx} spec={spec} />;
          }
          if (block.lang === "kpi") {
            const metrics = parseKpiCards(block.value);
            if (metrics) return <KpiCardsBlock key={bIdx} metrics={metrics} />;
          }
          if (block.lang === "json") {
            return <InteractiveJsonBlock key={bIdx} raw={block.value} />;
          }
          if (block.lang === "csv") {
            const csvLines = block.value
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean);
            if (csvLines.length >= 2) {
              const splitCsv = (line: string) =>
                line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
              const headers = splitCsv(csvLines[0]);
              const rows = csvLines.slice(1).map(splitCsv);
              if (headers.length >= 2) {
                return <InteractiveTable key={bIdx} data={{ headers, rows }} />;
              }
            }
          }
          return (
            <pre
              key={bIdx}
              className="rounded-xl bg-slate-950 border border-slate-800 p-3 overflow-x-auto font-mono text-xs text-slate-200"
            >
              <code>{block.value}</code>
            </pre>
          );
        }

        const lines = block.value.split("\n");
        const nodes: React.ReactNode[] = [];
        let listItems: { ordered: boolean; items: string[] } | null = null;
        let tableLines: string[] = [];

        const flushList = (keyPrefix: string) => {
          if (!listItems) return;
          if (listItems.ordered) {
            nodes.push(
              <ol
                key={`${keyPrefix}-ol`}
                className="list-decimal list-inside space-y-1 pl-1 text-slate-200"
              >
                {listItems.items.map((item, idx) => (
                  <li key={idx}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          } else {
            nodes.push(
              <ul
                key={`${keyPrefix}-ul`}
                className="list-disc list-inside space-y-1 pl-1 text-slate-200"
              >
                {listItems.items.map((item, idx) => (
                  <li key={idx}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }
          listItems = null;
        };

        const flushTable = (keyPrefix: string) => {
          if (tableLines.length === 0) return;
          const parsed = parsePipeOrCsvRows(tableLines.join("\n"));
          if (parsed) {
            nodes.push(<InteractiveTable key={`${keyPrefix}-tbl`} data={parsed} />);
          } else {
            tableLines.forEach((tl, idx) =>
              nodes.push(<p key={`${keyPrefix}-tp-${idx}`}>{renderInline(tl)}</p>)
            );
          }
          tableLines = [];
        };

        lines.forEach((rawLine, lIdx) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(`${bIdx}-${lIdx}`);
            flushTable(`${bIdx}-${lIdx}`);
            return;
          }

          // Detect markdown table rows (`| a | b |`)
          if (line.includes("|") && (line.startsWith("|") || line.split("|").length >= 3)) {
            flushList(`${bIdx}-${lIdx}`);
            tableLines.push(line);
            return;
          }

          flushTable(`${bIdx}-${lIdx}`);

          const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
          if (bulletMatch) {
            if (!listItems || listItems.ordered) {
              flushList(`${bIdx}-${lIdx}`);
              listItems = { ordered: false, items: [] };
            }
            listItems.items.push(bulletMatch[1]);
            return;
          }

          const orderedMatch = line.match(/^\d+\.\s+(.*)$/);
          if (orderedMatch) {
            if (!listItems || !listItems.ordered) {
              flushList(`${bIdx}-${lIdx}`);
              listItems = { ordered: true, items: [] };
            }
            listItems.items.push(orderedMatch[1]);
            return;
          }

          flushList(`${bIdx}-${lIdx}`);

          if (line.startsWith("### ")) {
            nodes.push(
              <h4 key={`${bIdx}-${lIdx}`} className="text-sm font-semibold text-white pt-1">
                {renderInline(line.slice(4))}
              </h4>
            );
          } else if (line.startsWith("## ") || line.startsWith("# ")) {
            nodes.push(
              <h3 key={`${bIdx}-${lIdx}`} className="text-base font-semibold text-white pt-1">
                {renderInline(line.replace(/^#+\s+/, ""))}
              </h3>
            );
          } else {
            nodes.push(<p key={`${bIdx}-${lIdx}`}>{renderInline(line)}</p>);
          }
        });

        flushList(`${bIdx}-end`);
        flushTable(`${bIdx}-tbl-end`);
        return <React.Fragment key={bIdx}>{nodes}</React.Fragment>;
      })}
    </div>
  );
};

export const ChatWindow: React.FC<Props> = ({
  mode,
  documents,
  folders,
  provider,
  activeChatId,
  loadedMessages,
  workspaceKey,
  prefillPrompt,
  onChatSaved,
  onNewChat,
  onOpenSidebar,
}) => {
  const [messagesByMode, setMessagesByMode] = useState<
    Record<ChatMode, ChatMessageRecord[]>
  >({
    rag: [],
    general: [],
  });
  const [chatIdByMode, setChatIdByMode] = useState<Record<ChatMode, string | null>>({
    rag: null,
    general: null,
  });
  const [input, setInput] = useState("");
  // Format: "" (All), "folder:<name>", or "file:<sourceFile>"
  const [scopeSelection, setScopeSelection] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [suggestingMsgId, setSuggestingMsgId] = useState<string | null>(null);
  const [thinkingStage, setThinkingStage] = useState<string>("Thinking…");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const speechSupported =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  const ttsSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;

  // Apply external prefill prompt (e.g. "Ask AI about this chunk" from Document Inspector)
  useEffect(() => {
    if (!prefillPrompt) return;
    setInput(prefillPrompt.text);
    if (prefillPrompt.sourceFile) {
      setScopeSelection(`file:${prefillPrompt.sourceFile}`);
    }
    setTimeout(() => textareaRef.current?.focus(), 30);
  }, [prefillPrompt]);

  // Stop speech synthesis on unmount or workspace switch
  useEffect(() => {
    return () => {
      if (ttsSupported) window.speechSynthesis.cancel();
      recognitionRef.current?.stop();
    };
  }, [ttsSupported, workspaceKey]);

  // Reset local state when user signs in/out
  useEffect(() => {
    setMessagesByMode({ rag: [], general: [] });
    setChatIdByMode({ rag: null, general: null });
    setScopeSelection("");
  }, [workspaceKey]);

  // Sync loaded chat session from history sidebar
  useEffect(() => {
    if (activeChatId && loadedMessages) {
      setMessagesByMode((prev) => ({
        ...prev,
        [mode]: loadedMessages,
      }));
      setChatIdByMode((prev) => ({
        ...prev,
        [mode]: activeChatId,
      }));
    } else if (activeChatId === null && loadedMessages === null) {
      setMessagesByMode((prev) => ({
        ...prev,
        [mode]: [],
      }));
      setChatIdByMode((prev) => ({
        ...prev,
        [mode]: null,
      }));
    }
  }, [activeChatId, loadedMessages, mode]);

  const messages = messagesByMode[mode];

  const totalChunks = useMemo(
    () => documents.reduce((sum, doc) => sum + doc.chunkCount, 0),
    [documents]
  );

  // Reset scopeSelection if target file or folder was removed
  useEffect(() => {
    if (scopeSelection.startsWith("file:")) {
      const target = scopeSelection.slice(5);
      if (!documents.some((d) => d.sourceFile === target)) {
        setScopeSelection("");
      }
    } else if (scopeSelection.startsWith("folder:")) {
      const target = scopeSelection.slice(7);
      if (!folders.includes(target)) {
        setScopeSelection("");
      }
    }
  }, [documents, folders, scopeSelection]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // Initialize stage label when loading starts
  useEffect(() => {
    if (!loading) {
      setThinkingStage(mode === "rag" ? "Searching vector index…" : "Thinking…");
    }
  }, [loading, mode]);

  const sendMessage = async (overrideQuestion?: string) => {
    const question = (overrideQuestion ?? input).trim();
    if (!question || loading) return;

    const currentMode = mode;
    const currentChatId = chatIdByMode[currentMode] ?? undefined;
    const priorHistory: ChatHistoryItem[] =
      currentMode === "general"
        ? messagesByMode.general
            .filter((m) => !m.error)
            .map((m) => ({ role: m.role, content: m.content }))
        : [];

    const assistantId = uuidv4();
    const userMsg: ChatMessageRecord = {
      id: uuidv4(),
      role: "user",
      content: question,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const placeholderAssistant: ChatMessageRecord = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      provider,
      sources: [],
    };

    setMessagesByMode((prev) => ({
      ...prev,
      [currentMode]: [...prev[currentMode], userMsg, placeholderAssistant],
    }));
    if (!overrideQuestion) setInput("");
    setLoading(true);
    setStreamingMsgId(assistantId);
    setThinkingStage(
      currentMode === "rag" ? "Searching vector index…" : "Generating response…"
    );

    try {
      const scopedFile = scopeSelection.startsWith("file:")
        ? scopeSelection.slice(5)
        : undefined;
      const scopedFolder = scopeSelection.startsWith("folder:")
        ? scopeSelection.slice(7)
        : undefined;

      const data = await askQuestionStream(
        {
          question,
          mode: currentMode,
          sourceFile: currentMode === "rag" ? scopedFile : undefined,
          folder: currentMode === "rag" ? scopedFolder : undefined,
          history: currentMode === "general" ? priorHistory : undefined,
          chatId: currentChatId,
        },
        {
          onStatus: (stage) => setThinkingStage(stage),
          onSources: (sources) => {
            setMessagesByMode((prev) => ({
              ...prev,
              [currentMode]: prev[currentMode].map((m) =>
                m.id === assistantId ? { ...m, sources } : m
              ),
            }));
          },
          onToken: (token) => {
            setMessagesByMode((prev) => ({
              ...prev,
              [currentMode]: prev[currentMode].map((m) =>
                m.id === assistantId
                  ? { ...m, content: `${m.content}${token}` }
                  : m
              ),
            }));
          },
        }
      );

      setMessagesByMode((prev) => ({
        ...prev,
        [currentMode]: prev[currentMode].map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: data.answer || m.content,
                sources: data.sources ?? m.sources,
              }
            : m
        ),
      }));

      if (data.chatId) {
        setChatIdByMode((prev) => ({ ...prev, [currentMode]: data.chatId! }));
        onChatSaved(data.chatId, currentMode);
      }

      const finalAnswer = data.answer.trim();
      if (finalAnswer && !finalAnswer.startsWith("No documents have been uploaded yet")) {
        setSuggestingMsgId(assistantId);
        void getFollowUpSuggestions({
          question,
          answer: finalAnswer,
          mode: currentMode,
          history: priorHistory,
          chatId: data.chatId ?? currentChatId,
        })
          .then((res) => {
            if (res.suggestions.length > 0) {
              setMessagesByMode((prev) => ({
                ...prev,
                [currentMode]: prev[currentMode].map((m) =>
                  m.id === assistantId ? { ...m, suggestions: res.suggestions } : m
                ),
              }));
            }
          })
          .catch(() => undefined)
          .finally(() => {
            setSuggestingMsgId((curr) => (curr === assistantId ? null : curr));
          });
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "An unexpected error occurred. Please try again.";
      setMessagesByMode((prev) => ({
        ...prev,
        [currentMode]: prev[currentMode].map((m) =>
          m.id === assistantId
            ? { ...m, content: message, error: true, sources: undefined }
            : m
        ),
      }));
    } finally {
      setLoading(false);
      setStreamingMsgId(null);
      textareaRef.current?.focus();
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleToggleSpeak = (id: string, text: string) => {
    if (!ttsSupported) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingId((curr) => (curr === id ? null : curr));
    utterance.onerror = () => setSpeakingId((curr) => (curr === id ? null : curr));
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
  };

  const handleToggleVoiceInput = () => {
    if (!speechSupported) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    type SpeechRecognitionCtor = new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Recognition = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Recognition) return;

    const rec = new Recognition();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript.trim()) {
        setInput((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleExportMarkdown = () => {
    const title = mode === "rag" ? "RAG Document Q&A" : "General AI Chat";
    const md = messages
      .map((m) => {
        const header =
          m.role === "user"
            ? `### You (${m.timestamp})`
            : `### Assistant${m.provider ? ` (${m.provider})` : ""} (${m.timestamp})`;
        const sourcesBlock =
          m.sources && m.sources.length > 0
            ? "\n\n**Sources:**\n" +
              m.sources
                .map(
                  (s, i) =>
                    `- [${i + 1}] ${s.sourceFile} (chunk #${s.chunkIndex}, score ${s.similarityScore.toFixed(3)})`
                )
                .join("\n")
            : "";
        return `${header}\n\n${m.content}${sourcesBlock}`;
      })
      .join("\n\n---\n\n");

    const blob = new Blob([`# ${title} Session\n\n${md}\n`], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${mode}-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleNewThread = () => {
    setMessagesByMode((prev) => ({ ...prev, [mode]: [] }));
    setChatIdByMode((prev) => ({ ...prev, [mode]: null }));
    onNewChat();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const starterPrompts =
    mode === "rag" ? RAG_STARTER_PROMPTS : GENERAL_STARTER_PROMPTS;

  return (
    <div className="flex flex-col h-full relative bg-grid-pattern">
      {/* Contextual Top Bar */}
      {(messages.length > 0 || (mode === "rag" && documents.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 border-b border-slate-800/70 bg-slate-950/70 backdrop-blur-md z-10">
          <div className="flex items-center gap-2 min-w-0">
            {mode === "rag" ? (
              <>
                <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium hidden sm:inline">
                  Scope:
                </span>
                <select
                  value={scopeSelection}
                  onChange={(e) => setScopeSelection(e.target.value)}
                  aria-label="Filter RAG search by folder or document"
                  className="max-w-[240px] sm:max-w-xs rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  <option value="">All Documents ({documents.length})</option>
                  {folders.length > 0 && (
                    <optgroup label="Folders">
                      {folders.map((folder) => (
                        <option key={`folder-${folder}`} value={`folder:${folder}`}>
                          📁 {folder}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {documents.length > 0 && (
                    <optgroup label="Documents">
                      {documents.map((doc) => (
                        <option
                          key={`file-${doc.sourceFile}`}
                          value={`file:${doc.sourceFile}`}
                        >
                          📄 {doc.sourceFile} ({doc.chunkCount})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </>
            ) : (
              <span className="text-xs text-cyan-300/90 font-medium flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                General AI Chat · Multi-turn memory enabled
              </span>
            )}
          </div>

          {messages.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="text-xs text-slate-300 hover:text-white px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
              >
                Export .md
              </button>
              <button
                type="button"
                onClick={handleNewThread}
                disabled={loading}
                className="text-xs text-indigo-300 hover:text-white px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 transition-colors disabled:opacity-50"
              >
                + New chat
              </button>
            </div>
          )}
        </div>
      )}

      {/* Message list */}
      <div
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 chat-scroll"
        role="log"
        aria-label="Chat messages"
        aria-live="polite"
      >
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center min-h-[58vh] text-center py-6 animate-fade-up">
              <div
                className={`h-14 w-14 rounded-2xl flex items-center justify-center mb-4 shadow-lg border ${
                  mode === "rag"
                    ? "bg-gradient-to-br from-indigo-500/25 via-indigo-500/10 to-cyan-500/20 border-indigo-400/30 shadow-indigo-950/40 text-indigo-300"
                    : "bg-gradient-to-br from-cyan-500/25 via-sky-500/10 to-emerald-500/20 border-cyan-400/30 shadow-cyan-950/40 text-cyan-300"
                }`}
              >
                {mode === "rag" ? (
                  <svg
                    className="h-7 w-7"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.6}
                      d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="h-7 w-7"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.6}
                      d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z"
                    />
                  </svg>
                )}
              </div>

              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-800 text-xs mb-4">
                <span
                  className={`h-2 w-2 rounded-full ${
                    mode === "general"
                      ? "bg-cyan-400"
                      : documents.length > 0
                      ? "bg-emerald-400"
                      : "bg-amber-400"
                  }`}
                />
                <span className="text-slate-300">
                  {mode === "general"
                    ? `General Chat · Active provider: ${provider}`
                    : documents.length > 0
                    ? `${documents.length} document${documents.length !== 1 ? "s" : ""} · ${totalChunks} chunks ready`
                    : "No documents indexed yet"}
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
                {mode === "rag"
                  ? "Ask anything about your documents"
                  : "General AI Assistant"}
              </h2>
              <p className="text-sm text-slate-400 max-w-md mt-2 leading-relaxed">
                {mode === "rag"
                  ? "Answers are grounded strictly in semantic chunks retrieved via MongoDB Vector Search, with verifiable source citations."
                  : "Ask coding, writing, brainstorming, or general knowledge questions directly without document restrictions."}
              </p>

              {mode === "rag" && documents.length === 0 && onOpenSidebar && (
                <button
                  type="button"
                  onClick={onOpenSidebar}
                  className="mt-5 lg:hidden inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium shadow-md shadow-indigo-950/50 transition-colors"
                >
                  Upload a PDF or TXT
                </button>
              )}

              {/* Starter prompts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-7 w-full max-w-2xl text-left">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    disabled={loading}
                    className="group rounded-xl bg-slate-900/70 hover:bg-slate-900 border border-slate-800/90 hover:border-indigo-500/50 p-3.5 text-xs sm:text-sm text-slate-300 hover:text-white transition-all flex items-start justify-between gap-3"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <svg
                      className="h-4 w-4 text-slate-600 group-hover:text-indigo-400 flex-shrink-0 mt-0.5 transition-colors"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 7l5 5m0 0l-5 5m5-5H6"
                      />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex animate-fade-up ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              {msg.role === "user" ? (
                <div className="max-w-[85%] sm:max-w-[75%] space-y-1 items-end flex flex-col">
                  <div
                    className={`text-white rounded-2xl rounded-tr-sm px-4 py-2.5 shadow-lg ${
                      mode === "rag"
                        ? "bg-gradient-to-br from-indigo-600 to-indigo-500 shadow-indigo-950/40"
                        : "bg-gradient-to-br from-cyan-600 to-sky-600 shadow-cyan-950/40"
                    }`}
                  >
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-500 px-1">{msg.timestamp}</span>
                </div>
              ) : (
                <div className="w-full max-w-[95%] sm:max-w-[88%] flex items-start gap-3">
                  <div
                    className={`hidden sm:flex h-8 w-8 rounded-xl flex-shrink-0 items-center justify-center border mt-0.5 ${
                      msg.error
                        ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                        : mode === "general"
                        ? "bg-slate-900 border-slate-800 text-cyan-300"
                        : "bg-slate-900 border-slate-800 text-indigo-300"
                    }`}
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
                        strokeWidth={1.8}
                        d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
                      />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div
                      className={`rounded-2xl rounded-tl-sm px-4 py-3 border ${
                        msg.error
                          ? "bg-rose-950/35 border-rose-500/30 text-rose-200"
                          : "bg-slate-900/85 backdrop-blur-sm border-slate-800/90 text-slate-100 shadow-lg shadow-black/20"
                      }`}
                    >
                      {msg.error ? (
                        <p className="text-sm leading-relaxed whitespace-pre-wrap">
                          {msg.content}
                        </p>
                      ) : msg.id === streamingMsgId && !msg.content ? (
                        <div className="flex items-center gap-3 py-0.5">
                          <div className="flex space-x-1">
                            {[0, 1, 2].map((i) => (
                              <div
                                key={i}
                                className={`h-1.5 w-1.5 rounded-full animate-bounce ${
                                  mode === "general" ? "bg-cyan-400" : "bg-indigo-400"
                                }`}
                                style={{ animationDelay: `${i * 150}ms` }}
                              />
                            ))}
                          </div>
                          <span className="text-xs text-slate-400">
                            {thinkingStage}
                          </span>
                        </div>
                      ) : (
                        <div>
                          <FormattedMessage content={msg.content} />
                          {msg.id === streamingMsgId && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-1.5 h-4 ml-1 align-middle bg-indigo-400 animate-pulse rounded-sm"
                            />
                          )}
                        </div>
                      )}

                      {!msg.error && msg.sources && (
                        <SourcesPanel sources={msg.sources} />
                      )}
                    </div>

                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>{msg.timestamp}</span>
                        {msg.provider && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] uppercase tracking-wide text-slate-400">
                            {msg.provider}
                          </span>
                        )}
                      </div>

                      {!msg.error && msg.id !== streamingMsgId && msg.content && (
                        <div className="flex items-center gap-1">
                          {ttsSupported && (
                            <button
                              type="button"
                              onClick={() => handleToggleSpeak(msg.id, msg.content)}
                              className={`text-[11px] px-2 py-0.5 rounded transition-colors ${
                                speakingId === msg.id
                                  ? "bg-indigo-500/20 text-indigo-300"
                                  : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/80"
                              }`}
                            >
                              {speakingId === msg.id ? "Stop" : "Listen"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            className="text-[11px] text-slate-500 hover:text-slate-200 px-2 py-0.5 rounded hover:bg-slate-800/80 transition-colors"
                          >
                            {copiedId === msg.id ? "Copied!" : "Copy answer"}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Smart Follow-up Prompt Suggestions */}
                    {!msg.error &&
                      msg.id !== streamingMsgId &&
                      (suggestingMsgId === msg.id ||
                        (msg.suggestions && msg.suggestions.length > 0)) && (
                        <div className="pt-1 space-y-1.5 animate-fade-up">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 px-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                            <span>
                              {suggestingMsgId === msg.id
                                ? "Analyzing flow for next prompts…"
                                : "Suggested next prompts"}
                            </span>
                          </div>

                          {msg.suggestions && msg.suggestions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {msg.suggestions.map((suggestion) => (
                                <div
                                  key={suggestion}
                                  className="inline-flex items-center rounded-xl bg-slate-900/85 hover:bg-slate-900 border border-slate-800 hover:border-indigo-500/40 transition-all overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => sendMessage(suggestion)}
                                    className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white text-left disabled:opacity-50"
                                  >
                                    {suggestion}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => {
                                      setInput(suggestion);
                                      textareaRef.current?.focus();
                                    }}
                                    title="Edit prompt in input box"
                                    aria-label={`Edit suggested prompt: ${suggestion}`}
                                    className="px-2 py-1.5 border-l border-slate-800 text-[11px] text-slate-500 hover:text-indigo-300 hover:bg-slate-800/70 transition-colors"
                                  >
                                    ✎
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                </div>
              )}
            </div>
          ))}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Input dock */}
      <div className="border-t border-slate-800/80 bg-slate-950/90 backdrop-blur-xl px-4 sm:px-6 py-3.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="max-w-3xl mx-auto"
        >
          <div className="flex gap-2 items-end rounded-2xl bg-slate-900/90 border border-slate-800 focus-within:border-indigo-500/70 focus-within:ring-2 focus-within:ring-indigo-500/20 p-2 transition-all shadow-inner">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                mode === "general"
                  ? "Ask anything (coding, writing, brainstorming, general Q&A)…"
                  : scopeSelection.startsWith("file:")
                  ? `Ask a question about "${scopeSelection.slice(5)}"…`
                  : scopeSelection.startsWith("folder:")
                  ? `Ask a question in folder "${scopeSelection.slice(7)}"…`
                  : documents.length > 0
                  ? "Ask a question across your uploaded documents…"
                  : "Upload a document or URL in the sidebar, then ask a question…"
              }
              disabled={loading}
              rows={1}
              aria-label="Question input"
              className="flex-1 resize-none bg-transparent text-slate-100 text-sm px-2.5 py-1.5 placeholder-slate-500 focus:outline-none disabled:opacity-50 max-h-40 overflow-y-auto"
              style={{ lineHeight: "1.5" }}
            />

            {speechSupported && (
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                disabled={loading}
                title={listening ? "Stop voice input" : "Dictate question"}
                aria-label={listening ? "Stop voice input" : "Dictate question"}
                className={`flex-shrink-0 p-2 rounded-xl transition-colors ${
                  listening
                    ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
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
                    d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"
                  />
                </svg>
              </button>
            )}

            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send question"
              className={`flex-shrink-0 text-white rounded-xl px-3.5 py-2 text-sm font-medium transition-all shadow-sm flex items-center gap-1.5 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed ${
                mode === "general"
                  ? "bg-gradient-to-r from-cyan-600 to-sky-500 hover:from-cyan-500 hover:to-sky-400"
                  : "bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400"
              }`}
            >
              <span className="hidden sm:inline text-xs font-semibold">Send</span>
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
                  d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5"
                />
              </svg>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5 px-1">
            <span>Enter to send · Shift+Enter for new line</span>
            <span className="hidden sm:inline">
              {mode === "rag" ? "Grounded RAG" : "General Chat"} ·{" "}
              <span className="text-slate-400 capitalize">{provider}</span>
            </span>
          </div>
        </form>
      </div>
    </div>
  );
};
