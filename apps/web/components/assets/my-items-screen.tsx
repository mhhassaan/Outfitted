'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCheck, Laptop, RotateCcw, ScanLine, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, CardBody, DateText, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge, Tabs, notify } from '@/components/ui';
import { assetsApi, type Asset, type Assignment, type MyItems } from '@/lib/api/assets';
import { useCan } from '@/lib/session';
import { plural } from '@/lib/utils';
import { AcknowledgeDialog, ReturnDialog, ReturnReceiptDialog } from './assignment-dialogs';

type Hw = MyItems['hardware'][number];

/** SCR-09: everything I hold. Phone first: one column of cards, big touch targets. */
export function MyItemsScreen() {
  const q = useQuery({ queryKey: ['my-items'], queryFn: assetsApi.myItems });
  const canReturn = useCan('assets.assign');
  const [ack, setAck] = useState<Hw | null>(null);
  const [ret, setRet] = useState<{ asset: Asset } | null>(null);
  const [receipt, setReceipt] = useState<{ asset: Asset; assignment: Assignment } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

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
                {canReturn && (
                  <Button size="lg" loading={busy === h.assetId} leftIcon={<RotateCcw className="size-4" aria-hidden />} onClick={() => void startReturn(h)}>
                    Return
                  </Button>
                )}
                <Link
                  href={`/tickets/new?assetId=${h.assetId}`}
                  className="press inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"
                >
                  <Wrench className="size-4" aria-hidden /> Report fault
                </Link>
              </div>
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
          <Link href="/scan" className="press inline-flex h-10 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2">
            <ScanLine className="size-4" aria-hidden /> Scan a label
          </Link>
        }
      />
      <Tabs
        items={[
          { value: 'hardware', label: `Hardware${q.data ? ` (${hw.length})` : ''}`, content: hardware },
          {
            value: 'seats',
            label: `Software seats${q.data ? ` (${q.data.licenseSeats.length})` : ''}`,
            content: <EmptyState title="No software seats" description="Licence seats assigned to you will be listed here." />,
          },
          {
            value: 'loans',
            label: `Loans${q.data ? ` (${q.data.loans.length})` : ''}`,
            content: <EmptyState title="No loans" description="Items you borrow from the loan pool will be listed here." />,
          },
        ]}
      />
      {ack && <AcknowledgeDialog open onOpenChange={(o) => !o && setAck(null)} assetId={ack.assetId} tag={ack.tag} condition={ack.condition} />}
      {ret && <ReturnDialog asset={ret.asset} open onOpenChange={(o) => !o && setRet(null)} onDone={(assignment) => setReceipt({ asset: ret.asset, assignment })} />}
      {receipt && <ReturnReceiptDialog asset={receipt.asset} assignment={receipt.assignment} onOpenChange={() => setReceipt(null)} />}
    </>
  );
}
