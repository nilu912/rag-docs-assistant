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

  /** Human-readable name for logging / UI display */
  readonly name: string;
}
