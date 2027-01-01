'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCheck, FileWarning, Laptop, RotateCcw, ScanLine, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { ReportLostDialog } from '@/components/disposals/report-lost-dialog';
import { AcknowledgeLoanDialog, ExtendDialog } from '@/components/loans/loan-dialogs';
import { Badge, Button, Card, CardBody, DateText, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge, Tabs, notify } from '@/components/ui';
import type { Loan } from '@/lib/api/loans';
import { assetsApi, type Asset, type Assignment, type MyItems } from '@/lib/api/assets';
import { useCan } from '@/lib/session';
import { plural } from '@/lib/utils';
import { MySeats } from '@/components/licenses/my-seats';
import { AcknowledgeDialog, ReturnDialog, ReturnReceiptDialog } from './assignment-dialogs';

type Hw = MyItems['hardware'][number];

/** SCR-09: everything I hold. Phone first: one column of cards, big touch targets. */
export function MyItemsScreen() {
  const tab = useSearchParams().get('tab');
  const q = useQuery({ queryKey: ['my-items'], queryFn: assetsApi.myItems });
  const canReturn = useCan('assets.assign');
  const canFault = useCan('tickets.create');
  const [ack, setAck] = useState<Hw | null>(null);
  const [ret, setRet] = useState<{ asset: Asset } | null>(null);
  const [receipt, setReceipt] = useState<{ asset: Asset; assignment: Assignment } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lost, setLost] = useState<Hw | null>(null);
  const [extend, setExtend] = useState<Loan | null>(null);
  const [ackLoan, setAckLoan] = useState<{ id: string; tag: string } | null>(null);

  const startReturn = async (h: Hw) => {
    setBusy(h.assetId);
    try {
      setRet({ asset: await assetsApi.get(h.assetId) });
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(null);
    }
  };

  const hw = q.data?.hardware ?? [];
  const pending = hw.filter((h) => h.needsAcknowledgement).length;

  const hardware = q.isPending ? (
    <div className="grid gap-3 sm:grid-cols-2">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-36 w-full" />
      ))}
    </div>
  ) : q.isError ? (
    <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  ) : hw.length === 0 ? (
    <EmptyState title="Nothing assigned to you" description="When IT hands you a device it shows up here." icon={<Laptop aria-hidden />} />
  ) : (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {hw.map((h) => (
        <li key={h.assignmentId}>
          <Card className="h-full">
            <CardBody className="flex h-full flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[13px] font-medium">{h.tag}</p>
                  <p className="break-words text-sm font-semibold">{[h.manufacturer, h.model].filter(Boolean).join(' ')}</p>
                  <p className="text-xs text-fg-muted">{h.category}</p>
                </div>
                <StatusBadge value={h.condition} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-[13px]">
                <div>
                  <dt className="text-xs text-fg-muted">Assigned</dt>
                  <dd>
                    <DateText value={h.assignedAt} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Warranty end</dt>
                  <dd>
                    <DateText value={h.warrantyEnd} />
                  </dd>
                </div>
                {h.expectedReturnAt && (
                  <div>
                    <dt className="text-xs text-fg-muted">Return by</dt>
                    <dd>
                      <DateText value={h.expectedReturnAt} />
                    </dd>
                  </div>
                )}
              </dl>
              {h.disposalPending && (
                <div>
                  <DisposalPendingBadge />
                </div>
              )}
              {h.lossReviewPending && (
                <Badge tone="warning" className="self-start">
                  Loss under review
                </Badge>
              )}
              {h.needsAcknowledgement ? (
                <Badge tone="warning" className="self-start">
                  Waiting for your acknowledgement
                </Badge>
              ) : (
                <Badge tone="success" className="self-start">
                  Acknowledged
                </Badge>
              )}
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                {h.needsAcknowledgement && (
                  <Button variant="primary" size="lg" className="flex-1" leftIcon={<CheckCheck className="size-4" aria-hidden />} onClick={() => setAck(h)}>
                    Acknowledge
                  </Button>
                )}
                {canReturn && !h.disposalPending && !h.lossReviewPending && (
                  <Button size="lg" loading={busy === h.assetId} leftIcon={<RotateCcw className="size-4" aria-hidden />} onClick={() => void startReturn(h)}>
                    Return
                  </Button>
                )}
                {!canReturn && !h.disposalPending && !h.lossReviewPending && h.status === 'ASSIGNED' && (
                  <Link
                    href={`/requests/new?type=RETURN&assetId=${h.assetId}&tag=${encodeURIComponent(h.tag)}&model=${encodeURIComponent(h.model)}`}
                    className="press hit-slop inline-flex h-10 flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"
                  >
                    <RotateCcw className="size-4" aria-hidden /> Return
                  </Link>
                )}
                {canFault && (
                  <Link
                    href={`/tickets/new?assetId=${h.assetId}`}
                    className="press hit-slop inline-flex h-10 flex-1 shrink-0 items-center whitespace-nowrap justify-center gap-1.5 rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"
                  >
                    <Wrench className="size-4" aria-hidden /> Report fault
                  </Link>
                )}
                {h.status === 'ASSIGNED' && !h.disposalPending && !h.lossReviewPending && (
                  <Button variant="caution" size="lg" leftIcon={<FileWarning className="size-4" aria-hidden />} onClick={() => setLost(h)}>
                    Report lost
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>
        </li>
      ))}
    </ul>
  );

  const loanList = q.data?.loans ?? [];
  const loans =
    loanList.length === 0 ? (
      <EmptyState
        title="No loans"
        description="Items you borrow from the shared pool are listed here."
        action={
          <Link href="/loans/reservations" className="press inline-flex h-9 items-center rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium hover:bg-surface-2">
            Reserve a pool asset
          </Link>
        }
      />
    ) : (
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {loanList.map((l) => (
          <li key={l.loanId}>
            <Card className="h-full">
              <CardBody className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[13px] font-medium">{l.tag}</p>
                    <p className="text-sm font-semibold break-words">{[l.manufacturer, l.model].filter(Boolean).join(' ')}</p>
                  </div>
                  <StatusBadge value={l.overdue ? 'OVERDUE' : l.status} />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-[13px]">
                  <div>
                    <dt className="text-xs text-fg-muted">Borrowed</dt>
                    <dd>
                      <DateText value={l.loanedAt} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-fg-muted">{l.status === 'RESERVED' ? 'Collect before' : 'Due back'}</dt>
                    <dd>
                      <DateText value={l.status === 'RESERVED' ? l.holdExpiresAt : l.dueAt} />
                    </dd>
                  </div>
                </dl>
                {l.overdue && <p className="text-[13px] text-danger">This loan is overdue. Please return it to IT today.</p>}
                {l.status === 'RESERVED' && <p className="text-[13px] text-fg-muted">Held for you at the IT desk.</p>}
                {l.disposalPending && (
                  <div>
                    <DisposalPendingBadge />
                  </div>
                )}
                {l.lossReviewPending && (
                  <Badge tone="warning" className="self-start">
                    Loss under review
                  </Badge>
                )}
                {['ACTIVE', 'EXTENDED', 'OVERDUE'].includes(l.status) && !l.lossReviewPending && !l.disposalPending && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {l.needsAcknowledgement && (
                      <Button size="lg" variant="primary" onClick={() => setAckLoan({ id: l.loanId, tag: l.tag })}>
                        Acknowledge receipt
                      </Button>
                    )}
                    {!l.overdue && l.extensionCount === 0 && (
                      <Button size="lg" onClick={() => setExtend({ id: l.loanId, assetTag: l.tag } as Loan)}>
                        Ask for an extension
                      </Button>
                    )}
                    {canFault && (
                      <Link
                        href={`/tickets/new?assetId=${l.assetId}`}
                        className="press hit-slop inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"
                      >
                        <Wrench className="size-4" aria-hidden /> Report fault
                      </Link>
                    )}
                    <p className="basis-full text-xs text-fg-muted">Contact IT to report a lost pool asset.</p>
                  </div>
                )}
              </CardBody>
            </Card>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <PageHeader
        title="My items"
        description={q.data ? (pending ? `${plural(pending, 'item')} waiting for your acknowledgement.` : `You hold ${plural(hw.length, 'item')}.`) : undefined}
        actions={
          <Link href="/scan" className="press hit-slop inline-flex h-10 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2">
            <ScanLine className="size-4" aria-hidden /> Scan a label
          </Link>
        }
      />
      <Tabs
        defaultValue={tab === 'loans' || tab === 'seats' ? tab : undefined}
        items={[
          { value: 'hardware', label: `Hardware${q.data ? ` (${hw.length})` : ''}`, content: hardware },
          {
            value: 'seats',
            label: `Software seats${q.data ? ` (${q.data.licenseSeats.length})` : ''}`,
            content: <MySeats seats={q.data?.licenseSeats ?? []} />,
          },
          {
            value: 'loans',
            label: `Loans${q.data ? ` (${q.data.loans.length})` : ''}`,
            content: loans,
          },
        ]}
      />
      {lost && <ReportLostDialog asset={{ id: lost.assetId, tag: lost.tag }} onClose={() => setLost(null)} />}
      <ExtendDialog loan={extend} onClose={() => setExtend(null)} />
      {ackLoan && <AcknowledgeLoanDialog loanId={ackLoan.id} tag={ackLoan.tag} onClose={() => setAckLoan(null)} />}
      {ack && <AcknowledgeDialog open onOpenChange={(o) => !o && setAck(null)} assetId={ack.assetId} tag={ack.tag} condition={ack.condition} />}
      {ret && <ReturnDialog asset={ret.asset} open onOpenChange={(o) => !o && setRet(null)} onDone={(assignment) => setReceipt({ asset: ret.asset, assignment })} />}
      {receipt && <ReturnReceiptDialog asset={receipt.asset} assignment={receipt.assignment} onOpenChange={() => setReceipt(null)} />}
    </>
  );
}
