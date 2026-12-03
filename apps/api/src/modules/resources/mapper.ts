import type { BuildingDto, ResourceDto } from '@intellireserve/shared';
import type { BuildingDoc, ResourceDoc } from '../../models/index.js';

export type PopulatedResource = Omit<ResourceDoc, 'building'> & { building: BuildingDoc };

export function toBuildingDto(b: BuildingDoc): BuildingDto {
  return {
    id: b._id.toString(),
    code: b.code,
    name: b.name,
    wings: b.wings,
    floors: b.floors,
    position: { x: b.position.x, y: b.position.y },
  };
}

export function toResourceDto(r: PopulatedResource): ResourceDto {
  return {
    id: r._id.toString(),
    code: r.code,
    name: r.name,
    type: r.type,
    building: toBuildingDto(r.building),
    wing: r.wing,
    floor: r.floor,
    capacity: r.capacity,
    facilities: r.facilities,
    accessibility: {
      wheelchairAccessible: r.accessibility?.wheelchairAccessible ?? false,
      hearingLoop: r.accessibility?.hearingLoop ?? false,
      notes: r.accessibility?.notes ?? '',
    },
    operatingHours: {
      open: r.operatingHours.open,
      close: r.operatingHours.close,
      days: [...r.operatingHours.days].sort((a, b) => a - b),
    },
    status: r.status,
    statusReason: r.statusReason ?? '',
    description: r.description ?? '',
  };
}
