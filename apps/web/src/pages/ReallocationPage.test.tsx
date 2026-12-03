import type { BookingDto, ReallocationSuggestionsDto, ResourceDto } from '@intellireserve/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireAuth } from '@/auth/guards';
import { mockApi, renderRoutes, user } from '@/test/utils';
import { ReallocationPage } from './ReallocationPage';

afterEach(() => vi.unstubAllGlobals());

const building = {
  id: 'b1',
  code: 'AB2',
  name: 'Academic Block 2',
  wings: ['A'],
  floors: 4,
  position: { x: 0, y: 0 },
};
const resource = (id: string, code: string, capacity: number): ResourceDto => ({
  id,
  code,
  name: `Hall ${code}`,
  type: 'SEMINAR_HALL',
  building,
  wing: 'A',
  floor: 1,
  capacity,
  facilities: ['PROJECTOR'],
  accessibility: { wheelchairAccessible: true, hearingLoop: false, notes: '' },
  operatingHours: { open: '08:00', close: '20:00', days: [1, 2, 3, 4, 5] },
  status: 'ACTIVE',
  statusReason: '',
  description: '',
});

const booking = (status: BookingDto['status']): BookingDto => ({
  id: 'bk1',
  reference: 'IR-ABCD2345',
  resource: {
    id: 'r0',
    code: 'AB2-SH2',
    name: 'Seminar Hall 2',
    type: 'SEMINAR_HALL',
    capacity: 150,
    wing: 'A',
    floor: 1,
    building: { id: 'b1', code: 'AB2', name: 'Academic Block 2' },
  },
  title: 'Hackathon kickoff',
  purpose: 'Opening session',
  department: null,
  requestedBy: { id: 'u1', name: 'Arjun Nair' },
  attendees: 110,
  requiredFacilities: [],
  accessibilityRequired: false,
  priority: 'NORMAL',
  priorityJustification: '',
  status,
  start: '2026-03-10T04:30:00.000Z',
  end: '2026-03-10T07:30:00.000Z',
  holdsSlots: false,
  isOverrideRequest: false,
  conflictsWith: [],
  decisionReason: '',
  decidedBy: null,
  decidedAt: null,
  displacedBy: null,
  displacedAt: null,
  reallocatedTo: null,
  reallocatedFrom: null,
  history: [],
  createdAt: '2026-03-01T00:00:00.000Z',
  updatedAt: '2026-03-01T00:00:00.000Z',
});

const suggestions = (status: BookingDto['status']): ReallocationSuggestionsDto => ({
  booking: booking(status),
  evaluatedCount: 9,
  eligibleCount: 2,
  rejectedByConstraint: { CAPACITY: 4, OCCUPIED: 2, SAME_RESOURCE: 1 },
  generatedAt: new Date().toISOString(),
  candidates: [
    {
      rank: 1,
      resource: resource('r1', 'AB2-SH3', 130),
      score: 0.7786,
      components: {
        capacityFit: 0.846,
        floorProximity: 1,
        buildingProximity: 1,
        utilizationFairness: 0.39,
      },
      weighted: {
        capacityFit: 0.3384,
        floorProximity: 0.2,
        buildingProximity: 0.1,
        utilizationFairness: 0.117,
      },
      utilizationRate: 0.61,
      explanation: [
        'Seats 130 for 110 attendees (85% of seats used)',
        'Same floor of the same building',
      ],
    },
    {
      rank: 2,
      resource: resource('r2', 'CC-MINI', 250),
      score: 0.4921,
      components: {
        capacityFit: 0.44,
        floorProximity: 0,
        buildingProximity: 0.2,
        utilizationFairness: 0.97,
      },
      weighted: {
        capacityFit: 0.176,
        floorProximity: 0,
        buildingProximity: 0.02,
        utilizationFairness: 0.291,
      },
      utilizationRate: 0.03,
      explanation: ['Different building'],
    },
  ],
});

const routes = [
  {
    path: '/bookings/:id/reallocate',
    element: (
      <RequireAuth>
        <ReallocationPage />
      </RequireAuth>
    ),
  },
  { path: '/bookings/:id', element: <p>Booking page</p> },
];

describe('ReallocationPage', () => {
  it('shows ranked candidates with a numeric score breakdown and constraint summary', async () => {
    mockApi({ user: user(), demoReadOnly: false }, (url) =>
      url.pathname === '/api/bookings/bk1/alternatives'
        ? { body: { data: suggestions('DISPLACED') } }
        : undefined,
    );
    renderRoutes(routes, '/bookings/bk1/reallocate');
    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(2);
    const best = within(cards[0]!);
    expect(best.getByText('Best match')).toBeInTheDocument();
    expect(best.getByText('0.779')).toBeInTheDocument();
    expect(best.getByText('0.338')).toBeInTheDocument(); // 0.846 × 0.4
    expect(screen.getByText(/9 rooms checked, 2 eligible/)).toHaveTextContent(
      '4 too small, 2 already booked, 1 original room',
    );
    expect(within(cards[1]!).queryByText('Best match')).not.toBeInTheDocument();
  });

  it('accepts an alternative after confirmation', async () => {
    const { calls } = mockApi({ user: user(), demoReadOnly: false }, (url, init) => {
      if (url.pathname === '/api/bookings/bk1/alternatives')
        return { body: { data: suggestions('DISPLACED') } };
      if (url.pathname === '/api/bookings/bk1/reallocate' && init.method === 'POST') {
        return {
          status: 201,
          body: {
            data: {
              ...booking('APPROVED'),
              id: 'bk2',
              resource: { ...booking('APPROVED').resource, code: 'AB2-SH3' },
            },
          },
        };
      }
      return undefined;
    });
    renderRoutes(routes, '/bookings/bk1/reallocate');
    const [first] = await screen.findAllByRole('button', { name: 'Move event here' });
    await userEvent.click(first!);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm move' }));
    expect(await screen.findByText('Booking page')).toBeInTheDocument();
    const post = calls.find((c) => c.url.pathname.endsWith('/reallocate'))!;
    expect(JSON.parse(String(post.init.body))).toEqual({ resourceId: 'r1' });
  });

  it('is informational only when the booking is not displaced', async () => {
    mockApi({ user: user(), demoReadOnly: false }, (url) =>
      url.pathname === '/api/bookings/bk1/alternatives'
        ? { body: { data: suggestions('APPROVED') } }
        : undefined,
    );
    renderRoutes(routes, '/bookings/bk1/reallocate');
    expect(await screen.findByText(/these are informational/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move event here' })).not.toBeInTheDocument();
  });
});
