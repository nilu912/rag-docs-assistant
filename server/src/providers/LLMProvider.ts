import type { ChatHistoryItem } from "../types";

/**
 * Common contract every LLM provider must implement.
 * Adding a new provider (Anthropic, Gemini, etc.) only requires implementing
 * this interface — no changes needed in routes or business logic.
 */
export interface LLMProvider {
  /**
   * Generate a vector embedding for the given text.
   * Returned array length depends on the model but must be consistent
   * within a single provider/model combination.
   */
  generateEmbedding(text: string): Promise<number[]>;

  /**
   * Generate a completion answer given a prompt and retrieved context chunks.
   * @param prompt   - The user's question / instruction
   * @param context  - Array of relevant text chunks retrieved from the vector store
   */
  generateCompletion(prompt: string, context: string[]): Promise<string>;

  /**
   * Generate a general-purpose conversational completion without document
   * retrieval constraints.
   * @param prompt   - The user's latest prompt
   * @param history  - Optional prior turns in the conversation
   */
  generateGeneralCompletion(
    prompt: string,
    history?: ChatHistoryItem[]
  ): Promise<string>;

  /**
   * Streaming variant of generateCompletion; invokes `onToken` for each
   * incremental text chunk and resolves to the full trimmed text.
   */
  generateCompletionStream(
    prompt: string,
    context: string[],
    onToken: (token: string) => void
  ): Promise<string>;

  /**
   * Streaming variant of generateGeneralCompletion; invokes `onToken` for each
   * incremental text chunk and resolves to the full trimmed text.
   */
  generateGeneralCompletionStream(
    prompt: string,
    history: ChatHistoryItem[],
    onToken: (token: string) => void
  ): Promise<string>;

  /** Human-readable name for logging / UI display */
  readonly name: string;
}
