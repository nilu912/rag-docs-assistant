import type { LLMProvider } from "./LLMProvider";
import type { ChatHistoryItem } from "../types";

interface OllamaEmbedResponse {
  embedding: number[];
}

interface OllamaGenerateResponse {
  response: string;
  done: boolean;
}

interface OllamaChatResponse {
  message?: {
    role: string;
    content: string;
  };
}

/**
 * Ollama local provider.
 * Uses a separate embedding model (e.g. nomic-embed-text) and a chat/generation
 * model (e.g. llama3.1:8b) — Ollama exposes both via the same HTTP API.
 */
export class OllamaProvider implements LLMProvider {
  readonly name = "ollama";

  private readonly baseUrl: string;
  private readonly chatModel: string;
  private readonly embedModel: string;

  constructor() {
    this.baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
    this.chatModel = process.env.OLLAMA_CHAT_MODEL ?? "qwen2.5:7b";
    this.embedModel = process.env.OLLAMA_EMBED_MODEL ?? "nomic-embed-text";
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const url = `${this.baseUrl}/api/embeddings`;

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.embedModel, prompt: text }),
      });
    } catch (err) {
      throw new Error(
        `Ollama is not reachable at ${this.baseUrl}. Make sure "ollama serve" is running. (${String(err)})`
      );
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama embeddings error ${res.status}: ${body}`);
    }

    const data = (await res.json()) as OllamaEmbedResponse;
    return data.embedding;
  }

  async generateCompletion(prompt: string, context: string[]): Promise<string> {
    const url = `${this.baseUrl}/api/generate`;

    const fullPrompt = buildRAGPrompt(prompt, context);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          prompt: fullPrompt,
          stream: false,
        }),
      });
    } catch (err) {
      throw new Error(
        `Ollama is not reachable at ${this.baseUrl}. Make sure "ollama serve" is running. (${String(err)})`
      );
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama generate error ${res.status}: ${body}`);
    }

    const data = (await res.json()) as OllamaGenerateResponse;
    return data.response.trim();
  }

  async generateGeneralCompletion(
    prompt: string,
    history: ChatHistoryItem[] = []
  ): Promise<string> {
    const systemPrompt = GENERAL_SYSTEM_PROMPT;

    const recentHistory = history.slice(-12);
    const messages = [
      { role: "system", content: systemPrompt },
      ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: prompt },
    ];

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          messages,
          stream: false,
        }),
      });
    } catch (err) {
      throw new Error(
        `Ollama is not reachable at ${this.baseUrl}. Make sure "ollama serve" is running. (${String(err)})`
      );
    }

    if (res.status === 404) {
      // Fallback for older Ollama servers that only expose /api/generate
      const transcript = [
        systemPrompt,
        ...recentHistory.map(
          (m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`
        ),
        `User: ${prompt}`,
        "Assistant:",
      ].join("\n\n");

      const genRes = await fetch(`${this.baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          prompt: transcript,
          stream: false,
        }),
      });
      if (!genRes.ok) {
        const body = await genRes.text();
        throw new Error(`Ollama generate error ${genRes.status}: ${body}`);
      }
      const genData = (await genRes.json()) as OllamaGenerateResponse;
      return genData.response.trim();
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama chat error ${res.status}: ${body}`);
    }

    const data = (await res.json()) as OllamaChatResponse;
    return data.message?.content?.trim() ?? "";
  }

  async generateCompletionStream(
    prompt: string,
    context: string[],
    onToken: (token: string) => void
  ): Promise<string> {
    const url = `${this.baseUrl}/api/generate`;
    const fullPrompt = buildRAGPrompt(prompt, context);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          prompt: fullPrompt,
          stream: true,
        }),
      });
    } catch (err) {
      throw new Error(
        `Ollama is not reachable at ${this.baseUrl}. Make sure "ollama serve" is running. (${String(err)})`
      );
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama generate stream error ${res.status}: ${body}`);
    }

    return readOllamaNdjsonStream(res, "generate", onToken);
  }

  async generateGeneralCompletionStream(
    prompt: string,
    history: ChatHistoryItem[],
    onToken: (token: string) => void
  ): Promise<string> {
    const systemPrompt = GENERAL_SYSTEM_PROMPT;

    const recentHistory = history.slice(-12);
    const messages = [
      { role: "system", content: systemPrompt },
      ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: prompt },
    ];

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          messages,
          stream: true,
        }),
      });
    } catch (err) {
      throw new Error(
        `Ollama is not reachable at ${this.baseUrl}. Make sure "ollama serve" is running. (${String(err)})`
      );
    }

    if (res.status === 404) {
      const transcript = [
        systemPrompt,
        ...recentHistory.map(
          (m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`
        ),
        `User: ${prompt}`,
        "Assistant:",
      ].join("\n\n");

      const genRes = await fetch(`${this.baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.chatModel,
          prompt: transcript,
          stream: true,
        }),
      });
      if (!genRes.ok) {
        const body = await genRes.text();
        throw new Error(`Ollama generate stream error ${genRes.status}: ${body}`);
      }
      return readOllamaNdjsonStream(genRes, "generate", onToken);
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama chat stream error ${res.status}: ${body}`);
    }

    return readOllamaNdjsonStream(res, "chat", onToken);
  }
}

async function readOllamaNdjsonStream(
  res: Response,
  mode: "generate" | "chat",
  onToken: (token: string) => void
): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";

  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nlIdx: number;
    while ((nlIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;

      try {
        const parsed = JSON.parse(line) as {
          response?: string;
          message?: { content?: string };
        };
        const delta =
          mode === "generate" ? parsed.response : parsed.message?.content;
        if (delta) {
          fullText += delta;
          onToken(delta);
        }
      } catch {
        // Skip malformed partial line
      }
    }
  }

  if (buffer.trim()) {
    try {
      const parsed = JSON.parse(buffer.trim()) as {
        response?: string;
        message?: { content?: string };
      };
      const delta =
        mode === "generate" ? parsed.response : parsed.message?.content;
      if (delta) {
        fullText += delta;
        onToken(delta);
      }
    } catch {
      // ignore trailing incomplete JSON
    }
  }

  return fullText.trim();
}

const VISUAL_FORMAT_HINT = `When presenting structured comparisons, schedules, or numeric data:
- Prefer clean Markdown tables (| Col | Col |) for tabular data.
- If the user asks for a chart, graph, breakdown, or trend visualization, include a fenced \`\`\`chart JSON block in this exact format:
\`\`\`chart
{"type":"bar","title":"Title","labels":["A","B"],"datasets":[{"label":"Series","values":[10,20]}]}
\`\`\`
  Supported chart types: "bar", "line", "pie".
- If summarizing key numeric metrics, you may include a \`\`\`kpi JSON array: [{"label":"Metric","value":"42","delta":"+5%"}].`;

const GENERAL_SYSTEM_PROMPT = `You are a knowledgeable, helpful AI assistant. Provide clear, accurate, and well-structured responses.
${VISUAL_FORMAT_HINT}`;

function buildRAGPrompt(question: string, context: string[]): string {
  const contextBlock = context
    .map((chunk, i) => `[${i + 1}] ${chunk}`)
    .join("\n\n");

  return `You are a helpful assistant that answers questions strictly based on the provided document context.

CONTEXT:
${contextBlock}

QUESTION: ${question}

INSTRUCTIONS:
- Answer only using information from the context above.
- If the context does not contain enough information to answer the question, say exactly: "I don't have enough information in the uploaded documents to answer that."
- Be concise and factual.
- Do not make up information.
- ${VISUAL_FORMAT_HINT}

ANSWER:`;
}
