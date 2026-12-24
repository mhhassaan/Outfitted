'use client';

import { useQuery } from '@tanstack/react-query';
import { FileDown, History, LogOut, Pencil, Shuffle } from 'lucide-react';
import Link from 'next/link';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { LinkButton, Pair, PersonLink } from '@/components/domain/people/shared';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, DateText, EmptyState, ErrorState, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { employeesApi, type EmployeeDetail } from '@/lib/api/people';
import { Can, useCan } from '@/lib/session';
import { plural, sentenceCase } from '@/lib/utils';

function Holdings({ d }: { d: EmployeeDetail }) {
  const h = d.holdings;
  const none = !h.assets.length && !h.seats.length && !h.loans.length && !h.openTickets.length;
  const showCost = h.assets.some((a) => a.cost !== undefined);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Holdings</CardTitle>
        <span className="text-xs text-fg-muted tnum">
          {plural(h.assets.length, 'asset')}, {plural(h.seats.length, 'seat')}, {plural(h.loans.length, 'loan')}
        </span>
      </CardHeader>
      {none ? (
        <EmptyState title="Holds nothing" description="No assets, software seats, loans or open tickets are attached to this person." />
      ) : (
        <CardBody className="flex flex-col gap-5">
          {h.assets.length > 0 && (
            <section aria-label="Assets">
              <h3 className="mb-1.5 text-xs font-medium text-fg-muted">Assets</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="text-left text-xs text-fg-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Tag</th>
                      <th className="py-1 pr-3 font-medium">Model</th>
                      <th className="py-1 pr-3 font-medium">Serial</th>
                      <th className="py-1 pr-3 font-medium">Since</th>
                      <th className="py-1 pr-3 font-medium">Status</th>
                      {showCost && <th className="py-1 text-right font-medium">Cost</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {h.assets.map((a) => (
                      <tr key={a.assignmentId} className="border-t border-border">
                        <td className="py-1.5 pr-3">
                          <Link className="font-mono text-xs text-accent hover:underline" href={`/assets/${a.assetId}`}>
                            {a.tag}
                          </Link>
                        </td>
                        <td className="py-1.5 pr-3">
                          {a.itemModel}
                          {a.deskBound && <Badge className="ml-1.5">Desk-bound</Badge>}
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-xs">{a.serial ?? '—'}</td>
                        <td className="py-1.5 pr-3">
                          <DateText value={a.assignedAt} />
                        </td>
                        <td className="py-1.5 pr-3">
                          <span className="flex flex-wrap gap-1">
                            <StatusBadge value={a.status} />
                            {a.disposalPending && <DisposalPendingBadge />}
                          </span>
                        </td>
                        {showCost && (
                          <td className="py-1.5 text-right">
                            <Money value={a.cost} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {h.seats.length > 0 && (
            <section aria-label="Software seats">
              <h3 className="mb-1.5 text-xs font-medium text-fg-muted">Software seats</h3>
              <ul className="divide-y divide-border text-[13px]">
                {h.seats.map((s) => (
                  <li key={s.seatId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>{s.product}</span>
                    <span className="text-fg-muted">
                      since <DateText value={s.assignedAt} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {h.loans.length > 0 && (
            <section aria-label="Loans">
              <h3 className="mb-1.5 text-xs font-medium text-fg-muted">Loans</h3>
              <ul className="divide-y divide-border text-[13px]">
                {h.loans.map((l) => (
                  <li key={l.loanId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>
                      <Link className="font-mono text-xs text-accent hover:underline" href={`/assets/${l.assetId}`}>
                        {l.tag}
                      </Link>{' '}
                      {l.itemModel}
                    </span>
                    <span className="flex items-center gap-2 text-fg-muted">
                      due <DateText value={l.dueAt} />
                      <StatusBadge value={l.status} />
                      {l.disposalPending && <DisposalPendingBadge />}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {h.openTickets.length > 0 && (
            <section aria-label="Open tickets">
              <h3 className="mb-1.5 text-xs font-medium text-fg-muted">Open tickets</h3>
              <ul className="divide-y divide-border text-[13px]">
                {h.openTickets.map((t) => (
                  <li key={t.ticketId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>
                      <span className="font-mono text-xs">#{t.number}</span> {t.title} <span className="text-fg-subtle">on {t.assetTag}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge>{sentenceCase(t.role)}</Badge>
                      <StatusBadge value={t.status} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </CardBody>
      )}
    </Card>
  );
}

function Timeline({ d }: { d: EmployeeDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Events</CardTitle>
      </CardHeader>
      {d.events.length === 0 ? (
        <EmptyState title="No events yet" description="Joiner, mover and leaver events appear here." />
      ) : (
        <ol className="p-4">
          {d.events.map((e) => (
            <li key={e.id} className="relative flex gap-3 pb-4 pl-4 last:pb-0 before:absolute before:top-1.5 before:bottom-0 before:left-[3px] before:w-px before:bg-border last:before:hidden">
              <span className="absolute top-1.5 left-0 size-[7px] rounded-full bg-accent" aria-hidden />
              <div className="min-w-0 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  {e.type === 'LEAVER' ? (
                    <Link href={`/clearances/${e.id}`} className="font-medium hover:underline">
                      {sentenceCase(e.type)}
                    </Link>
                  ) : (
                    <span className="font-medium">{sentenceCase(e.type)}</span>
                  )}
                  <StatusBadge value={e.status} />
                </div>
                <p className="text-fg-muted">
                  Effective <DateText value={e.effectiveDate} />
                  {e.completedAt && (
                    <>
                      {' '}
                      , completed <DateText value={e.completedAt} withTime />
                    </>
                  )}
                </p>
                {e.type === 'JOINER' && e.status !== 'CANCELLED' && (e.requests ?? []).length === 0 && (
                  <p className="text-warning-fg">No kit request was made. The kit for this department and employment type has no items.</p>
                )}
                {(e.requests ?? []).map((r) => (
                  <p key={r.id} className="flex flex-wrap items-center gap-2 text-fg-muted">
                    <Link href={`/requests/${r.id}`} className="hover:underline">
                      Request {r.number}
                    </Link>
                    <StatusBadge value={r.status} />
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export default function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ['employees', 'detail', id], queryFn: () => employeesApi.detail(id) });
  const [pdfBusy, setPdfBusy] = useState(false);
  const canAudit = useCan('audit.read');
  const canManage = useCan('employees.manage');

  const openSheet = async () => {
    setPdfBusy(true);
    try {
      const blob = await employeesApi.sheetPdf(id);
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
    } catch (e) {
      notify.error(e, 'Could not make the holdings sheet');
    } finally {
      setPdfBusy(false);
    }
  };

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const openLeaver = d?.events.find((e) => e.type === 'LEAVER' && ['PLANNED', 'IN_PROGRESS'].includes(e.status));
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: d?.name ?? 'Employee' }]}
        title={
          d ? (
            <span className="flex flex-wrap items-center gap-2 break-words">
              {d.name}
              <StatusBadge value={d.status} />
            </span>
          ) : (
            <Skeleton className="h-6 w-56" />
          )
        }
        description={d ? `${d.jobTitle ?? 'No job title'} · ${d.employeeCode}` : undefined}
        actions={
          d && (
            <>
              <Button onClick={() => void openSheet()} loading={pdfBusy} leftIcon={<FileDown className="size-3.5" aria-hidden />}>
                Holdings sheet
              </Button>
              {canAudit && (
                <LinkButton href={`/audit/users/${d.id}`} leftIcon={<History className="size-3.5" aria-hidden />}>
                  Activity
                </LinkButton>
              )}
              <Can perm="employees.manage">
                <LinkButton href={`/employees/${d.id}/edit`} leftIcon={<Pencil className="size-3.5" aria-hidden />}>
                  Edit
                </LinkButton>
                {d.status === 'ACTIVE' && (
                  <LinkButton href={`/employees/${d.id}/mover`} leftIcon={<Shuffle className="size-3.5" aria-hidden />}>
                    Start mover
                  </LinkButton>
                )}
                {d.status === 'ACTIVE' && (
                  <LinkButton href={`/employees/${d.id}/leaver`} variant="danger" leftIcon={<LogOut className="size-3.5" aria-hidden />}>
                    Start leaver
                  </LinkButton>
                )}
              </Can>
            </>
          )
        }
      />
      {openLeaver && canManage && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
          <span>
            This person is leaving on <DateText value={openLeaver.effectiveDate} />. Clearance is open.
          </span>
          <Link href={`/clearances/${openLeaver.id}`} className="font-medium underline">
            Open clearance
          </Link>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
            </CardHeader>
            <CardBody>
              {!d ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-3">
                  <Pair label="Email" className="col-span-2">
                    <a className="text-accent hover:underline" href={`mailto:${d.email}`}>
                      {d.email}
                    </a>
                  </Pair>
                  <Pair label="Phone">{d.phone ?? '—'}</Pair>
                  <Pair label="Type">{sentenceCase(d.employmentType)}</Pair>
                  <Pair label="Department">{d.department?.name ?? '—'}</Pair>
                  <Pair label="Manager">{d.manager ? <PersonLink id={d.manager.id} name={d.manager.name} /> : '—'}</Pair>
                  <Pair label="Floor">{d.floor.name}</Pair>
                  <Pair label="Desk">
                    {d.desk?.name ?? '—'}
                    {d.deskOnOtherFloor && (
                      <Badge tone="info" className="ml-1.5">
                        Other floor
                      </Badge>
                    )}
                  </Pair>
                  <Pair label="Joined">
                    <DateText value={d.joinedAt} />
                  </Pair>
                  <Pair label={d.status === 'ACTIVE' ? 'Last day' : 'Last working day'}>
                    <DateText value={d.leftAt} />
                  </Pair>
                  {d.employmentType !== 'EMPLOYEE' && (
                    <Pair label="Contract ends" className="col-span-2">
                      <DateText value={d.contractEndsAt} />
                    </Pair>
                  )}
                </dl>
              )}
            </CardBody>
          </Card>
          {d && <Timeline d={d} />}
        </div>
        {d ? <Holdings d={d} /> : <Skeleton className="h-64 w-full" />}
      </div>
    </>
  );
}
