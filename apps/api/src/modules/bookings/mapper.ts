import type { BookingDto, BookingPartyDto } from '@intellireserve/shared';
import type { ClientSession, PopulateOptions, Types } from 'mongoose';
import { Booking, type BookingDoc } from '../../models/index.js';

type Party = { _id: Types.ObjectId; name: string } | null;

export type PopulatedBooking = Omit<
  BookingDoc,
  'resource' | 'department' | 'requestedBy' | 'decidedBy' | 'history'
> & {
  resource: {
    _id: Types.ObjectId;
    code: string;
    name: string;
    type: BookingDto['resource']['type'];
    capacity: number;
    wing: string;
    floor: number;
    building: { _id: Types.ObjectId; code: string; name: string };
  };
  department: { _id: Types.ObjectId; code: string; name: string } | null;
  requestedBy: { _id: Types.ObjectId; name: string };
  decidedBy: Party;
  history: Array<Omit<BookingDoc['history'][number], 'by'> & { by: Party }>;
};

export const BOOKING_POPULATE: PopulateOptions[] = [
  {
    path: 'resource',
    select: 'code name type capacity wing floor building',
    populate: { path: 'building', select: 'code name' },
  },
  { path: 'department', select: 'code name' },
  { path: 'requestedBy', select: 'name' },
  { path: 'decidedBy', select: 'name' },
  { path: 'history.by', select: 'name' },
];

const party = (p: Party): BookingPartyDto | null =>
  p ? { id: p._id.toString(), name: p.name } : null;

const idOrNull = (v: Types.ObjectId | null | undefined) => (v ? v.toString() : null);

export function toBookingDto(b: PopulatedBooking): BookingDto {
  return {
    id: b._id.toString(),
    reference: b.reference,
    resource: {
      id: b.resource._id.toString(),
      code: b.resource.code,
      name: b.resource.name,
      type: b.resource.type,
      capacity: b.resource.capacity,
      wing: b.resource.wing,
      floor: b.resource.floor,
      building: {
        id: b.resource.building._id.toString(),
        code: b.resource.building.code,
        name: b.resource.building.name,
      },
    },
    title: b.title,
    purpose: b.purpose,
    department: b.department
      ? { id: b.department._id.toString(), code: b.department.code, name: b.department.name }
      : null,
    requestedBy: party(b.requestedBy) ?? { id: '', name: 'Unknown' },
    attendees: b.attendees,
    requiredFacilities: b.requiredFacilities,
    accessibilityRequired: b.accessibilityRequired,
    priority: b.priority,
    priorityJustification: b.priorityJustification,
    status: b.status,
    start: b.start.toISOString(),
    end: b.end.toISOString(),
    holdsSlots: b.holdsSlots,
    isOverrideRequest: b.isOverrideRequest,
    conflictsWith: b.conflictsWith.map((c) => c.toString()),
    decisionReason: b.decisionReason,
    decidedBy: party(b.decidedBy),
    decidedAt: b.decidedAt ? b.decidedAt.toISOString() : null,
    displacedBy: idOrNull(b.displacedBy),
    displacedAt: b.displacedAt ? b.displacedAt.toISOString() : null,
    reallocatedTo: idOrNull(b.reallocatedTo),
    reallocatedFrom: idOrNull(b.reallocatedFrom),
    history: b.history.map((h) => ({
      at: h.at.toISOString(),
      from: h.from,
      to: h.to,
      by: party(h.by),
      reason: h.reason,
    })),
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

export async function loadBookingDtos(
  ids: Array<Types.ObjectId | string>,
  session?: ClientSession,
): Promise<BookingDto[]> {
  if (ids.length === 0) return [];
  const docs = await Booking.find({ _id: { $in: ids } })
    .populate(BOOKING_POPULATE)
    .session(session ?? null)
    .lean();
  const byId = new Map(docs.map((d) => [d._id.toString(), toBookingDto(d as unknown as PopulatedBooking)]));
  return ids.map((id) => byId.get(id.toString())).filter((d): d is BookingDto => Boolean(d));
}

export async function loadBookingDto(id: Types.ObjectId | string, session?: ClientSession) {
  const [dto] = await loadBookingDtos([id], session);
  return dto ?? null;
}
