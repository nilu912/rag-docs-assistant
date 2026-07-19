import type { LLMProvider } from "./LLMProvider";

interface OllamaEmbedResponse {
  embedding: number[];
}

interface OllamaGenerateResponse {
  response: string;
  done: boolean;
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
    this.chatModel = process.env.OLLAMA_CHAT_MODEL ?? "llama3.1";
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
}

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

ANSWER:`;
}
