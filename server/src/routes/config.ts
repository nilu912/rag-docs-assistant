import { Router, type Request, type Response } from "express";
import {
  getActiveProviderName,
  setActiveProvider,
  AVAILABLE_PROVIDERS,
} from "../providers/providerFactory";
import type { ConfigResponse, ConfigUpdateRequest } from "../types";
import type { LLMProviderName } from "../types";

const router = Router();

// ─── GET /api/config ──────────────────────────────────────────────────────────

router.get("/", (_req: Request, res: Response): void => {
  const response: ConfigResponse = {
    provider: getActiveProviderName(),
    availableProviders: AVAILABLE_PROVIDERS,
  };
  res.json(response);
});

// ─── POST /api/config ─────────────────────────────────────────────────────────

router.post("/", (req: Request, res: Response): void => {
  const { provider } = req.body as Partial<ConfigUpdateRequest>;

  if (!provider) {
    res.status(400).json({ error: "provider field is required." });
    return;
  }

  if (!(AVAILABLE_PROVIDERS as string[]).includes(provider)) {
    res.status(400).json({
      error: `Invalid provider "${provider}". Must be one of: ${AVAILABLE_PROVIDERS.join(", ")}.`,
    });
    return;
  }

  try {
    setActiveProvider(provider as LLMProviderName);
    const response: ConfigResponse = {
      provider: getActiveProviderName(),
      availableProviders: AVAILABLE_PROVIDERS,
    };
    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to switch provider.";
    res.status(500).json({ error: message });
  }
});

export default router;
