/**
 * Static synthetic campus used by the seed script. All names are fictional and
 * the data is for demonstration only; it does not describe any real institution.
 */
import type { Facility, ResourceType, Role } from '@intellireserve/shared';

export const DEMO_PASSWORD = 'Demo@12345';

export const DEPARTMENTS = [
  { code: 'CSE', name: 'Computer Science & Engineering' },
  { code: 'ECE', name: 'Electronics & Communication Engineering' },
  { code: 'DSAI', name: 'Data Science & Artificial Intelligence' },
  { code: 'MATH', name: 'Mathematics' },
  { code: 'HSS', name: 'Humanities & Social Sciences' },
  { code: 'TPC', name: 'Training & Placement Cell' },
  { code: 'SAC', name: 'Student Activities Council' },
  { code: 'ADMIN', name: 'Campus Administration' },
] as const;

export const BUILDINGS = [
  { code: 'AB1', name: 'Academic Block 1', wings: ['A', 'B'], floors: 4, position: { x: 100, y: 100 } },
  { code: 'AB2', name: 'Academic Block 2', wings: ['A', 'B', 'C'], floors: 5, position: { x: 260, y: 130 } },
  { code: 'LC', name: 'Laboratory Complex', wings: ['A', 'B'], floors: 3, position: { x: 180, y: 330 } },
  { code: 'CC', name: 'Convention Centre', wings: ['MAIN'], floors: 2, position: { x: 560, y: 210 } },
  { code: 'ADB', name: 'Administrative Block', wings: ['A'], floors: 3, position: { x: 40, y: 460 } },
] as const;

type BuildingCode = (typeof BUILDINGS)[number]['code'];

export interface SeedResource {
  code: string;
  name: string;
  type: ResourceType;
  building: BuildingCode;
  wing: string;
  floor: number;
  capacity: number;
  facilities: Facility[];
  wheelchair: boolean;
  hours: 'ACADEMIC' | 'LAB' | 'VENUE' | 'OFFICE';
  status?: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
  statusReason?: string;
  description?: string;
}

const CLASS: Facility[] = ['PROJECTOR', 'WHITEBOARD', 'WIFI'];
const SMART: Facility[] = ['PROJECTOR', 'SMART_BOARD', 'AIR_CONDITIONING', 'WIFI'];
const HALL: Facility[] = ['PROJECTOR', 'PA_SYSTEM', 'AIR_CONDITIONING', 'WIFI', 'VIDEO_CONFERENCING'];

export const RESOURCES: SeedResource[] = [
  // Academic Block 1
  { code: 'AB1-A101', name: 'Classroom A101', type: 'CLASSROOM', building: 'AB1', wing: 'A', floor: 1, capacity: 60, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-A102', name: 'Classroom A102', type: 'CLASSROOM', building: 'AB1', wing: 'A', floor: 1, capacity: 60, facilities: SMART, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-A201', name: 'Classroom A201', type: 'CLASSROOM', building: 'AB1', wing: 'A', floor: 2, capacity: 90, facilities: SMART, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-A202', name: 'Classroom A202', type: 'CLASSROOM', building: 'AB1', wing: 'A', floor: 2, capacity: 45, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-B101', name: 'Classroom B101', type: 'CLASSROOM', building: 'AB1', wing: 'B', floor: 1, capacity: 70, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-B301', name: 'Classroom B301', type: 'CLASSROOM', building: 'AB1', wing: 'B', floor: 3, capacity: 120, facilities: [...SMART, 'LECTURE_CAPTURE'], wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB1-SH1', name: 'Seminar Hall 1', type: 'SEMINAR_HALL', building: 'AB1', wing: 'A', floor: 0, capacity: 120, facilities: HALL, wheelchair: true, hours: 'VENUE', description: 'Ground-floor seminar hall with tiered seating.' },
  { code: 'AB1-B302', name: 'Classroom B302', type: 'CLASSROOM', building: 'AB1', wing: 'B', floor: 3, capacity: 40, facilities: CLASS, wheelchair: false, hours: 'ACADEMIC', status: 'MAINTENANCE', statusReason: 'Ceiling repair in progress' },
  // Academic Block 2
  { code: 'AB2-A101', name: 'Classroom 2A-101', type: 'CLASSROOM', building: 'AB2', wing: 'A', floor: 1, capacity: 75, facilities: SMART, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB2-A201', name: 'Classroom 2A-201', type: 'CLASSROOM', building: 'AB2', wing: 'A', floor: 2, capacity: 75, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB2-B101', name: 'Classroom 2B-101', type: 'CLASSROOM', building: 'AB2', wing: 'B', floor: 1, capacity: 60, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB2-B201', name: 'Classroom 2B-201', type: 'CLASSROOM', building: 'AB2', wing: 'B', floor: 2, capacity: 100, facilities: SMART, wheelchair: true, hours: 'ACADEMIC' },
  { code: 'AB2-C301', name: 'Classroom 2C-301', type: 'CLASSROOM', building: 'AB2', wing: 'C', floor: 3, capacity: 60, facilities: CLASS, wheelchair: false, hours: 'ACADEMIC' },
  { code: 'AB2-C401', name: 'Tutorial Room 2C-401', type: 'CLASSROOM', building: 'AB2', wing: 'C', floor: 4, capacity: 30, facilities: ['WHITEBOARD', 'WIFI'], wheelchair: false, hours: 'ACADEMIC' },
  { code: 'AB2-SH2', name: 'Seminar Hall 2', type: 'SEMINAR_HALL', building: 'AB2', wing: 'B', floor: 1, capacity: 150, facilities: HALL, wheelchair: true, hours: 'VENUE', description: 'Main seminar hall of Academic Block 2.' },
  { code: 'AB2-SH3', name: 'Seminar Hall 3', type: 'SEMINAR_HALL', building: 'AB2', wing: 'A', floor: 3, capacity: 130, facilities: HALL, wheelchair: true, hours: 'VENUE' },
  { code: 'AB2-C101', name: 'Classroom 2C-101', type: 'CLASSROOM', building: 'AB2', wing: 'C', floor: 1, capacity: 50, facilities: CLASS, wheelchair: true, hours: 'ACADEMIC', status: 'INACTIVE', statusReason: 'Converted to faculty offices' },
  // Laboratory Complex
  { code: 'LC-CSL1', name: 'Computing Lab 1', type: 'LAB', building: 'LC', wing: 'A', floor: 0, capacity: 66, facilities: ['COMPUTERS', 'PROJECTOR', 'AIR_CONDITIONING', 'WIFI'], wheelchair: true, hours: 'LAB' },
  { code: 'LC-CSL2', name: 'Computing Lab 2', type: 'LAB', building: 'LC', wing: 'A', floor: 1, capacity: 66, facilities: ['COMPUTERS', 'PROJECTOR', 'AIR_CONDITIONING', 'WIFI'], wheelchair: true, hours: 'LAB' },
  { code: 'LC-CSL3', name: 'Computing Lab 3', type: 'LAB', building: 'LC', wing: 'A', floor: 2, capacity: 40, facilities: ['COMPUTERS', 'SMART_BOARD', 'AIR_CONDITIONING', 'WIFI'], wheelchair: false, hours: 'LAB' },
  { code: 'LC-ECL1', name: 'Electronics Lab 1', type: 'LAB', building: 'LC', wing: 'B', floor: 0, capacity: 48, facilities: ['LAB_BENCHES', 'PROJECTOR', 'WIFI'], wheelchair: true, hours: 'LAB' },
  { code: 'LC-ECL2', name: 'Embedded Systems Lab', type: 'LAB', building: 'LC', wing: 'B', floor: 1, capacity: 36, facilities: ['LAB_BENCHES', 'COMPUTERS', 'WIFI'], wheelchair: true, hours: 'LAB' },
  { code: 'LC-DSL1', name: 'Data Science Studio', type: 'LAB', building: 'LC', wing: 'A', floor: 1, capacity: 50, facilities: ['COMPUTERS', 'SMART_BOARD', 'VIDEO_CONFERENCING', 'AIR_CONDITIONING', 'WIFI'], wheelchair: true, hours: 'LAB' },
  // Convention Centre
  { code: 'CC-AUD', name: 'Main Auditorium', type: 'AUDITORIUM', building: 'CC', wing: 'MAIN', floor: 0, capacity: 600, facilities: [...HALL, 'STAGE', 'LECTURE_CAPTURE'], wheelchair: true, hours: 'VENUE', description: 'Flagship venue for convocations and large events.' },
  { code: 'CC-MINI', name: 'Mini Auditorium', type: 'AUDITORIUM', building: 'CC', wing: 'MAIN', floor: 1, capacity: 250, facilities: [...HALL, 'STAGE'], wheelchair: true, hours: 'VENUE' },
  { code: 'CC-CONF', name: 'Conference Hall', type: 'SEMINAR_HALL', building: 'CC', wing: 'MAIN', floor: 1, capacity: 80, facilities: HALL, wheelchair: true, hours: 'VENUE' },
  // Administrative Block
  { code: 'ADB-MR1', name: 'Meeting Room 1', type: 'MEETING_ROOM', building: 'ADB', wing: 'A', floor: 1, capacity: 16, facilities: ['VIDEO_CONFERENCING', 'SMART_BOARD', 'AIR_CONDITIONING', 'WIFI'], wheelchair: true, hours: 'OFFICE' },
  { code: 'ADB-MR2', name: 'Meeting Room 2', type: 'MEETING_ROOM', building: 'ADB', wing: 'A', floor: 1, capacity: 10, facilities: ['WHITEBOARD', 'AIR_CONDITIONING', 'WIFI'], wheelchair: true, hours: 'OFFICE' },
  { code: 'ADB-BRD', name: 'Board Room', type: 'MEETING_ROOM', building: 'ADB', wing: 'A', floor: 2, capacity: 24, facilities: ['VIDEO_CONFERENCING', 'PROJECTOR', 'AIR_CONDITIONING', 'WIFI'], wheelchair: false, hours: 'OFFICE' },
];

export const HOURS = {
  ACADEMIC: { open: '08:00', close: '20:00', days: [1, 2, 3, 4, 5, 6] },
  LAB: { open: '08:00', close: '21:00', days: [1, 2, 3, 4, 5, 6] },
  VENUE: { open: '08:00', close: '22:00', days: [0, 1, 2, 3, 4, 5, 6] },
  OFFICE: { open: '09:00', close: '18:00', days: [1, 2, 3, 4, 5] },
} as const;

export interface SeedUser {
  key: string;
  name: string;
  email: string;
  role: Role;
  department: (typeof DEPARTMENTS)[number]['code'];
}

export const USERS: SeedUser[] = [
  { key: 'admin', name: 'Aditi Rao', email: 'admin@intellireserve.dev', role: 'ADMIN', department: 'ADMIN' },
  { key: 'ops', name: 'Rahul Menon', email: 'ops@intellireserve.dev', role: 'ADMIN', department: 'ADMIN' },
  { key: 'placement', name: 'Neha Varghese', email: 'placement@intellireserve.dev', role: 'COORDINATOR', department: 'TPC' },
  { key: 'clubs', name: 'Arjun Nair', email: 'clubs@intellireserve.dev', role: 'COORDINATOR', department: 'SAC' },
  { key: 'cse', name: 'Fathima Rahman', email: 'cse.coord@intellireserve.dev', role: 'COORDINATOR', department: 'CSE' },
  { key: 'ece', name: 'Kiran Das', email: 'ece.coord@intellireserve.dev', role: 'COORDINATOR', department: 'ECE' },
  { key: 'dsai', name: 'Meera Pillai', email: 'dsai.coord@intellireserve.dev', role: 'COORDINATOR', department: 'DSAI' },
  { key: 'faculty', name: 'Dr. Sanjay Kumar', email: 'faculty@intellireserve.dev', role: 'FACULTY', department: 'CSE' },
  { key: 'faculty2', name: 'Dr. Lakshmi Iyer', email: 'faculty.math@intellireserve.dev', role: 'FACULTY', department: 'MATH' },
];

/** What each coordinator typically books, used to generate plausible history. */
export const BOOKING_PROFILES: Record<
  string,
  { weight: number; types: ResourceType[]; titles: string[]; facilities: Facility[][] }
> = {
  cse: {
    weight: 5,
    types: ['LAB', 'CLASSROOM', 'CLASSROOM'],
    titles: ['Algorithms tutorial', 'Compiler design lab', 'Operating systems lab', 'Database systems makeup class', 'Project review', 'Competitive programming practice'],
    facilities: [['PROJECTOR'], ['COMPUTERS'], []],
  },
  ece: {
    weight: 4,
    types: ['LAB', 'CLASSROOM'],
    titles: ['Digital electronics lab', 'Signals and systems tutorial', 'VLSI design session', 'Embedded systems workshop'],
    facilities: [['LAB_BENCHES'], ['PROJECTOR'], []],
  },
  dsai: {
    weight: 3,
    types: ['LAB', 'CLASSROOM', 'SEMINAR_HALL'],
    titles: ['Machine learning lab', 'Deep learning reading group', 'Data visualisation workshop', 'Statistics tutorial'],
    facilities: [['COMPUTERS'], ['PROJECTOR'], []],
  },
  clubs: {
    weight: 3,
    types: ['SEMINAR_HALL', 'CLASSROOM', 'AUDITORIUM'],
    titles: ['Coding club meetup', 'Literary club debate', 'Robotics club build night', 'Photography club exhibition', 'Music club rehearsal', 'Quiz club prelims'],
    facilities: [['PROJECTOR', 'PA_SYSTEM'], ['PROJECTOR'], []],
  },
  placement: {
    weight: 2,
    types: ['SEMINAR_HALL', 'LAB', 'AUDITORIUM'],
    titles: ['Pre-placement talk', 'Online aptitude test', 'Group discussion round', 'Mock interview session', 'Resume workshop'],
    facilities: [['PROJECTOR', 'PA_SYSTEM'], ['COMPUTERS'], []],
  },
};
