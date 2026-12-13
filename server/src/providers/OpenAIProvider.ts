import OpenAI from "openai";
import type { LLMProvider } from "./LLMProvider";
import type { ChatHistoryItem } from "../types";

/**
 * OpenAI cloud provider.
 * Uses text-embedding-3-small for embeddings and gpt-4o-mini for completions
 * by default — both configurable via environment variables.
 */
export class OpenAIProvider implements LLMProvider {
  readonly name = "openai";

  private readonly client: OpenAI;
  private readonly chatModel: string;
  private readonly embedModel: string;

  constructor() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error(
        "OPENAI_API_KEY is not set. Add it to your .env file to use the OpenAI provider."
      );
    }
    this.client = new OpenAI({ apiKey });
    this.chatModel = process.env.OPENAI_CHAT_MODEL ?? "gpt-4o-mini";
    this.embedModel = process.env.OPENAI_EMBED_MODEL ?? "text-embedding-3-small";
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const response = await this.client.embeddings.create({
      model: this.embedModel,
      input: text,
    });
    return response.data[0].embedding;
  }

  async generateCompletion(prompt: string, context: string[]): Promise<string> {
    const contextBlock = context
      .map((chunk, i) => `[${i + 1}] ${chunk}`)
      .join("\n\n");

    const systemMessage = `You are a helpful assistant that answers questions strictly based on the provided document context.
- Answer only using information from the context.
- If the context does not contain enough information, say exactly: "I don't have enough information in the uploaded documents to answer that."
- Be concise and factual. Do not make up information.
- When presenting comparisons or numeric data, use Markdown tables or a fenced \`\`\`chart JSON block ({"type":"bar"|"line"|"pie","title":"...","labels":[...],"datasets":[{"label":"...","values":[...]}]}) or \`\`\`kpi JSON block ([{"label":"...","value":"...","delta":"..."}]).`;

    const userMessage = `CONTEXT:\n${contextBlock}\n\nQUESTION: ${prompt}`;

    const response = await this.client.chat.completions.create({
      model: this.chatModel,
      messages: [
        { role: "system", content: systemMessage },
        { role: "user", content: userMessage },
      ],
      temperature: 0.2,
    });

    return response.choices[0]?.message?.content?.trim() ?? "";
  }

  async generateGeneralCompletion(
    prompt: string,
    history: ChatHistoryItem[] = []
  ): Promise<string> {
    const recentHistory = history.slice(-12);

    const response = await this.client.chat.completions.create({
      model: this.chatModel,
      messages: [
        {
          role: "system",
          content:
            'You are a knowledgeable, helpful AI assistant. Provide clear, accurate, and well-structured responses. Use Markdown tables for tabular data, and when asked for charts/graphs/metrics, include a fenced ```chart JSON block ({"type":"bar"|"line"|"pie","title":"...","labels":[...],"datasets":[{"label":"...","values":[...]}]}) or ```kpi JSON array.',
        },
        ...recentHistory.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
        { role: "user", content: prompt },
      ],
      temperature: 0.5,
    });

    return response.choices[0]?.message?.content?.trim() ?? "";
  }

  async generateCompletionStream(
    prompt: string,
    context: string[],
    onToken: (token: string) => void
  ): Promise<string> {
    const contextBlock = context
      .map((chunk, i) => `[${i + 1}] ${chunk}`)
      .join("\n\n");

    const systemMessage = `You are a helpful assistant that answers questions strictly based on the provided document context.
- Answer only using information from the context.
- If the context does not contain enough information, say exactly: "I don't have enough information in the uploaded documents to answer that."
- Be concise and factual. Do not make up information.
- When presenting comparisons or numeric data, use Markdown tables or a fenced \`\`\`chart JSON block ({"type":"bar"|"line"|"pie","title":"...","labels":[...],"datasets":[{"label":"...","values":[...]}]}) or \`\`\`kpi JSON block ([{"label":"...","value":"...","delta":"..."}]).`;

    const userMessage = `CONTEXT:\n${contextBlock}\n\nQUESTION: ${prompt}`;

    const stream = await this.client.chat.completions.create({
      model: this.chatModel,
      messages: [
        { role: "system", content: systemMessage },
        { role: "user", content: userMessage },
      ],
      temperature: 0.2,
      stream: true,
    });

    let full = "";
    for await (const part of stream) {
      const delta = part.choices[0]?.delta?.content ?? "";
      if (delta) {
        full += delta;
        onToken(delta);
      }
    }
    return full.trim();
  }

  async generateGeneralCompletionStream(
    prompt: string,
    history: ChatHistoryItem[],
    onToken: (token: string) => void
  ): Promise<string> {
    const recentHistory = history.slice(-12);

    const stream = await this.client.chat.completions.create({
      model: this.chatModel,
      messages: [
        {
          role: "system",
          content:
            'You are a knowledgeable, helpful AI assistant. Provide clear, accurate, and well-structured responses. Use Markdown tables for tabular data, and when asked for charts/graphs/metrics, include a fenced ```chart JSON block ({"type":"bar"|"line"|"pie","title":"...","labels":[...],"datasets":[{"label":"...","values":[...]}]}) or ```kpi JSON array.',
        },
        ...recentHistory.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
        { role: "user", content: prompt },
      ],
      temperature: 0.5,
      stream: true,
    });

    let full = "";
    for await (const part of stream) {
      const delta = part.choices[0]?.delta?.content ?? "";
      if (delta) {
        full += delta;
        onToken(delta);
      }
    }
    return full.trim();
  }
}
