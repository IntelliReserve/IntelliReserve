import type { NotificationDto, NotificationType } from '@intellireserve/shared';
import type { ClientSession, Types } from 'mongoose';
import { Notification, User, type NotificationDoc } from '../../models/index.js';

export interface NewNotification {
  user: Types.ObjectId | string;
  type: NotificationType;
  title: string;
  message: string;
  booking?: Types.ObjectId | null;
}

/** Create notifications, inside the caller's transaction when a session is given. */
export async function notify(items: NewNotification[], session?: ClientSession) {
  if (items.length === 0) return;
  await Notification.create(
    items.map((n) => ({ ...n, booking: n.booking ?? null })),
    { session, ordered: true },
  );
}

export async function activeAdminIds(session?: ClientSession): Promise<Types.ObjectId[]> {
  const admins = await User.find({ role: 'ADMIN', isActive: true })
    .select('_id')
    .session(session ?? null)
    .lean();
  return admins.map((a) => a._id);
}

export function toNotificationDto(doc: NotificationDoc): NotificationDto {
  return {
    id: doc._id.toString(),
    type: doc.type,
    title: doc.title,
    message: doc.message,
    bookingId: doc.booking ? doc.booking.toString() : null,
    readAt: doc.readAt ? doc.readAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}
