'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api/client';
import type { ApprovalSubject, ApprovalRow } from '@/lib/api/requests';
import { Button, Card, DateText, ErrorState, StatusBadge } from '@/components/ui';
import { sentenceCase } from '@/lib/utils';
import { ApproveDialog, RejectDialog } from './dialogs';

type Chain = { steps: (ApprovalRow & { skipReason?: string | null })[]; decisionId: string | null };
export function SubjectApproval({ subject, subjectId }: { subject: ApprovalSubject; subjectId: string }) {
  const [action, setAction] = useState<'approve' | 'reject' | null>(null);
  const query = useQuery({ queryKey: ['approvals', 'chain', subject, subjectId], queryFn: () => api.get<Chain>(`/approvals/chain/${subject}/${subjectId}`) });
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data?.steps.length) return null;
  const { steps, decisionId } = query.data;
  const common = {
    approvalId: decisionId ?? '',
    subject: sentenceCase(subject).toLowerCase(),
    onOpenChange: (open: boolean) => {
      if (!open) setAction(null);
    },
  };
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Approval history</h2>
      <ol className="divide-y divide-border">
        {steps.map((step) => (
          <li key={step.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {step.stepOrder}. {step.approver?.name}
              </span>
              <StatusBadge value={step.status} />
              {step.decidedAt && <DateText value={step.decidedAt} />}
            </div>
            {step.decidedBy && step.decidedBy.id !== step.approver?.id && <p>Decided by {step.decidedBy.name}</p>}
            {(step.comment || step.skipReason) && <p className="break-words text-fg-muted">{step.comment || step.skipReason}</p>}
          </li>
        ))}
      </ol>
      {decisionId && (
        <div className="flex gap-2">
          <Button variant="success" onClick={() => setAction('approve')}>
            Approve
          </Button>
          <Button variant="danger" onClick={() => setAction('reject')}>
            Reject
          </Button>
          <ApproveDialog {...common} writeOff={subject === 'WRITE_OFF'} open={action === 'approve'} />
          <RejectDialog {...common} open={action === 'reject'} />
        </div>
      )}
    </Card>
  );
}
