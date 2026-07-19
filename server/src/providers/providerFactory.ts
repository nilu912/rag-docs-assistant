import type { LLMProvider } from "./LLMProvider";
import { OllamaProvider } from "./OllamaProvider";
import { OpenAIProvider } from "./OpenAIProvider";
import type { LLMProviderName } from "../types";

// Runtime-mutable active provider name (can be changed via /api/config)
let activeProviderName: LLMProviderName =
  (process.env.LLM_PROVIDER as LLMProviderName) ?? "ollama";

// Cached provider instances — lazily created, cleared on provider switch
const providerCache = new Map<LLMProviderName, LLMProvider>();

/**
 * Returns the currently active LLMProvider instance.
 * Instances are cached so we don't reconstruct clients on every request.
 */
export function getActiveProvider(): LLMProvider {
  if (!providerCache.has(activeProviderName)) {
    providerCache.set(activeProviderName, createProvider(activeProviderName));
  }
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return providerCache.get(activeProviderName)!;
}

/** Returns the name of the currently active provider. */
export function getActiveProviderName(): LLMProviderName {
  return activeProviderName;
}

/**
 * Switch the active provider at runtime.
 * Clears the cached instance so it's re-created with current env values.
 */
export function setActiveProvider(name: LLMProviderName): void {
  activeProviderName = name;
  // Evict cache so next call re-constructs with fresh config
  providerCache.delete(name);
}

export const AVAILABLE_PROVIDERS: LLMProviderName[] = ["ollama", "openai"];

function createProvider(name: LLMProviderName): LLMProvider {
  switch (name) {
    case "ollama":
      return new OllamaProvider();
    case "openai":
      return new OpenAIProvider();
    default: {
      const _exhaustive: never = name;
      throw new Error(`Unknown LLM provider: ${String(_exhaustive)}`);
    }
  }
}
