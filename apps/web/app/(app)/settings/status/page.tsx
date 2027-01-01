'use client';

import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CloudDownload, Database, HardDrive, RefreshCw, ShieldCheck, Workflow, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ScheduledJobs } from '@/components/operations/scheduled-jobs';
import { Badge, Button, buttonVariants, Card, DateText, ErrorState, PageHeader, Skeleton, NoAccess } from '@/components/ui';
import { operationsApi } from '@/lib/api/operations';
import { formatNumber, TIME_ZONE } from '@/lib/format';
import { can, useSession } from '@/lib/session';
import { plural } from '@/lib/utils';

const sizeFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

function diskSpace(bytes: number | null | undefined) {
  if (bytes == null) return 'Unavailable';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = bytes < 1024 ? 0 : Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10));
  return `${sizeFormatter.format(bytes / 1024 ** index)} ${units[index]}`;
}

function HealthCard({ icon: Icon, title, value, children }: { icon: LucideIcon; title: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
          <Icon className="size-4" aria-hidden />
        </span>
        <h2 className="text-[13px] font-semibold">{title}</h2>
      </div>
      <p className="mt-3 text-lg leading-tight font-semibold tnum">{value}</p>
      {children && <div className="mt-1 text-xs text-fg-muted">{children}</div>}
    </Card>
  );
}

export default function SystemStatusPage() {
  const { me, isLoading, error, refetch } = useSession();
  const allowed = can(me, 'settings.read');
  const canRun = can(me, 'jobs.run');
  const status = useQuery({
    queryKey: ['operations', 'status'],
    queryFn: ({ signal }) => operationsApi.status(signal),
    enabled: allowed,
  });
  const data = status.data;
  return (
    <>
      <PageHeader
        title="System status"
        breadcrumbs={[{ label: 'Settings', href: '/settings' }, { label: 'System status' }]}

        actions={
          <>
            {canRun && (
              <Link className={buttonVariants()} href="/settings/jobs">
                Jobs console
              </Link>
            )}
            {allowed && (
              <Button loading={status.isFetching} onClick={() => void status.refetch()} leftIcon={<RefreshCw className="size-3.5" aria-hidden />}>
                Refresh
              </Button>
            )}
          </>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !isLoading && !allowed ? (
        <NoAccess />
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      ) : !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading system status" aria-busy>
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-29" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <HealthCard icon={CloudDownload} title="Latest database backup" value={data.backupAgeHours == null ? 'Unavailable' : `${sizeFormatter.format(data.backupAgeHours)} h old`}>
              <div className="flex flex-wrap items-center gap-2">
                {data.lastBackupAt ? <DateText value={data.lastBackupAt} withTime className="whitespace-normal" /> : (data.unavailable?.backup ?? 'No backup recorded')}
                {data.lastBackupAt == null && data.unavailable?.backup && <Badge tone="warning">Not monitored</Badge>}
                {data.backupAgeHours != null && <Badge tone={data.backupAgeHours > 26 ? 'warning' : 'success'}>{data.backupAgeHours > 26 ? 'Overdue' : 'Current'}</Badge>}
              </div>
            </HealthCard>
            <HealthCard icon={HardDrive} title="Upload disk free" value={diskSpace(data.uploadDiskFreeBytes)}>
              Attachment volume
            </HealthCard>
            <HealthCard icon={Database} title="Database size" value={diskSpace(data.databaseSizeBytes)}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={data.databaseHost.type === 'CLOUD' ? 'info' : 'neutral'}>{data.databaseHost.label}</Badge>
                {data.databaseSizeBytes == null && <span>{data.unavailable?.databaseSize ?? 'Size unavailable'}</span>}
              </div>
            </HealthCard>
            {data.databaseHost.type === 'CLOUD' ? (
              <HealthCard
                icon={Database}
                title="Database plan usage"
                value={
                  data.databaseHost.usedPercent == null
                    ? data.databaseHost.planLimitBytes == null
                      ? 'No limit set'
                      : 'Unavailable'
                    : `${sizeFormatter.format(data.databaseHost.usedPercent)} % of limit`
                }
              >
                {data.databaseHost.note}
              </HealthCard>
            ) : (
              <HealthCard icon={Database} title="Database disk free" value={diskSpace(data.databaseDiskFreeBytes)}>
                {data.databaseDiskFreeBytes == null ? (data.unavailable?.databaseDisk ?? 'Database volume') : data.databaseHost.note}
              </HealthCard>
            )}
            <HealthCard
              icon={ShieldCheck}
              title="Audit chain"
              value={!data.auditChain.ok || data.auditChain.verified === false ? 'Check failed' : data.auditChain.verified ? 'Verified' : 'Awaiting verification'}
            >
              {data.auditChain.verifiedAt ? <DateText value={data.auditChain.verifiedAt} withTime /> : 'No verification recorded'}
              {data.auditChain.headSequence && <span className="block">Head sequence {data.auditChain.headSequence}</span>}
            </HealthCard>
            <HealthCard icon={Workflow} title="Pending migrations" value={data.pendingMigrations == null ? 'Unavailable' : formatNumber(data.pendingMigrations)}>
              {data.pendingMigrations === 0
                ? `Database schema up to date${data.appliedMigrations != null ? ` · ${formatNumber(data.appliedMigrations)} applied` : ''}`
                : data.pendingMigrations == null
                  ? (data.unavailable?.migrations ?? 'Migration status unavailable')
                  : plural(data.pendingMigrations, 'migration') + ' awaiting deployment'}
            </HealthCard>
            <HealthCard icon={CircleAlert} title="Failed job runs · Last 7 days" value={formatNumber(data.failedJobs7d)}>
              {canRun ? (
                <Link href={{ pathname: '/settings/jobs', query: { tab: 'history', 'filter[status]': 'FAILED' } }} className="inline-flex items-center gap-1 text-accent hover:underline">
                  View failed runs
                </Link>
              ) : data.failedJobs7d === 0 ? (
                'No failed runs recorded'
              ) : (
                'See your System Admin for details'
              )}
            </HealthCard>
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-fg-muted">
            <p>
              Version <span className="font-mono text-fg">{data.version}</span>
            </p>
            <p>Times shown in {TIME_ZONE}</p>
          </div>
          <ScheduledJobs jobs={data.jobs} />
        </div>
      )}
    </>
  );
}
