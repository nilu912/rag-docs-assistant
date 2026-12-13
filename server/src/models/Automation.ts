import mongoose, { type Document, type Model, Schema } from "mongoose";
import type { AutomationScope, AutomationTrigger } from "../types";

export interface IAutomation extends Document {
  ownerId: mongoose.Types.ObjectId | null;
  name: string;
  description: string;
  prompt: string;
  scope: AutomationScope;
  trigger: AutomationTrigger;
  intervalMinutes: number | null;
  enabled: boolean;
  targetFile: string | null;
  targetFolder: string | null;
  lastRunAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AutomationSchema = new Schema<IAutomation>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    prompt: { type: String, required: true, trim: true },
    scope: { type: String, enum: ["rag", "general"], default: "rag" },
    trigger: {
      type: String,
      enum: ["manual", "on_upload", "schedule"],
      default: "manual",
    },
    intervalMinutes: { type: Number, default: null },
    enabled: { type: Boolean, default: true },
    targetFile: { type: String, default: null },
    targetFolder: { type: String, default: null },
    lastRunAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "automations" }
);

export const Automation: Model<IAutomation> = mongoose.model<IAutomation>(
  "Automation",
  AutomationSchema
);
