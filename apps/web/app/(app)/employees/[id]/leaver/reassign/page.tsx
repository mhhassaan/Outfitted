'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import { LinkButton, PersonPicker } from '@/components/domain/people/shared';
import type { ComboboxOption } from '@/components/ui';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, Checkbox, EmptyState, ErrorState, Field, PageHeader, Skeleton, Textarea } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { eventsApi, type DepartureChecklist, type DepartureReassignBody, type Replacement } from '@/lib/api/people';
import { plural } from '@/lib/utils';

type Pick = Record<string, ComboboxOption | null>;

function Section({ title, count, done, children }: { title: string; count: number; done: number; children: ReactNode }) {
  if (count === 0 && done === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {count === 0 ? (
          <Badge tone="success" icon={<CheckCircle2 className="size-3" aria-hidden />}>
            All handed over
          </Badge>
        ) : (
          <Badge tone="warning">{count} to do</Badge>
        )}
      </CardHeader>
      {count > 0 && <CardBody className="flex flex-col gap-3">{children}</CardBody>}
    </Card>
  );
}

function Row({ label, sub, children }: { label: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-center gap-2 sm:grid-cols-[1fr_16rem]">
      <div className="min-w-0 text-[13px]">
        <p className="font-medium break-words">{label}</p>
        {sub && <p className="text-xs text-fg-muted">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const rep = (r: Replacement) => (r ? { value: r.userId, label: r.name } : null);

function Checklist({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['departure', eventId], queryFn: () => eventsApi.departure(eventId) });
  const [pick, setPick] = useState<Pick>({});
  const [toManager, setToManager] = useState(true);
  const [noHead, setNoHead] = useState<Record<string, string | undefined>>({});
  const [approver, setApprover] = useState<ComboboxOption | null>(null);
  const set = (k: string) => (v: ComboboxOption | null) => setPick((p) => ({ ...p, [k]: v }));

  const m = useMutation({
    mutationFn: (b: DepartureReassignBody) => eventsApi.reassign(eventId, b),
    onSuccess: (r) => {
      qc.setQueryData(['departure', eventId], r.checklist);
      void qc.invalidateQueries({ queryKey: ['clearance'] });
      setPick({});
      setNoHead({});
      notify.success(r.remaining === 0 ? 'Everything is handed over' : `${plural(r.remaining, 'item')} still to do`);
    },
    onError: (e) => notify.error(e),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d: DepartureChecklist | undefined = q.data;
  if (!d) return <Skeleton className="h-64 w-full" />;
  const open = (r: Replacement) => !r;
  const reports = d.reports.filter((r) => open(r.replacement));
  const depts = d.departmentsHeaded.filter((x) => !x.replacement);
  const tickets = d.tickets.filter((x) => open(x.replacement));
  const licenses = d.licenses.filter((x) => open(x.replacement));
  const stock = d.stockContacts.filter((x) => open(x.replacement));
  const approvals = d.pendingApprovals.filter((x) => open(x.replacement));

  const build = (): DepartureReassignBody => {
    const b: DepartureReassignBody = {};
    if (reports.length) {
      if (toManager && reports.every((r) => r.suggested)) b.reportsToLeaversManager = true;
      else b.reports = reports.filter((r) => pick[`r${r.userId}`]).map((r) => ({ userId: r.userId, newManagerId: pick[`r${r.userId}`]!.value }));
    }
    b.departments = depts
      .filter((x) => pick[`d${x.departmentId}`] || noHead[x.departmentId] !== undefined)
      .map((x) => ({ departmentId: x.departmentId, newHeadId: pick[`d${x.departmentId}`]?.value ?? null, reason: pick[`d${x.departmentId}`] ? undefined : noHead[x.departmentId] }));
    b.tickets = tickets.filter((x) => pick[`t${x.ticketId}`]).map((x) => ({ ticketId: x.ticketId, assigneeId: pick[`t${x.ticketId}`]!.value }));
    b.licenses = licenses.filter((x) => pick[`l${x.licenseId}`]).map((x) => ({ licenseId: x.licenseId, newOwnerId: pick[`l${x.licenseId}`]!.value }));
    b.stockContacts = stock.filter((x) => pick[`s${x.stockLocationId}`]).map((x) => ({ stockLocationId: x.stockLocationId, newContactId: pick[`s${x.stockLocationId}`]!.value }));
    if (approver && approvals.length) b.approvalsTo = approver.value;
    for (const k of ['departments', 'tickets', 'licenses', 'stockContacts'] as const) if (!b[k]?.length) delete b[k];
    return b;
  };
  const body = build();
  const nothing = Object.keys(body).length === 0;
  const badHead = (body.departments ?? []).some((x) => !x.newHeadId && (x.reason?.trim().length ?? 0) < 10);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div
        role="status"
        className={`rounded-control border px-3 py-2 text-[13px] ${d.open === 0 ? 'border-success-border bg-success-bg text-success-fg' : 'border-warning-border bg-warning-bg text-warning-fg'}`}
      >
        {d.open === 0 ? 'Nothing is left to hand over. The clearance can be completed.' : `${plural(d.open, 'item')} must be handed over before the person can be cleared.`}
      </div>

      <Section title="Direct reports" count={reports.length} done={d.reports.length - reports.length}>
        {reports.every((r) => r.suggested) && (
          <Checkbox label={`Move all ${plural(reports.length, 'report')} to the leaver's manager (${reports[0]?.suggested?.name})`} checked={toManager} onCheckedChange={setToManager} />
        )}
        {(!toManager || !reports.every((r) => r.suggested)) &&
          reports.map((r) => (
            <Row key={r.userId} label={r.name}>
              <PersonPicker aria-label={`New manager of ${r.name}`} value={pick[`r${r.userId}`] ?? rep(r.suggested)} onChange={set(`r${r.userId}`)} />
            </Row>
          ))}
      </Section>
      <Section title="Departments headed" count={depts.length} done={d.departmentsHeaded.length - depts.length}>
        {depts.map((x) => (
          <div key={x.departmentId} className="flex flex-col gap-2">
            <Row label={x.name} sub="New head">
              <PersonPicker aria-label={`New head of ${x.name}`} value={pick[`d${x.departmentId}`] ?? null} onChange={set(`d${x.departmentId}`)} />
            </Row>
            {!pick[`d${x.departmentId}`] && (
              <Field label="Or leave without a head: reason" hint="At least 10 characters.">
                {({ id }) => <Textarea id={id} rows={2} value={noHead[x.departmentId] ?? ''} onChange={(e) => setNoHead((n) => ({ ...n, [x.departmentId]: e.target.value || undefined }))} />}
              </Field>
            )}
          </div>
        ))}
      </Section>
      <Section title="Open tickets" count={tickets.length} done={d.tickets.length - tickets.length}>
        {tickets.map((x) => (
          <Row key={x.ticketId} label={`#${x.number} ${x.title}`} sub={`on ${x.assetTag}`}>
            <PersonPicker aria-label={`New assignee of ticket ${x.number}`} value={pick[`t${x.ticketId}`] ?? null} onChange={set(`t${x.ticketId}`)} />
          </Row>
        ))}
      </Section>
      <Section title="Licenses owned" count={licenses.length} done={d.licenses.length - licenses.length}>
        {licenses.map((x) => (
          <Row key={x.licenseId} label={x.name}>
            <PersonPicker aria-label={`New owner of ${x.name}`} value={pick[`l${x.licenseId}`] ?? null} onChange={set(`l${x.licenseId}`)} />
          </Row>
        ))}
      </Section>
      <Section title="Stock contacts" count={stock.length} done={d.stockContacts.length - stock.length}>
        {stock.map((x) => (
          <Row key={x.stockLocationId} label={x.name}>
            <PersonPicker aria-label={`New contact of ${x.name}`} value={pick[`s${x.stockLocationId}`] ?? null} onChange={set(`s${x.stockLocationId}`)} />
          </Row>
        ))}
      </Section>
      <Section title="Approval steps" count={approvals.length} done={d.pendingApprovals.length - approvals.length}>
        <p className="text-[13px] text-fg-muted">{plural(approvals.length, 'pending or escalated step')} will go to one active approver.</p>
        <PersonPicker aria-label="Approver who takes the steps" value={approver} onChange={setApprover} extra={{ status: 'ACTIVE' }} />
      </Section>
      {(d.openRequests.length > 0 || d.reservations.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Cancelled automatically</CardTitle>
          </CardHeader>
          <CardBody className="flex flex-col gap-1 text-[13px]">
            {d.openRequests.map((r) => (
              <p key={r.requestId}>
                Request #{r.number} ({r.status.toLowerCase()}): {r.action}
              </p>
            ))}
            {d.reservations.map((r) => (
              <p key={r.reservationId}>
                Reservation for {r.model}: {r.action}
              </p>
            ))}
          </CardBody>
        </Card>
      )}
      {d.open === 0 &&
        d.reports.length + d.departmentsHeaded.length + d.tickets.length + d.licenses.length + d.stockContacts.length + d.pendingApprovals.length + d.openRequests.length + d.reservations.length ===
          0 && <EmptyState title="No responsibilities to hand over" description="This person had no reports, departments, tickets, licenses or approvals." />}
      <div className="sticky bottom-3 flex flex-wrap justify-end gap-2 rounded-card border border-border bg-surface p-3 shadow-[var(--shadow-float)]">
        <LinkButton href={`/clearances/${eventId}`}>Back to clearance</LinkButton>
        <Button variant="primary" disabled={nothing || badHead || d.open === 0} loading={m.isPending} onClick={() => m.mutate(body)}>
          Apply handover
        </Button>
      </div>
    </div>
  );
}

function Screen() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const fromUrl = sp.get('event');
  const found = useQuery({ queryKey: ['events', 'leaver-of', id], queryFn: () => eventsApi.list({ userId: id, type: 'LEAVER', pageSize: 5 }), enabled: !fromUrl });
  const eventId = fromUrl ?? found.data?.items.find((e) => ['PLANNED', 'IN_PROGRESS'].includes(e.status))?.id ?? found.data?.items[0]?.id;
  return (
    <>
      <PageHeader
        title="Departure checklist"
        description="Hand over the leaver's reports, departments, tickets, licenses, stock contacts and approvals. Everything happens in one step, or not at all."
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: 'Employee', href: `/employees/${id}` }, { label: 'Departure checklist' }]}
      />
      {eventId ? (
        <Checklist eventId={eventId} />
      ) : found.isPending ? (
        <Skeleton className="h-64 max-w-4xl" />
      ) : (
        <EmptyState title="No leaver event" description="Start a leaver for this person first." />
      )}
    </>
  );
}

export default function ReassignPage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
