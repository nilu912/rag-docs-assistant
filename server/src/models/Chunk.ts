import mongoose, { type Document, type Model, Schema } from "mongoose";

export interface IChunk extends Document {
  text: string;
  embedding: number[];
  sourceFile: string;
  chunkIndex: number;
  folder: string;
  tags: string[];
  sourceUrl: string | null;
  ownerId: mongoose.Types.ObjectId | null;
  uploadedAt: Date;
}

const ChunkSchema = new Schema<IChunk>(
  {
    text: { type: String, required: true },
    // Store as a flat array of numbers — this is the field targeted by the
    // MongoDB Atlas Vector Search index named "embedding_index"
    embedding: { type: [Number], required: true },
    sourceFile: { type: String, required: true, index: true },
    chunkIndex: { type: Number, required: true },
    folder: { type: String, default: "General", trim: true, index: true },
    tags: { type: [String], default: [] },
    sourceUrl: { type: String, default: null },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { collection: "chunks" }
);

// Compound index for fast per-owner folder and document chunk queries
ChunkSchema.index({ ownerId: 1, folder: 1, sourceFile: 1, chunkIndex: 1 });

export const Chunk: Model<IChunk> = mongoose.model<IChunk>("Chunk", ChunkSchema);
