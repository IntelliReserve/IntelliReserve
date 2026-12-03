import mongoose, { type Types } from 'mongoose';
import { User } from '../../models/index.js';

export const SESSION_COLLECTION = 'sessions';

/**
 * Invalidate every session of a user: bump their sessionVersion (checked on each
 * request) and delete stored sessions so they disappear immediately.
 */
export async function revokeUserSessions(userId: Types.ObjectId | string) {
  await User.updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } });
  await mongoose.connection
    .collection(SESSION_COLLECTION)
    .deleteMany({ 'session.userId': userId.toString() });
}
