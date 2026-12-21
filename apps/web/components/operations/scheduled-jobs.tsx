import { CalendarClock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardHeader, CardTitle, DateText, EmptyState, StatusBadge } from '@/components/ui';
import type { ScheduledJob } from '@/lib/api/operations';
import { TIME_ZONE } from '@/lib/format';
import { cn, plural } from '@/lib/utils';

export function ScheduledJobs({ jobs, action }: { jobs: ScheduledJob[]; action?: (job: ScheduledJob) => ReactNode }) {
  const columns = action ? 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]' : 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]';
  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-4 text-accent" aria-hidden />
          <CardTitle>Scheduled jobs</CardTitle>
        </div>
        <p className="text-xs text-fg-muted">
          {plural(jobs.length, 'job')} · {TIME_ZONE}
        </p>
      </CardHeader>
      {jobs.length === 0 ? (
        <EmptyState title="No scheduled jobs" />
      ) : (
        <>
          <div aria-hidden className={cn('hidden gap-x-3 border-b border-border bg-surface-2 px-4 py-2 text-xs font-medium text-fg-muted md:grid', columns)}>
            <span>Job and schedule</span>
            <span>Last run</span>
            <span>Next run</span>
            {action && <span className="w-[5.25rem]">Action</span>}
          </div>
          <ul className="divide-y divide-border">
            {jobs.map((job) => (
              <li key={job.name} className={cn('grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 text-[13px] hover:bg-surface-2', columns)}>
                <div className="col-span-2 min-w-0 md:col-span-1">
                  <p className="font-semibold break-words">{job.name}</p>
                  <code className="text-xs text-fg-muted" aria-label={`Cron schedule ${job.schedule}`}>
                    {job.schedule}
                  </code>
                </div>
                <div className="flex min-w-0 flex-col items-start gap-0.5">
                  <span className="text-xs text-fg-muted md:sr-only">Last run</span>
                  {job.lastStatus ? <StatusBadge value={job.lastStatus} /> : <span className="text-fg-muted">Never run</span>}
                  {job.lastRunAt && <DateText value={job.lastRunAt} withTime className="text-xs whitespace-normal text-fg-muted" />}
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-fg-muted md:sr-only">Next run</p>
                  <DateText value={job.nextRunAt} withTime className="whitespace-normal" />
                </div>
                {action && <div className="col-span-2 md:col-span-1">{action(job)}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
