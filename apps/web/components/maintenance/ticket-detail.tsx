'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, LifeBuoy, RotateCcw, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { ReportLostDialog } from '@/components/disposals/report-lost-dialog';
import { AttachmentsPanel } from '@/components/domain/attachments-panel';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, ConfirmDialog, DateText, EmptyState, ErrorState, Money, PageHeader, Skeleton, StatusBadge, Textarea, notify } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { ticketsApi, type TicketDetail, type TicketStatus } from '@/lib/api/tickets';
import { useCan, useSession } from '@/lib/session';
import { cn, plural, sentenceCase } from '@/lib/utils';
import { CloseDialog, EditDialog, LoanerDialog, ResolveDialog, VendorDialog, useRefreshTicket, type TicketDialog } from './ticket-dialogs';

const FLOW: TicketStatus[] = ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR', 'RESOLVED', 'CLOSED'];

function StatusFlow({ status }: { status: TicketStatus }) {
  if (status === 'CANCELLED') return <p className="text-[13px] text-fg-muted">This ticket was cancelled. The asset went back to its earlier status.</p>;
  const at = FLOW.indexOf(status);
  return (
    <ol aria-label="Ticket progress" className="flex flex-wrap items-center gap-1.5 text-xs">
      {FLOW.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined} className="flex items-center gap-1.5">
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5',
              i === at ? 'border-accent bg-accent-soft font-medium text-fg' : i < at ? 'border-border bg-surface-2 text-fg-muted' : 'border-border text-fg-subtle',
              s === 'WAITING_VENDOR' && i !== at && 'opacity-70',
            )}
          >
            {sentenceCase(s)}
          </span>
          {i < FLOW.length - 1 && (
            <span className="text-fg-subtle" aria-hidden>
              ›
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-[13px]">{children ?? '—'}</dd>
    </div>
  );
}

function Comments({ t }: { t: TicketDetail }) {
  const refresh = useRefreshTicket(t.id);
  const [body, setBody] = useState('');
  const add = useMutation({
    mutationFn: () => ticketsApi.comment(t.id, body.trim()),
    onSuccess: async () => {
      setBody('');
      await refresh(await ticketsApi.get(t.id));
    },
    onError: (e) => notify.error(e),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Comments</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        {t.comments.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No comments yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {t.comments.map((c) => (
              <li key={c.id} className="text-[13px]">
                <p className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">{c.author.name}</span>
                  <span className="text-xs text-fg-subtle">
                    <DateText value={c.createdAt} withTime />
                  </span>
                </p>
                <p className="max-w-[65ch] whitespace-pre-wrap break-words">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          <Textarea aria-label="Add a comment" placeholder="Write a comment" rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex justify-end">
            <Button type="submit" leftIcon={<Send className="size-3.5" aria-hidden />} loading={add.isPending} disabled={!body.trim()}>
              Comment
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function Advice({ t }: { t: TicketDetail }) {
  const a = t.repairOrReplace;
  if (!a || t.type !== 'CORRECTIVE') return null;
  const why = a.reasons.map((r) => (r === 'REPAIR_COST_OVER_RATIO' ? `repairs cost more than ${Math.round(a.ratio * 100)}% of the book value` : 'the asset is past its useful life'));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Repair or replace</CardTitle>
        {a.recommend ? (
          <Badge tone="warning" icon={<AlertTriangle className="size-3" aria-hidden />}>
            Retirement advised
          </Badge>
        ) : (
          <Badge tone="success" icon={<CheckCircle2 className="size-3" aria-hidden />}>
            Worth repairing
          </Badge>
        )}
      </CardHeader>
      <CardBody className="flex flex-col gap-2 text-[13px]">
        {a.recommend && why.length > 0 && <p>Because {why.join(' and ')}.</p>}
        {!a.recommend && <p className="text-fg-muted">Repair cost is within {Math.round(a.ratio * 100)}% of the book value and the asset is within its useful life.</p>}
        {a.totalRepairCost !== undefined ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Row label="Repair cost of this asset">
              <Money value={a.totalRepairCost} currency={t.currency} />
            </Row>
            <Row label="Book value now">
              <Money value={a.bookValue} currency={t.currency} />
            </Row>
            <Row label="Threshold">{Math.round(a.ratio * 100)}% of book value</Row>
          </dl>
        ) : (
          <p className="text-xs text-fg-subtle">Amounts are shown to people with cost access.</p>
        )}
        {t.retireDeclinedAt && (
          <p className="rounded-control bg-surface-2 px-3 py-2">
            Retirement was declined on <DateText value={t.retireDeclinedAt} />: {t.retireDeclinedReason}
          </p>
        )}
      </CardBody>
    </Card>
  );
}

/** SCR-44: one ticket. Status flow, warranty banner, costs, loaner, repair-or-replace advice, comments, reopen and the auto-close notice. */
export function TicketDetailScreen({ id }: { id: string }) {
  const { me } = useSession();
  const canDispose = useCan('disposals.propose');
  const canReadDisposal = useCan('disposals.read');
  const [reportLost, setReportLost] = useState(false);
  const query = useQuery({ queryKey: ['tickets', 'detail', id], queryFn: () => ticketsApi.get(id) });
  const refresh = useRefreshTicket(id);
  const [dialog, setDialog] = useState<TicketDialog>(null);
  const [confirm, setConfirm] = useState<null | 'cancel' | 'reopen' | 'decline' | 'return-loaner'>(null);
  const run = useMutation({
    mutationFn: (fn: () => Promise<TicketDetail>) => fn(),
    onSuccess: (d) => refresh(d),
    onError: (e) => notify.error(e),
  });
  const act = async (fn: () => Promise<TicketDetail>) => {
    try {
      await run.mutateAsync(fn);
      setConfirm(null);
    } catch {
      /* the mutation already showed the error */
    }
  };
  const t = query.data;
  if (query.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (query.isError || !t) {
    return query.error instanceof ApiError && query.error.status === 404 ? (
      <EmptyState
        title="Ticket not found"
        description="It may not exist, or it is outside what you may see."
        action={
          <Link href="/tickets" className="text-accent hover:underline">
            Back to tickets
          </Link>
        }
      />
    ) : (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const can = (a: string) => t.allowedActions.includes(a);
  const mine = t.reportedBy.id === me?.user.id;
  const over = t.status === 'RESOLVED' && t.autoCloseOn;
  const actions = (
    <>
      {can('status:IN_PROGRESS') && t.status === 'OPEN' && (
        <Button variant="primary" loading={run.isPending} onClick={() => run.mutate(() => ticketsApi.update(t.id, { status: 'IN_PROGRESS', assigneeId: t.assignee?.id ?? me?.user.id }))}>
          Start work
        </Button>
      )}
      {can('status:IN_PROGRESS') && t.status === 'WAITING_VENDOR' && (
        <Button variant="primary" loading={run.isPending} onClick={() => run.mutate(() => ticketsApi.update(t.id, { status: 'IN_PROGRESS' }))}>
          Vendor returned it
        </Button>
      )}
      {can('status:WAITING_VENDOR') && t.status !== 'WAITING_VENDOR' && <Button onClick={() => setDialog('vendor')}>Send to vendor</Button>}
      {can('status:RESOLVED') && (
        <Button variant={t.status === 'IN_PROGRESS' ? 'primary' : 'secondary'} onClick={() => setDialog('resolve')}>
          Mark repaired
        </Button>
      )}
      {can('close') && (
        <Button variant={t.status === 'RESOLVED' ? 'primary' : 'secondary'} onClick={() => setDialog('close')}>
          {mine && t.status === 'RESOLVED' && !can('edit') ? 'Confirm fixed' : 'Close'}
        </Button>
      )}
      {can('edit') && <Button onClick={() => setDialog('edit')}>Update</Button>}
      {can('report-lost') && (
        <Button variant="caution" onClick={() => setReportLost(true)}>
          Report asset lost
        </Button>
      )}
      {can('loaner:issue') && <Button onClick={() => setDialog('loaner')}>Issue loaner</Button>}
      {can('reopen') && (
        <Button leftIcon={<RotateCcw className="size-3.5" aria-hidden />} onClick={() => setConfirm('reopen')}>
          Reopen
        </Button>
      )}
      {(can('status:CANCELLED') || can('cancel')) && (
        <Button variant="danger" onClick={() => setConfirm('cancel')}>
          Cancel ticket
        </Button>
      )}
    </>
  );
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Tickets', href: '/tickets' }, { label: t.displayNumber }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{t.displayNumber}</span>
            <StatusBadge value={t.status} />
            <StatusBadge value={t.priority} />
            {t.type === 'PREVENTIVE' && <Badge>Preventive</Badge>}
          </span>
        }
        description={<span className="break-words">{t.title}</span>}
        actions={actions}
      />
      <div className="mb-4 flex flex-col gap-3">
        <StatusFlow status={t.status} />
        {t.warrantyEnd && (
          <div
            role="status"
            className={cn(
              'flex items-start gap-2 rounded-control border px-3 py-2 text-[13px]',
              t.warrantyActive ? 'border-success/40 bg-success-soft text-success-fg' : 'border-border bg-surface-2 text-fg-muted',
            )}
          >
            {t.warrantyActive ? <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
            <p>
              {t.warrantyActive ? 'Under warranty until ' : 'Warranty ended on '}
              <DateText value={t.warrantyEnd} />.{t.warrantyActive && !t.warrantyClaim && ' Check the vendor claim before paying for a repair.'}
              {t.warrantyClaim && <> Claim {t.warrantyClaimRef ? <span className="font-mono">{t.warrantyClaimRef}</span> : 'opened'}.</>}
            </p>
          </div>
        )}
        {t.asset.disposalPending && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <DisposalPendingBadge />
            {canReadDisposal && t.asset.pendingDisposalId && (
              <Link href={`/disposals/${t.asset.pendingDisposalId}`} className="text-accent hover:underline">
                View disposal
              </Link>
            )}
          </div>
        )}
        {t.loanerOffered && (can('loaner:issue') || (!t.loaner && t.repairLoan?.borrower.id === me?.user.id && ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'].includes(t.status))) && (
          <p className="rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px]">
            {t.repairLoan?.borrower.id === me?.user.id
              ? 'Your loan ended when the asset went into repair. Contact IT if you need the temporary loaner.'
              : `The loan ended when the asset went into repair. A loaner was offered to ${t.loanerRecipient?.name ?? 'the borrower'}.`}
          </p>
        )}
        {t.recommendRetire && !t.asset.disposalPending && t.asset.status === 'IN_REPAIR' && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning-fg">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Retirement is advised. The asset stays in repair until IT proposes a disposal or keeps it in service with a reason.</span>
            </p>
            <span className="flex gap-2">
              {can('retire:propose') && canDispose && (
                <Link
                  href={`/disposals/new?assetId=${t.asset.id}&ticketId=${t.id}`}
                  className="press inline-flex h-8 items-center rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium text-fg hover:bg-surface-2"
                >
                  Propose disposal
                </Link>
              )}
              {can('retire:decline') && <Button onClick={() => setConfirm('decline')}>Keep in service</Button>}
            </span>
          </div>
        )}
        {over && (
          <p className="flex items-center gap-2 text-[13px] text-fg-muted">
            <Clock className="size-3.5" aria-hidden /> Repaired. It closes by itself on <DateText value={t.autoCloseOn} /> unless someone reopens it first.
          </p>
        )}
        {(t.status === 'RESOLVED' || t.status === 'CLOSED') && t.reopenUntil && (
          <p className="text-xs text-fg-subtle">
            Can be reopened until <DateText value={t.reopenUntil} />.
          </p>
        )}
        {t.warnings?.includes('LOANER_COLLECTED') && <p className="text-[13px] text-fg-muted">The loaner was collected and is back in stock.</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Issue</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-3 text-[13px]">
              <p className="max-w-[65ch] whitespace-pre-wrap break-words">{t.issue}</p>
              {t.schedule?.checklist && (
                <div>
                  <p className="text-xs text-fg-muted">Checklist of {t.schedule.title}</p>
                  <p className="whitespace-pre-wrap">{t.schedule.checklist}</p>
                </div>
              )}
              {t.diagnosis && (
                <div>
                  <p className="text-xs text-fg-muted">Diagnosis</p>
                  <p className="max-w-[65ch] whitespace-pre-wrap break-words">{t.diagnosis}</p>
                </div>
              )}
              {t.resolution && (
                <div>
                  <p className="text-xs text-fg-muted">Resolution</p>
                  <p className="max-w-[65ch] whitespace-pre-wrap break-words">{t.resolution}</p>
                </div>
              )}
              {t.cancelReason && (
                <div>
                  <p className="text-xs text-fg-muted">Cancelled because</p>
                  <p className="max-w-[65ch] whitespace-pre-wrap break-words">{t.cancelReason}</p>
                </div>
              )}
            </CardBody>
          </Card>
          <Advice t={t} />
          <Comments t={t} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-3">
                <Row label="Asset">
                  <Link href={`/assets/${t.asset.id}`} className="font-mono text-accent hover:underline">
                    {t.asset.tag}
                  </Link>
                  <span className="block text-xs text-fg-muted">{t.asset.model}</span>
                </Row>
                <Row label="Asset status">
                  <StatusBadge value={t.asset.status} />
                </Row>
                <Row label="Holder">{t.asset.holder?.name}</Row>
                <Row label="Reported by">{t.reportedBy.name}</Row>
                <Row label="Assignee">{t.assignee?.name ?? <span className="text-fg-subtle">Unassigned</span>}</Row>
                <Row label="Vendor">{t.vendor?.name}</Row>
                <Row label="Opened">
                  <DateText value={t.openedAt} withTime />
                </Row>
                <Row label="Repaired">
                  <DateText value={t.resolvedAt} withTime />
                </Row>
                {t.closedAt && (
                  <Row label="Closed">
                    <DateText value={t.closedAt} withTime />
                  </Row>
                )}
                <Row label="Downtime">{t.downtimeHours ? `${t.downtimeHours} hours` : null}</Row>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cost</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid grid-cols-3 gap-3">
                <Row label="Parts">{t.costMasked ? <Money restricted /> : <Money value={t.partsCost} currency={t.currency} />}</Row>
                <Row label="Labour">{t.costMasked ? <Money restricted /> : <Money value={t.labourCost} currency={t.currency} />}</Row>
                <Row label="Total">{t.costMasked ? <Money restricted /> : <Money value={t.totalCost} currency={t.currency} className="font-medium" />}</Row>
              </dl>
              <p className="mt-3 text-xs text-fg-muted">
                This asset: {plural(t.assetHistory.faultCount, 'fault')}
                {t.assetHistory.totalCost !== null && (
                  <>
                    , <Money value={t.assetHistory.totalCost} currency={t.currency} /> in repairs
                  </>
                )}
                {Number(t.assetHistory.downtimeHours) > 0 && `, ${t.assetHistory.downtimeHours} hours down`}.
              </p>
            </CardBody>
          </Card>

          {t.loaner && (
            <Card>
              <CardHeader>
                <CardTitle>Loaner</CardTitle>
                {t.loaner.out ? (
                  <Badge tone="info" icon={<LifeBuoy className="size-3" aria-hidden />}>
                    Out
                  </Badge>
                ) : (
                  <Badge>Returned</Badge>
                )}
              </CardHeader>
              <CardBody className="flex flex-col gap-2 text-[13px]">
                <p>
                  <Link href={`/assets/${t.loaner.assetId}`} className="font-mono text-accent hover:underline">
                    {t.loaner.tag}
                  </Link>{' '}
                  <span className="text-fg-muted">{t.loaner.model}</span>
                </p>
                <p className="text-xs text-fg-muted">
                  {t.loaner.holder ? `With ${t.loaner.holder.name} since ` : 'Issued '}
                  <DateText value={t.loaner.issuedAt} />
                  {t.loaner.returnedAt && (
                    <>
                      , returned <DateText value={t.loaner.returnedAt} />
                    </>
                  )}
                </p>
                {can('loaner:return') && (
                  <div>
                    <Button onClick={() => setConfirm('return-loaner')}>Return loaner to stock</Button>
                  </div>
                )}
              </CardBody>
            </Card>
          )}

          <AttachmentsPanel
            ownerType="TICKET"
            ownerId={t.id}
            kinds={['PHOTO', 'PROOF', 'OTHER']}
            defaultKind="PHOTO"
            title="Photos and documents"
            canUpload={t.status !== 'CLOSED' && t.status !== 'CANCELLED'}
            canRemove={false}
          />
        </div>
      </div>

      {reportLost && <ReportLostDialog asset={t.asset} ticketId={t.id} submit={(body) => ticketsApi.reportLost(t.id, body)} onClose={() => setReportLost(false)} />}
      <EditDialog t={t} open={dialog === 'edit'} onOpenChange={(o) => !o && setDialog(null)} />
      <VendorDialog t={t} open={dialog === 'vendor'} onOpenChange={(o) => !o && setDialog(null)} />
      <ResolveDialog t={t} open={dialog === 'resolve'} onOpenChange={(o) => !o && setDialog(null)} />
      <CloseDialog t={t} open={dialog === 'close'} onOpenChange={(o) => !o && setDialog(null)} />
      <LoanerDialog t={t} open={dialog === 'loaner'} onOpenChange={(o) => !o && setDialog(null)} />

      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Cancel ${t.displayNumber}?`}
        description="The asset goes back to its earlier status and any loaner is collected."
        confirmLabel="Cancel ticket"
        cancelLabel="Keep ticket"
        destructive
        reason
        onConfirm={(reason) => act(() => ticketsApi.cancel(t.id, reason))}
      />
      <ConfirmDialog
        open={confirm === 'reopen'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Reopen ${t.displayNumber}?`}
        description="The ticket goes back to open and the asset returns to repair."
        confirmLabel="Reopen"
        reason
        onConfirm={(reason) => act(() => ticketsApi.reopen(t.id, reason))}
      />
      <ConfirmDialog
        open={confirm === 'decline'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Keep this asset in service?"
        description="The retirement advice is cleared and the asset leaves repair. The reason is kept on the ticket."
        confirmLabel="Keep in service"
        reason
        onConfirm={(reason) => act(() => ticketsApi.declineRetire(t.id, reason))}
      />
      <ConfirmDialog
        open={confirm === 'return-loaner'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Take the loaner back?"
        description={t.loaner ? `${t.loaner.tag} goes back to stock.` : undefined}
        confirmLabel="Return loaner"
        onConfirm={() => act(() => ticketsApi.returnLoaner(t.id))}
      />
    </>
  );
}
