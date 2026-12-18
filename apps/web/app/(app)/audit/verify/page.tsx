'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Play, ShieldAlert, ShieldQuestion } from 'lucide-react';
import { ChainBanner } from '@/components/domain/audit/chain-banner';
import { formatAuditTime } from '@/components/domain/audit/format';
import { AuditNav } from '@/components/domain/audit/nav';
import { Button, Card, CardBody, CardHeader, CardTitle, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { auditApi } from '@/lib/api/audit';
import { Can } from '@/lib/session';
import { plural } from '@/lib/utils';
import Link from 'next/link';

export default function VerifyPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['audit', 'verify'], queryFn: () => auditApi.verifyStatus(), refetchOnWindowFocus: false });
  const run = useMutation({
    mutationFn: () => auditApi.runVerify(),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['audit', 'verify'] });
      if (r.ok) notify.success(`Chain intact. ${plural(r.checked, 'row')} checked.`);
      else notify.error(new Error(`The chain is broken at sequence ${r.firstBreakSequence ?? 'unknown'}.`));
    },
    onError: (e) => notify.error(e),
  });
  const d = q.data;
  const Icon = d?.status === 'OK' ? CheckCircle2 : d?.status === 'BROKEN' ? ShieldAlert : ShieldQuestion;
  const tone =
    d?.status === 'OK' ? 'border-success-border bg-success-bg text-success-fg' : d?.status === 'BROKEN' ? 'border-danger bg-danger-bg text-danger-fg' : 'border-border bg-surface-2 text-fg-muted';
  return (
    <>
      <PageHeader
        title="Chain verification"
        description="Every audit row carries a keyed hash of its content and of the row before it. The tamper check recomputes the whole chain."
        actions={
          <Can perm="jobs.run">
            <Button variant="primary" loading={run.isPending} onClick={() => run.mutate()} leftIcon={<Play className="size-3.5" aria-hidden />}>
              Run now
            </Button>
          </Can>
        }
      />
      <ChainBanner />
      <AuditNav />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-48 max-w-3xl" />
      ) : (
        <div className="flex max-w-3xl flex-col gap-4">
          <div role="status" className={`flex items-start gap-3 rounded-card border p-4 ${tone}`}>
            <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div>
              <p className="text-base font-semibold">{d.status === 'OK' ? 'The chain is intact' : d.status === 'BROKEN' ? 'The chain is broken' : 'Never verified'}</p>
              <p className="text-[13px]">
                {d.status === 'NEVER_RUN'
                  ? 'No verification has run yet. The daily job runs at 03:00 Asia/Karachi.'
                  : d.status === 'OK'
                    ? `Last checked ${formatAuditTime(d.lastRunAt)}.`
                    : 'A row was changed, removed or inserted outside the application. The break stays visible until the cause is recorded.'}
              </p>
            </div>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Last run</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-fg-muted">Run at</dt>
                  <dd className="tnum">{formatAuditTime(d.lastRunAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Rows checked</dt>
                  <dd className="tnum">{d.checked?.toLocaleString('en-US') ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Last sequence checked</dt>
                  <dd className="font-mono text-xs">{d.lastSequence ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Current head sequence</dt>
                  <dd className="font-mono text-xs">{d.headSequence}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-fg-muted">Head hash</dt>
                  <dd className="font-mono text-xs break-all">{d.headHash}</dd>
                </div>
              </dl>
            </CardBody>
          </Card>
          {d.breaks.length > 0 && (
            <Card className="border-danger">
              <CardHeader>
                <CardTitle>Breaks</CardTitle>
              </CardHeader>
              <CardBody>
                <ul className="divide-y divide-border text-[13px]">
                  {d.breaks.map((b) => (
                    <li key={b.sequence} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        Sequence <span className="font-mono">{b.sequence}</span>: {b.kind.replace(/_/g, ' ').toLowerCase()}
                        {b.total > 1 && `, ${plural(b.total, 'break')} in total`}
                      </span>
                      <Link className="text-accent hover:underline" href="/audit?order=asc">
                        Open the log
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
