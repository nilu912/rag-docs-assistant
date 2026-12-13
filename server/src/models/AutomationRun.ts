import mongoose, { type Document, type Model, Schema } from "mongoose";
import type { AutomationRunStatus, SourceReference } from "../types";

export interface IAutomationRun extends Document {
  ownerId: mongoose.Types.ObjectId | null;
  automationId: mongoose.Types.ObjectId;
  automationName: string;
  status: AutomationRunStatus;
  triggeredBy: "manual" | "upload" | "schedule";
  targetFile: string | null;
  output?: string;
  error?: string;
  sources: SourceReference[];
  durationMs?: number;
  createdAt: Date;
}

const SourceRefSchema = new Schema<SourceReference>(
  {
    sourceFile: { type: String, required: true },
    chunkIndex: { type: Number, required: true },
    similarityScore: { type: Number, required: true },
    text: { type: String, required: true },
  },
  { _id: false }
);

const AutomationRunSchema = new Schema<IAutomationRun>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    automationId: {
      type: Schema.Types.ObjectId,
      ref: "Automation",
      required: true,
      index: true,
    },
    automationName: { type: String, required: true },
    status: {
      type: String,
      enum: ["running", "completed", "failed"],
      default: "running",
    },
    triggeredBy: {
      type: String,
      enum: ["manual", "upload", "schedule"],
      required: true,
    },
    targetFile: { type: String, default: null },
    output: { type: String },
    error: { type: String },
    sources: { type: [SourceRefSchema], default: [] },
    durationMs: { type: Number },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "automation_runs" }
);

AutomationRunSchema.index({ createdAt: -1 });

export const AutomationRun: Model<IAutomationRun> = mongoose.model<IAutomationRun>(
  "AutomationRun",
  AutomationRunSchema
);
