import type { DashboardResponse } from '@outfitted/shared';
import { api } from './client';

export const dashboardApi = {
  get: (signal: AbortSignal) => api.get<DashboardResponse>('/dashboard', undefined, { signal }),
};
