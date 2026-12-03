import { Schema, model, type Types } from 'mongoose';

export interface DepartmentDoc {
  _id: Types.ObjectId;
  code: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

const departmentSchema = new Schema<DepartmentDoc>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export const Department = model<DepartmentDoc>('Department', departmentSchema);
