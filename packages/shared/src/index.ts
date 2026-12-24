// Types, enums and constants shared by apps/api and apps/web.
export const APP_NAME = 'Outfitted IMS';

export interface HealthResponse {
  status: 'ok';
  service: string;
  time: string;
}

export type { DashboardMetric, DashboardPanel, DashboardResponse, DashboardRow, TrendSeries, TrendsResponse } from './dashboard';
