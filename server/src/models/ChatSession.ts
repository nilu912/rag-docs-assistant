import mongoose, { type Document, type Model, Schema } from "mongoose";
import type { ChatMessageRecord, ChatMode, SourceReference } from "../types";

export interface IChatSession extends Document {
  ownerId: mongoose.Types.ObjectId | null;
  title: string;
  mode: ChatMode;
  messages: ChatMessageRecord[];
  createdAt: Date;
  updatedAt: Date;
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

const ChatMessageSchema = new Schema<ChatMessageRecord>(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    timestamp: { type: String, required: true },
    provider: { type: String, enum: ["ollama", "openai"] },
    sources: { type: [SourceRefSchema], default: undefined },
    suggestions: { type: [String], default: undefined },
    error: { type: Boolean },
  },
  { _id: false }
);

const ChatSessionSchema = new Schema<IChatSession>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    title: { type: String, required: true, trim: true },
    mode: { type: String, enum: ["rag", "general"], default: "rag", index: true },
    messages: { type: [ChatMessageSchema], default: [] },
  },
  { timestamps: true, collection: "chat_sessions" }
);

ChatSessionSchema.index({ ownerId: 1, updatedAt: -1 });

export const ChatSession: Model<IChatSession> = mongoose.model<IChatSession>(
  "ChatSession",
  ChatSessionSchema
);
