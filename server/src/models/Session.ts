import mongoose, { type Document, type Model, Schema } from "mongoose";

export interface ISession extends Document {
  tokenHash: string;
  userId: mongoose.Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

const SessionSchema = new Schema<ISession>(
  {
    tokenHash: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "sessions" }
);

export const Session: Model<ISession> = mongoose.model<ISession>(
  "Session",
  SessionSchema
);
