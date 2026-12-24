import type { DashboardResponse, TrendsResponse } from '@outfitted/shared';
import { api } from './client';

export const dashboardApi = {
  get: (signal: AbortSignal) => api.get<DashboardResponse>('/dashboard', undefined, { signal }),
  trends: (signal: AbortSignal) => api.get<TrendsResponse>('/dashboard/trends', undefined, { signal }),
};
