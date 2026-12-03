import type { BuildingDto, DepartmentDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useBuildings() {
  return useQuery({
    queryKey: ['catalog', 'buildings'],
    queryFn: () => api.get<BuildingDto[]>('/api/catalog/buildings'),
    staleTime: 10 * 60_000,
  });
}

export function useDepartments() {
  return useQuery({
    queryKey: ['catalog', 'departments'],
    queryFn: () => api.get<DepartmentDto[]>('/api/catalog/departments'),
    staleTime: 10 * 60_000,
  });
}
