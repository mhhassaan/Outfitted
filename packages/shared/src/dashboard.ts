export interface DashboardMetric {
  label: string;
  value: number | string | null;
  format?: 'money' | 'percent' | 'status';
  href?: string;
  attention?: boolean;
}

export interface DashboardRow {
  id: string;
  label: string;
  detail?: string;
  href?: string;
  date?: string | null;
  status?: string;
  approval?: {
    subjectType: string;
    requester?: string;
    canApprove: boolean;
    canOverride: boolean;
  };
}

export interface DashboardPanel {
  id: string;
  title: string;
  href?: string;
  metrics?: DashboardMetric[];
  rows?: DashboardRow[];
  empty?: string;
}

export interface DashboardResponse {
  asOf: string;
  panels: DashboardPanel[];
}

/** One chart of the dashboard: counts or amounts per week. `week` is the Monday of the week, as YYYY-MM-DD. */
export interface TrendSeries {
  id: string;
  title: string;
  unit: 'count' | 'pkr';
  keys: { key: string; label: string }[];
  points: { week: string; values: Record<string, number> }[];
  href?: string;
}

export interface TrendsResponse {
  asOf: string;
  series: TrendSeries[];
}
