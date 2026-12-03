import type { UserDto } from '@intellireserve/shared';
import type { Types } from 'mongoose';
import type { UserDoc } from '../../models/index.js';

export type PopulatedUser = Omit<UserDoc, 'department' | 'passwordHash'> & {
  department: { _id: Types.ObjectId; code: string; name: string } | null;
};

export function toUserDto(u: PopulatedUser): UserDto {
  return {
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    role: u.role,
    department: u.department
      ? { id: u.department._id.toString(), code: u.department.code, name: u.department.name }
      : null,
    isActive: u.isActive,
    isDemo: u.isDemo,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}
