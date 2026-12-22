'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { LinkButton } from '@/components/domain/people/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DateText,
  Dialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  ReasonDialog,
  Select,
  Skeleton,
  StatusBadge,
} from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ApiError } from '@/lib/api/errors';
import { eventsApi, type ClearanceLineRef } from '@/lib/api/people';
import { Can, useCan } from '@/lib/session';
import { plural } from '@/lib/utils';

const NOTE_REQUIRED = ['MISSING', 'WAIVED', 'ESCALATED_HR', 'RETURNED_DAMAGED'];
const LABEL: Record<string, string> = { RETURNED: 'Mark returned', RETURNED_DAMAGED: 'Returned damaged', MISSING: 'Mark missing', WAIVED: 'Waive', ESCALATED_HR: 'Escalate to HR' };
const KIND: Record<string, string> = { ASSET: 'Asset', LOAN: 'Loan', LICENSE_SEAT: 'Software seat' };

function nextStatuses(l: ClearanceLineRef): string[] {
  if (l.kind === 'LICENSE_SEAT') return l.status === 'OPEN' ? ['RETURNED'] : [];
  if (l.status === 'OPEN') return ['RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'];
  if (l.status === 'MISSING') return ['RETURNED', 'RETURNED_DAMAGED', 'WAIVED', 'ESCALATED_HR'];
  return [];
}

export default function ClearancePage() {
  const { eventId } = useParams<{ eventId: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['clearance', eventId], queryFn: () => eventsApi.clearance(eventId) });
  const canManage = useCan('employees.manage');
  const canSign = useCan('clearance.signoff');
  const [line, setLine] = useState<{ l: ClearanceLineRef; status: string } | null>(null);
  const [wipe, setWipe] = useState<{ l: ClearanceLineRef; method: string } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const refresh = () => qc.invalidateQueries({ predicate: (x) => ['clearance', 'clearances', 'employees'].includes(String(x.queryKey[0])) });

  const patch = useMutation({
    mutationFn: (v: { id: string; status: string; note?: string; dataWipeMethod?: string }) => eventsApi.patchLine(v.id, { status: v.status, note: v.note, dataWipeMethod: v.dataWipeMethod }),
    onSuccess: () => {
      notify.success('Line updated');
      setLine(null);
      void refresh();
    },
    onError: (e) => notify.error(e),
  });
  const sign = useMutation({
    mutationFn: (side: 'IT' | 'ADMIN') => eventsApi.signoff(eventId, { side }),
    onSuccess: (_r, side) => {
      notify.success(`${side === 'IT' ? 'IT' : 'Admin'} sign-off recorded`);
      void refresh();
    },
    onError: (e) => notify.error(e),
  });
  const clear = useMutation({
    mutationFn: () => eventsApi.clear(eventId),
    onSuccess: () => {
      notify.success('Clearance complete');
      setClearOpen(false);
      void refresh();
    },
    onError: (e) => {
      setClearOpen(false);
      if (e instanceof ApiError && (e.code === 'CLEARANCE_BLOCKED' || e.code === 'DEPARTURE_OPEN')) notify.error(new Error(`${e.message}. Check the lines and the departure checklist.`));
      else notify.error(e);
      void refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => eventsApi.cancel(eventId, reason),
    onSuccess: () => {
      notify.success('Leaver event cancelled');
      setCancelOpen(false);
      void refresh();
    },
    onError: (e) => notify.error(e),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const e = d?.event;
  const open = !!e && ['PLANNED', 'IN_PROGRESS'].includes(e.status);
  const openLines = d?.lines.filter((l) => l.status === 'OPEN' || l.status === 'MISSING').length ?? 0;
  const blockers: string[] = [];
  if (d && open) {
    if (openLines) blockers.push(`${plural(openLines, 'return line')} still open or missing`);
    if (d.departureOpen) blockers.push(`${plural(d.departureOpen, 'departure item')} still to hand over`);
    if (!d.signoffs.it) blockers.push('IT has not signed off');
    if (!d.signoffs.admin) blockers.push('Admin has not signed off');
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Clearances', href: '/clearances' }, { label: e?.user.name ?? '…' }]}
        title={
          e ? (
            <span className="flex flex-wrap items-center gap-2">
              {e.user.name}
              <StatusBadge value={e.status === 'COMPLETED' ? 'COMPLETED' : e.status} label={e.status === 'COMPLETED' ? 'Cleared' : undefined} />
            </span>
          ) : (
            <Skeleton className="h-6 w-48" />
          )
        }
        description={
          e ? (
            <>
              Last working day <DateText value={e.effectiveDate} />. The account becomes inactive the day after clearance.
            </>
          ) : undefined
        }
        actions={
          e && (
            <>
              <LinkButton href={`/employees/${e.user.id}`}>Open employee</LinkButton>
              {open && (
                <Can perm="employees.manage">
                  <Button variant="danger-ghost" onClick={() => setCancelOpen(true)}>
                    Cancel leaver
                  </Button>
                </Can>
              )}
            </>
          )
        }
      />
      {d && open && blockers.length > 0 && (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">Clear is blocked</p>
            <ul className="list-disc pl-4">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>Return lines</CardTitle>
            {d && <span className="text-xs text-fg-muted tnum">{plural(d.lines.length, 'line')}</span>}
          </CardHeader>
          {!d ? (
            <CardBody>
              <Skeleton className="h-32 w-full" />
            </CardBody>
          ) : d.lines.length === 0 ? (
            <EmptyState title="Nothing to return" description="This person held no assets, loans or seats." />
          ) : (
            <ul className="divide-y divide-border">
              {d.lines.map((l) => {
                const next = nextStatuses(l);
                return (
                  <li key={l.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-[13px]">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words">{l.label || KIND[l.kind]}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
                        {KIND[l.kind]}
                        {l.inRepair && <Badge tone="warning">In open repair</Badge>}
                        {l.kind === 'LICENSE_SEAT' && (
                          <span>
                            {l.seatRevoked ? 'Seat revoked' : 'Seat not revoked yet'}
                            {l.seatAccessRemoved ? ', access removed' : ''}
                          </span>
                        )}
                        {l.closedAt && (
                          <span>
                            closed <DateText value={l.closedAt} withTime />
                          </span>
                        )}
                      </p>
                      {l.note && <p className="mt-1 max-w-[65ch] text-fg-muted">Note: {l.note}</p>}
                    </div>
                    <StatusBadge value={l.status} />
                    {open && next.length > 0 && (
                      <DropdownMenu
                        trigger={
                          <IconButton label={`Actions for ${l.label}`} size="sm">
                            <MoreHorizontal className="size-4" aria-hidden />
                          </IconButton>
                        }
                        entries={next.map((s) => ({
                          key: s,
                          label: l.kind === 'LICENSE_SEAT' ? 'Revoke seat' : LABEL[s],
                          danger: s === 'MISSING',
                          onSelect: () => {
                            if (NOTE_REQUIRED.includes(s)) setLine({ l, status: s });
                            // A returned asset may hold data: IT records how it was wiped before it can go back to stock (BR-216).
                            else if (l.kind === 'ASSET' && s === 'RETURNED') setWipe({ l, method: 'CLEAR' });
                            else patch.mutate({ id: l.id, status: s });
                          },
                        }))}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Sign-off</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-3 text-[13px]">
              {(['it', 'admin'] as const).map((k) => {
                const s = d?.signoffs[k];
                const side = k === 'it' ? 'IT' : 'ADMIN';
                return (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{k === 'it' ? 'IT' : 'Admin'}</p>
                      {s ? (
                        <p className="text-xs text-fg-muted">
                          {s.name}, <DateText value={s.at} withTime />
                        </p>
                      ) : (
                        <p className="text-xs text-fg-subtle">Not signed</p>
                      )}
                    </div>
                    {s ? (
                      <Badge tone="success" icon={<CheckCircle2 className="size-3" aria-hidden />}>
                        Signed
                      </Badge>
                    ) : open && canSign ? (
                      <Button size="sm" loading={sign.isPending && sign.variables === side} onClick={() => sign.mutate(side)}>
                        Sign off as {k === 'it' ? 'IT' : 'Admin'}
                      </Button>
                    ) : (
                      <Badge>Waiting</Badge>
                    )}
                  </div>
                );
              })}
              <p className="text-xs text-fg-subtle">IT and Admin must be two different people.</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Departure checklist</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-2 text-[13px]">
              {!d ? (
                <Skeleton className="h-10" />
              ) : d.departureOpen > 0 ? (
                <p>{plural(d.departureOpen, 'item')} to hand over: reports, departments, tickets, licenses and approvals.</p>
              ) : (
                <p className="text-success-fg">Nothing left to hand over.</p>
              )}
              {e && canManage && <LinkButton href={`/employees/${e.user.id}/leaver/reassign?event=${e.id}`}>Open departure checklist</LinkButton>}
            </CardBody>
          </Card>
          {open && canSign && (
            <Button variant="primary" size="lg" disabled={!d?.canClear} onClick={() => setClearOpen(true)} aria-describedby={blockers.length ? 'clear-help' : undefined}>
              Clear {e?.user.name.split(' ')[0] ?? ''}
            </Button>
          )}
          {blockers.length > 0 && (
            <p id="clear-help" className="-mt-2 text-xs text-fg-subtle">
              Clear unlocks when every blocker above is resolved.
            </p>
          )}
          {e?.status === 'COMPLETED' && (
            <p className="text-[13px] text-success-fg">
              Cleared <DateText value={e.completedAt} withTime />.
            </p>
          )}
          {e && (
            <p className="text-xs text-fg-subtle">
              See every step of this event in the{' '}
              <Link className="underline" href={`/audit/entities/employee_event/${e.id}`}>
                audit history
              </Link>
              .
            </p>
          )}
        </div>
      </div>
      <Dialog
        open={wipe !== null}
        onOpenChange={(o) => !o && setWipe(null)}
        title={wipe ? `Mark returned: ${wipe.l.label}` : ''}
        description="Laptops, Macs, PCs, phones and drives must be wiped before they go back to stock. Pick how it was wiped, or Not applicable for an item that holds no data."
        footer={
          <>
            <Button onClick={() => setWipe(null)}>Cancel</Button>
            <Button variant="primary" loading={patch.isPending} onClick={() => wipe && patch.mutate({ id: wipe.l.id, status: 'RETURNED', dataWipeMethod: wipe.method })}>
              Mark returned
            </Button>
          </>
        }
      >
        <Select
          aria-label="Data wipe"
          value={wipe?.method ?? 'CLEAR'}
          onValueChange={(v) => wipe && setWipe({ ...wipe, method: v ?? 'CLEAR' })}
          options={[
            { value: 'CLEAR', label: 'Cleared and re-imaged' },
            { value: 'PURGE', label: 'Purged' },
            { value: 'DESTROY', label: 'Destroyed' },
            { value: 'NOT_APPLICABLE', label: 'Not applicable' },
          ]}
        />
      </Dialog>
      <ReasonDialog
        open={line !== null}
        onOpenChange={(o) => !o && setLine(null)}
        title={line ? `${LABEL[line.status]}: ${line.l.label}` : ''}
        description={
          line?.status === 'MISSING'
            ? 'The line stays open until HR has reviewed the loss. The asset is flagged for loss review and a write-off is sent for approval to the line manager and then the Finance head.'
            : 'Your note is saved on the line and the audit row.'
        }
        confirmLabel={line ? LABEL[line.status] : 'Confirm'}
        reasonLabel="Note"
        loading={patch.isPending}
        destructive={line?.status === 'MISSING'}
        onConfirm={(note) => {
          if (line) patch.mutate({ id: line.l.id, status: line.status, note });
        }}
      />
      <ReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancel the leaver event for ${e?.user.name ?? ''}?`}
        description="The person goes back to active and the return request is cancelled."
        confirmLabel="Cancel leaver"
        cancelLabel="Keep"
        loading={cancel.isPending}
        onConfirm={(r) => cancel.mutate(r)}
      />
      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={`Clear ${e?.user.name ?? ''}?`}
        description="This completes the offboarding. The account becomes inactive the day after the last working day. It cannot be undone."
        confirmLabel="Clear"
        destructive
        loading={clear.isPending}
        onConfirm={() => clear.mutate()}
      />
    </>
  );
}
