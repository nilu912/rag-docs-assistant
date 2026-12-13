import { Router, type Request, type Response } from "express";
import { Automation } from "../models/Automation";
import { AutomationRun } from "../models/AutomationRun";
import { buildOwnerFilter, getOwnerObjectId } from "../middleware/auth";
import { executeAutomation } from "../services/automationRunner";
import type {
  AutomationListResponse,
  CreateAutomationRequest,
  RunAutomationResponse,
  UpdateAutomationRequest,
} from "../types";

const router = Router();

// ─── GET /api/automations ─────────────────────────────────────────────────────

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const ownerFilter = buildOwnerFilter(ownerId);

  try {
    const [automations, runs] = await Promise.all([
      Automation.find(ownerFilter).sort({ createdAt: -1 }).lean(),
      AutomationRun.find(ownerFilter).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    const response: AutomationListResponse = {
      automations: automations.map((a) => ({
        ...a,
        _id: String(a._id),
        lastRunAt: a.lastRunAt ? a.lastRunAt.toISOString() : null,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
      })),
      runs: runs.map((r) => ({
        ...r,
        _id: String(r._id),
        automationId: String(r.automationId),
        createdAt: r.createdAt.toISOString(),
      })),
    };

    res.json(response);
  } catch (err) {
    console.error("[automations] List error:", err);
    res.status(500).json({ error: "Failed to fetch automations." });
  }
});

// ─── POST /api/automations ────────────────────────────────────────────────────

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  const {
    name,
    description = "",
    prompt,
    scope = "rag",
    trigger = "manual",
    intervalMinutes = null,
    enabled = true,
    targetFile = null,
    targetFolder = null,
  } = req.body as Partial<CreateAutomationRequest>;

  if (!name?.trim() || !prompt?.trim()) {
    res.status(400).json({ error: "Both name and prompt are required." });
    return;
  }

  if (trigger === "schedule" && (!intervalMinutes || intervalMinutes < 1)) {
    res
      .status(400)
      .json({ error: "Scheduled automations require intervalMinutes >= 1." });
    return;
  }

  try {
    const created = await Automation.create({
      ownerId,
      name: name.trim(),
      description: description.trim(),
      prompt: prompt.trim(),
      scope: scope === "general" ? "general" : "rag",
      trigger,
      intervalMinutes: trigger === "schedule" ? Number(intervalMinutes) : null,
      enabled: Boolean(enabled),
      targetFile: targetFile?.trim() ? targetFile.trim() : null,
      targetFolder: targetFolder?.trim() ? targetFolder.trim() : null,
    });

    res.status(201).json({
      ...created.toObject(),
      _id: String(created._id),
      lastRunAt: created.lastRunAt ? created.lastRunAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    });
  } catch (err) {
    console.error("[automations] Create error:", err);
    res.status(500).json({ error: "Failed to create automation." });
  }
});

// ─── PATCH /api/automations/:id ───────────────────────────────────────────────

router.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const ownerId = getOwnerObjectId(req);
  const body = req.body as Partial<UpdateAutomationRequest>;

  try {
    const automation = await Automation.findOne({
      _id: id,
      ...buildOwnerFilter(ownerId),
    });
    if (!automation) {
      res.status(404).json({ error: "Automation not found." });
      return;
    }

    if (typeof body.name === "string" && body.name.trim()) {
      automation.name = body.name.trim();
    }
    if (typeof body.description === "string") {
      automation.description = body.description.trim();
    }
    if (typeof body.prompt === "string" && body.prompt.trim()) {
      automation.prompt = body.prompt.trim();
    }
    if (body.scope === "rag" || body.scope === "general") {
      automation.scope = body.scope;
    }
    if (
      body.trigger === "manual" ||
      body.trigger === "on_upload" ||
      body.trigger === "schedule"
    ) {
      automation.trigger = body.trigger;
    }
    if (body.intervalMinutes !== undefined) {
      automation.intervalMinutes =
        automation.trigger === "schedule" && body.intervalMinutes
          ? Math.max(1, Number(body.intervalMinutes))
          : null;
    }
    if (typeof body.enabled === "boolean") {
      automation.enabled = body.enabled;
    }
    if (body.targetFile !== undefined) {
      automation.targetFile = body.targetFile?.trim()
        ? body.targetFile.trim()
        : null;
    }
    if (body.targetFolder !== undefined) {
      automation.targetFolder = body.targetFolder?.trim()
        ? body.targetFolder.trim()
        : null;
    }

    await automation.save();

    res.json({
      ...automation.toObject(),
      _id: String(automation._id),
      lastRunAt: automation.lastRunAt ? automation.lastRunAt.toISOString() : null,
      createdAt: automation.createdAt.toISOString(),
      updatedAt: automation.updatedAt.toISOString(),
    });
  } catch (err) {
    console.error("[automations] Update error:", err);
    res.status(500).json({ error: "Failed to update automation." });
  }
});

// ─── POST /api/automations/:id/run ────────────────────────────────────────────

router.post("/:id/run", async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const ownerId = getOwnerObjectId(req);
  const { targetFile } = (req.body ?? {}) as { targetFile?: string | null };

  try {
    const automation = await Automation.findOne({
      _id: id,
      ...buildOwnerFilter(ownerId),
    });
    if (!automation) {
      res.status(404).json({ error: "Automation not found." });
      return;
    }

    const run = await executeAutomation(
      automation,
      "manual",
      targetFile !== undefined ? targetFile : undefined
    );

    const response: RunAutomationResponse = {
      run: {
        ...run.toObject(),
        _id: String(run._id),
        automationId: String(run.automationId),
        createdAt: run.createdAt.toISOString(),
      },
    };
    res.json(response);
  } catch (err) {
    console.error("[automations] Run error:", err);
    res.status(500).json({ error: "Failed to run automation." });
  }
});

// ─── DELETE /api/automations/runs/clear ───────────────────────────────────────

router.delete("/runs/clear", async (req: Request, res: Response): Promise<void> => {
  const ownerId = getOwnerObjectId(req);
  try {
    const result = await AutomationRun.deleteMany(buildOwnerFilter(ownerId));
    res.json({ deletedCount: result.deletedCount });
  } catch (err) {
    console.error("[automations] Clear runs error:", err);
    res.status(500).json({ error: "Failed to clear automation runs." });
  }
});

// ─── DELETE /api/automations/:id ──────────────────────────────────────────────

router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const ownerId = getOwnerObjectId(req);
  try {
    const deleted = await Automation.findOneAndDelete({
      _id: id,
      ...buildOwnerFilter(ownerId),
    });
    if (!deleted) {
      res.status(404).json({ error: "Automation not found." });
      return;
    }
    await AutomationRun.deleteMany({
      automationId: id,
      ...buildOwnerFilter(ownerId),
    });
    res.json({ message: `Deleted automation "${deleted.name}".` });
  } catch (err) {
    console.error("[automations] Delete error:", err);
    res.status(500).json({ error: "Failed to delete automation." });
  }
});

export default router;
