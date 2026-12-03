/**
 * Booking lifecycle state machine. The API enforces every transition through
 * `assertTransition`; the web client uses `canTransition` only to decide which
 * actions to offer (the server remains the authority).
 *
 *   PENDING   -> APPROVED | REJECTED | CANCELLED | DISPLACED
 *   APPROVED  -> COMPLETED | CANCELLED | DISPLACED
 *   DISPLACED -> REALLOCATED | CANCELLED
 *   REJECTED, CANCELLED, COMPLETED, REALLOCATED are terminal.
 */
import type { BookingStatus } from './constants.js';

export const BOOKING_TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  PENDING: ['APPROVED', 'REJECTED', 'CANCELLED', 'DISPLACED'],
  APPROVED: ['COMPLETED', 'CANCELLED', 'DISPLACED'],
  DISPLACED: ['REALLOCATED', 'CANCELLED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  REALLOCATED: [],
};

/** Statuses whose bookings occupy resource slots (when they hold slot locks). */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ['PENDING', 'APPROVED'];

export const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = (
  Object.keys(BOOKING_TRANSITIONS) as BookingStatus[]
).filter((s) => BOOKING_TRANSITIONS[s].length === 0);

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return BOOKING_TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(
    public readonly from: BookingStatus,
    public readonly to: BookingStatus,
  ) {
    super(`A booking cannot move from ${from} to ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(from: BookingStatus, to: BookingStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export function isTerminal(status: BookingStatus): boolean {
  return BOOKING_TRANSITIONS[status].length === 0;
}
