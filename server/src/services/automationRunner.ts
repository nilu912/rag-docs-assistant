import mongoose from "mongoose";
import { Automation, type IAutomation } from "../models/Automation";
import { AutomationRun, type IAutomationRun } from "../models/AutomationRun";
import { buildFolderFilter, buildOwnerFilter } from "../middleware/auth";
import { getActiveProvider } from "../providers/providerFactory";
import { searchSimilarChunks, toSourceReferences } from "./vectorSearch";
import type { SourceReference } from "../types";

const DEFAULT_AUTOMATIONS = [
  {
    name: "Executive Summary on Upload",
    description:
      "Automatically summarizes newly uploaded documents into key takeaways and main themes.",
    prompt:
      "Create a crisp executive summary of the document with: 1) One-sentence overview, 2) Top 5 key takeaways as bullets, 3) Any notable names, dates, or numbers.",
    scope: "rag" as const,
    trigger: "on_upload" as const,
    intervalMinutes: null,
    enabled: false,
    targetFile: null,
  },
  {
    name: "Action Items & Requirements Extractor",
    description:
      "Extracts concrete action items, eligibility criteria, deadlines, and technical requirements.",
    prompt:
      "Extract all actionable tasks, requirements, qualifications, and deadlines from the document context as a clear checklist.",
    scope: "rag" as const,
    trigger: "manual" as const,
    intervalMinutes: null,
    enabled: true,
    targetFile: null,
  },
  {
    name: "Knowledge Base Study Q&A",
    description:
      "Generates 5 insightful review questions and grounded answers from your uploaded documents.",
    prompt:
      "Generate 5 important study or interview questions along with concise answers based strictly on the document content.",
    scope: "rag" as const,
    trigger: "manual" as const,
    intervalMinutes: null,
    enabled: true,
    targetFile: null,
  },
];

let schedulerHandle: NodeJS.Timeout | null = null;
const activeScheduleRuns = new Set<string>();

/**
 * Seeds starter automation recipes for an owner (null = public local space)
 * if they do not have any automations yet.
 */
export async function seedDefaultAutomationsForOwner(
  ownerId: mongoose.Types.ObjectId | null
): Promise<void> {
  const count = await Automation.countDocuments(buildOwnerFilter(ownerId));
  if (count > 0) return;

  await Automation.insertMany(
    DEFAULT_AUTOMATIONS.map((a) => ({
      ...a,
      ownerId,
    }))
  );
  console.log(
    `[automations] Seeded starter automation workflows for ${
      ownerId ? String(ownerId) : "public"
    }`
  );
}

/** Backwards-compatible startup seed for the public/local workspace. */
export async function seedDefaultAutomationsIfEmpty(): Promise<void> {
  await seedDefaultAutomationsForOwner(null);
}

/**
 * Executes a single automation workflow and persists its run record in MongoDB.
 */
export async function executeAutomation(
  automation: IAutomation,
  triggeredBy: "manual" | "upload" | "schedule",
  overrideTargetFile?: string | null
): Promise<IAutomationRun> {
  const startedAt = Date.now();
  const ownerId = automation.ownerId ?? null;
  const effectiveTarget =
    overrideTargetFile !== undefined ? overrideTargetFile : automation.targetFile;
  const effectiveFolder =
    !effectiveTarget && automation.targetFolder ? automation.targetFolder : null;

  const run = await AutomationRun.create({
    ownerId,
    automationId: automation._id,
    automationName: automation.name,
    status: "running",
    triggeredBy,
    targetFile: effectiveTarget ?? null,
    sources: [],
  });

  try {
    const provider = getActiveProvider();
    let output = "";
    let sources: SourceReference[] = [];

    if (automation.scope === "general") {
      output = await provider.generateGeneralCompletion(automation.prompt);
    } else {
      const filter: Record<string, unknown> = {
        ...buildOwnerFilter(ownerId),
        ...(effectiveTarget ? { sourceFile: effectiveTarget } : {}),
        ...(effectiveFolder ? buildFolderFilter(effectiveFolder) : {}),
      };
      const chunkCount = await mongoose.connection
        .collection("chunks")
        .countDocuments(filter);

      if (chunkCount === 0) {
        throw new Error(
          effectiveTarget
            ? `No indexed chunks found for "${effectiveTarget}".`
            : effectiveFolder
            ? `No indexed documents found in folder "${effectiveFolder}".`
            : "No uploaded documents found to analyze."
        );
      }

      const queryEmbedding = await provider.generateEmbedding(automation.prompt);
      const rawResults = await searchSimilarChunks(
        queryEmbedding,
        6,
        effectiveTarget ?? undefined,
        ownerId,
        effectiveFolder ?? undefined
      );

      if (rawResults.length === 0) {
        throw new Error(
          "No matching document chunks were found for the active embedding model."
        );
      }

      const contextTexts = rawResults.map((r) => r.text);
      output = await provider.generateCompletion(automation.prompt, contextTexts);
      sources = toSourceReferences(rawResults);
    }

    const durationMs = Date.now() - startedAt;
    run.status = "completed";
    run.output = output;
    run.sources = sources;
    run.durationMs = durationMs;
    await run.save();

    automation.lastRunAt = new Date();
    await automation.save();

    return run;
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    run.status = "failed";
    run.error = err instanceof Error ? err.message : "Automation execution failed.";
    run.durationMs = durationMs;
    await run.save();

    return run;
  }
}

/**
 * Fires enabled `on_upload` automations belonging to `ownerId` asynchronously.
 */
export function triggerUploadAutomations(
  sourceFile: string,
  ownerId: mongoose.Types.ObjectId | null = null
): void {
  void (async () => {
    try {
      const automations = await Automation.find({
        ...buildOwnerFilter(ownerId),
        enabled: true,
        trigger: "on_upload",
      });

      for (const automation of automations) {
        if (automation.targetFile && automation.targetFile !== sourceFile) {
          continue;
        }
        await executeAutomation(automation, "upload", sourceFile);
      }
    } catch (err) {
      console.error("[automations] Upload trigger error:", err);
    }
  })();
}

/**
 * Starts the lightweight interval scheduler for `schedule` automations.
 */
export function startAutomationScheduler(): void {
  if (schedulerHandle) return;

  schedulerHandle = setInterval(() => {
    void checkScheduledAutomations();
  }, 60_000);
}

async function checkScheduledAutomations(): Promise<void> {
  try {
    const dueCandidates = await Automation.find({
      enabled: true,
      trigger: "schedule",
      intervalMinutes: { $gte: 1 },
    });

    const now = Date.now();
    for (const automation of dueCandidates) {
      const id = String(automation._id);
      if (activeScheduleRuns.has(id)) continue;

      const intervalMs = (automation.intervalMinutes ?? 60) * 60_000;
      const lastRunMs = automation.lastRunAt ? automation.lastRunAt.getTime() : 0;

      if (now - lastRunMs >= intervalMs) {
        activeScheduleRuns.add(id);
        executeAutomation(automation, "schedule")
          .catch((err) => {
            console.error(
              `[automations] Scheduled run failed for ${automation.name}:`,
              err
            );
          })
          .finally(() => {
            activeScheduleRuns.delete(id);
          });
      }
    }
  } catch (err) {
    console.error("[automations] Scheduler tick error:", err);
  }
}
