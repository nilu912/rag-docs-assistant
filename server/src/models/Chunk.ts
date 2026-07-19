import mongoose, { type Document, type Model, Schema } from "mongoose";

export interface IChunk extends Document {
  text: string;
  embedding: number[];
  sourceFile: string;
  chunkIndex: number;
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
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { collection: "chunks" }
);

// Compound index for fast "fetch all chunks for a document" queries
ChunkSchema.index({ sourceFile: 1, chunkIndex: 1 });

export const Chunk: Model<IChunk> = mongoose.model<IChunk>("Chunk", ChunkSchema);
