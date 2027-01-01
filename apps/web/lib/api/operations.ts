import { api } from './client';
import type { ListParams, Page } from './types';

export const JOB_RUN_STATUSES = ['RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED'] as const;
export type JobRunStatus = (typeof JOB_RUN_STATUSES)[number];

export interface ScheduledJob {
  name: string;
  schedule: string;
  lastRunAt: string | null;
  lastStatus: JobRunStatus | null;
  nextRunAt: string | null;
  allowAsOf: boolean;
  demoResetEnabled: boolean;
}

export interface JobRun {
  id: string;
  jobName: string;
  startedAt: string;
  finishedAt: string | null;
  status: JobRunStatus;
  itemsProcessed: number;
  itemsCreated: number;
  itemsSkipped: number;
  error: string | null;
  triggeredBy: 'SCHEDULE' | 'MANUAL';
  triggeredById: string | null;
  asOf: string | null;
}

export interface SystemStatus {
  lastBackupAt: string | null;
  backupAgeHours: number | null;
  uploadDiskFreeBytes: number | null;
  databaseDiskFreeBytes: number | null;
  databaseSizeBytes: number | null;
  databaseHost: {
    type: 'CLOUD' | 'OWN_SERVER';
    label: string;
    diskFreeReadable: boolean;
    planLimitBytes: number | null;
    usedPercent: number | null;
    note: string;
  };
  failedJobs7d: number;
  auditChain: {
    ok: boolean;
    headSequence?: string;
    verifiedAt: string | null;
    verified: boolean | null;
  };
  pendingMigrations: number | null;
  appliedMigrations: number | null;
  /** Why a value above is null: a clear reason per item. */
  unavailable?: { backup?: string; databaseDisk?: string; databaseSize?: string; migrations?: string };
  version: string;
  jobs: ScheduledJob[];
  demoResetEnabled: boolean;
}

export const operationsApi = {
  status: (signal?: AbortSignal) => api.get<SystemStatus>('/admin/status', undefined, { signal }),
  jobs: (signal?: AbortSignal) => api.get<ScheduledJob[]>('/jobs', undefined, { signal }),
  runs: ({ page, pageSize, filters }: ListParams, signal?: AbortSignal) =>
    api.get<Page<JobRun>>(
      '/jobs/runs',
      {
        page,
        pageSize,
        'filter[name]': filters.name?.[0],
        'filter[status]': filters.status?.[0],
        'filter[from]': filters.from?.[0],
        'filter[to]': filters.to?.[0],
      },
      { signal },
    ),
  run: (name: string, asOf?: string) => api.post<{ status: JobRunStatus; itemsProcessed: number }>(`/jobs/${encodeURIComponent(name)}/run`, { asOf }),
  resetDemo: (confirm: string, redate: boolean) => api.post('/admin/demo/reset', { confirm, redate }),
};
