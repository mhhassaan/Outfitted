'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { SubjectApproval } from '@/components/approvals/subject-approval';
import { AttachmentsPanel } from '@/components/domain/attachments-panel';
import { Button, Card, CardBody, CardHeader, CardTitle, DateText, EmptyState, ErrorState, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import { disposalsApi, type Disposal } from '@/lib/api/disposals';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { DisposalPendingBadge } from './disposal-pending-badge';
import { CompleteDisposal, RecordDisposalWipe } from './disposal-dialogs';

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-[13px]">{children ?? '—'}</dd>
    </div>
  );
}

export function DisposalDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const canPropose = useCan('disposals.propose');
  const canRead = useCan('disposals.read');
  const canReadAsset = useCan('assets.read');
  const query = useQuery({ queryKey: ['disposals', 'detail', id], queryFn: () => disposalsApi.get(id) });
  const [action, setAction] = useState<'wipe' | 'complete' | null>(null);
  if (query.isPending) return <Skeleton className="h-56 w-full" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) return <EmptyState title="Disposal not found" />;
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const disposal = query.data;
  const asset = disposal.asset;
  const canManage = canPropose && disposal.canManage === true;
  const open = disposal.status === 'PROPOSED' || disposal.status === 'APPROVED';
  const needsWipe = !disposal.dataAtRisk && asset.requiresDataWipe && (!disposal.dataWipeMethod || disposal.dataWipeMethod === 'NOT_APPLICABLE' || !disposal.wipeDoneById || !disposal.wipeDoneAt);
  const refresh = async (updated: Disposal) => {
    qc.setQueryData(['disposals', 'detail', id], updated);
    await Promise.all(['disposals', 'assets', 'approvals', 'tickets', 'loans', 'my-items', 'waiting'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
  };

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>{sentenceCase(disposal.method)}</span>
            <StatusBadge value={disposal.status} />
            {asset.disposalPending && <DisposalPendingBadge />}
          </span>
        }
        breadcrumbs={[{ label: 'Disposals', href: canRead ? '/disposals' : undefined }, { label: asset.tag }]}
        description={<span className="break-words">{asset.displayName}</span>}
        actions={
          canManage &&
          open && (
            <>
              {disposal.status === 'APPROVED' && !disposal.dataAtRisk && <Button onClick={() => setAction('wipe')}>{disposal.dataWipeMethod ? 'Update wipe record' : 'Record data wipe'}</Button>}
              {disposal.status === 'APPROVED' && (
                <Button variant="primary" onClick={() => setAction('complete')} disabled={needsWipe}>
                  Complete disposal
                </Button>
              )}
            </>
          )
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Disposal details</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid gap-3 sm:grid-cols-2">
                <Item label="Asset">
                  {canReadAsset ? (
                    <Link href={`/assets/${asset.id}`} className="font-mono text-accent hover:underline">
                      {asset.tag}
                    </Link>
                  ) : (
                    <span className="font-mono">{asset.tag}</span>
                  )}
                  <span className="ml-2">
                    <StatusBadge value={asset.status} />
                  </span>
                </Item>
                <Item label="Proposed">
                  <DateText value={disposal.proposedAt} withTime />
                </Item>
                {disposal.proposedBy && <Item label="Proposed by">{disposal.proposedBy.name}</Item>}
                {disposal.approvedBy && <Item label="Approved by">{disposal.approvedBy.name}</Item>}
                {disposal.lastSeenAt && (
                  <Item label="Date last seen">
                    <DateText value={disposal.lastSeenAt} />
                  </Item>
                )}
                {disposal.policeReportRef && <Item label="Police report reference">{disposal.policeReportRef}</Item>}
                {disposal.approvedAt && (
                  <Item label="Approved">
                    <DateText value={disposal.approvedAt} withTime />
                  </Item>
                )}
                {disposal.completedAt && (
                  <Item label="Completed">
                    <DateText value={disposal.completedAt} withTime />
                  </Item>
                )}
                <div className="sm:col-span-2">
                  <Item label="Reason">{disposal.reason}</Item>
                </div>
                {disposal.rejectionReason && (
                  <div className="sm:col-span-2">
                    <Item label="Rejection reason">{disposal.rejectionReason}</Item>
                  </div>
                )}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Data wipe</CardTitle>
            </CardHeader>
            <CardBody>
              {disposal.dataWipeMethod ? (
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label="Method">{sentenceCase(disposal.dataWipeMethod)}</Item>
                  <Item label="Wiped at">
                    <DateText value={disposal.wipeDoneAt} withTime />
                  </Item>
                  {disposal.wipeDoneBy && <Item label="Performed by">{disposal.wipeDoneBy.name}</Item>}
                  {disposal.wipeNote && (
                    <div className="sm:col-span-2">
                      <Item label="Note">{disposal.wipeNote}</Item>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="text-[13px] text-fg-muted">
                  {needsWipe
                    ? 'A wipe record is required before this disposal can be completed.'
                    : disposal.dataAtRisk
                      ? 'The device is missing and cannot be wiped. Data is at risk.'
                      : 'This asset does not require a wipe record.'}
                </p>
              )}
            </CardBody>
          </Card>

          {disposal.status === 'COMPLETED' && (
            <Card>
              <CardHeader>
                <CardTitle>Completion</CardTitle>
              </CardHeader>
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label="Proceeds">
                    <Money value={disposal.proceeds} currency={disposal.currency ?? undefined} restricted={disposal.costMasked} />
                  </Item>
                  <Item label="Book value at disposal">
                    <Money value={disposal.bookValueAtDisposal} currency={disposal.currency ?? undefined} restricted={disposal.costMasked} />
                  </Item>
                  <Item label="Gain or loss">
                    <Money value={disposal.gainOrLoss} currency={disposal.currency ?? undefined} restricted={disposal.costMasked} />
                  </Item>
                  {disposal.certificateAttachment && <Item label="Certificate or receipt">{disposal.certificateAttachment.fileName}</Item>}
                  {disposal.counterparty && <Item label="Buyer or recipient">{disposal.counterparty}</Item>}
                </dl>
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <SubjectApproval subject={disposal.method === 'WRITE_OFF' ? 'WRITE_OFF' : 'DISPOSAL'} subjectId={disposal.id} />
          <AttachmentsPanel
            ownerType="DISPOSAL"
            ownerId={id}
            kinds={['CERTIFICATE', 'PROOF', 'OTHER']}
            defaultKind="CERTIFICATE"
            title="Certificates and receipts"
            canUpload={canManage && open}
            canRemove={canManage && open}
          />
        </div>
      </div>
      {action === 'wipe' && <RecordDisposalWipe disposal={disposal} onClose={() => setAction(null)} refresh={refresh} />}
      {action === 'complete' && <CompleteDisposal disposal={disposal} onClose={() => setAction(null)} refresh={refresh} />}
    </>
  );
}
