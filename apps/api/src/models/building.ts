import { Schema, model, type Types } from 'mongoose';

export interface BuildingDoc {
  _id: Types.ObjectId;
  code: string;
  name: string;
  wings: string[];
  floors: number;
  /** Position on a campus site plan, in metres. Used for proximity scoring. */
  position: { x: number; y: number };
  createdAt: Date;
  updatedAt: Date;
}

const buildingSchema = new Schema<BuildingDoc>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    name: { type: String, required: true, trim: true },
    wings: { type: [String], default: ['A'] },
    floors: { type: Number, required: true, min: 1 },
    position: {
      x: { type: Number, required: true },
      y: { type: Number, required: true },
    },
  },
  { timestamps: true },
);

export const Building = model<BuildingDoc>('Building', buildingSchema);
