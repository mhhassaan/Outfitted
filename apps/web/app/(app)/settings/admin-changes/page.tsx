'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { ClearFilters, DataTable, MultiFilter, type Column } from '@/components/data-table';
import { Badge, Button, DateText, PageHeader, ReasonDialog, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api/client';
import type { Page } from '@/lib/api';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useSession } from '@/lib/session';

interface AdminChange {
  id: string;
  changeType: string;
  status: string;
  targetName: string | null;
  roleCode: string | null;
  change: string | null;
  reason: string;
  requestedById: string;
  requestedByName: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  expiresAt: string;
  createdAt: string;
  detail?: Record<string, unknown> | null;
}

type Action = { kind: 'confirm' | 'reject' | 'cancel'; change: AdminChange };

const OPERATION: Record<string, string> = { create: 'Create', update: 'Change', archive: 'Archive' };

/** Approval rule proposals say what changes: the rule name, the amount band and the steps (SCR-66). */
function describeRule(c: AdminChange): string {
  const d = (c.detail ?? {}) as {
    operation?: string;
    rule?: { name?: string; minAmount?: string | null; maxAmount?: string | null; priority?: number; steps?: { approverType: string; positionKey?: string | null }[] };
  };
  const steps = (d.rule?.steps ?? []).map((s) => (s.approverType === 'POSITION' ? (s.positionKey ?? 'Position') : s.approverType).replace(/_/g, ' ').toLowerCase()).join(' > ');
  const band = d.rule?.minAmount || d.rule?.maxAmount ? `, PKR ${d.rule?.minAmount ?? '0'} to ${d.rule?.maxAmount ?? 'no limit'}` : '';
  return `${OPERATION[d.operation ?? ''] ?? 'Change'} approval rule "${d.rule?.name ?? 'rule'}"${band}${steps ? `: ${steps}` : ''}`;
}

const describe = (c: AdminChange) =>
  c.changeType === 'APPROVAL_RULE'
    ? describeRule(c)
    : c.changeType === 'PASSWORD_RESET'
      ? `Reset the password of ${c.targetName ?? 'an admin'}`
      : `${c.change === 'GRANT' ? 'Grant' : 'Revoke'} ${c.roleCode?.replace('_', ' ').toLowerCase()} ${c.change === 'GRANT' ? 'to' : 'from'} ${c.targetName ?? 'a user'}`;

/** SCR-82: two-person changes to admin accounts. A different admin than the proposer confirms. */
export default function AdminChangesPage() {
  const { me } = useSession();
  const qc = useQueryClient();
  const list = useListParams({});
  // This endpoint takes `status` (one value) and no sort, unlike the generic list convention.
  const status = list.params.filters.status?.[0];
  const query = useQuery({
    queryKey: ['admin-changes', list.params.page, list.params.pageSize, status],
    queryFn: () => api.get<Page<AdminChange>>('/admin-changes', { page: list.params.page, pageSize: list.params.pageSize, ...(status ? { status } : {}) }),
  });
  const [action, setAction] = useState<Action | null>(null);

  async function run(reason: string) {
    if (!action) return;
    try {
      await api.post(`/admin-changes/${action.change.id}/${action.kind}`, { reason });
      toast.success(action.kind === 'confirm' ? 'Change confirmed and applied' : action.kind === 'reject' ? 'Change rejected' : 'Change withdrawn');
      await qc.invalidateQueries({ queryKey: ['admin-changes'] });
      setAction(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not complete the action');
    }
  }

  const columns: Column<AdminChange>[] = [
    { key: 'change', header: 'Change', cell: (r) => <span className="font-medium">{describe(r)}</span> },
    { key: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-2 max-w-sm text-fg-muted">{r.reason}</span> },
    { key: 'requestedBy', header: 'Proposed by', cell: (r) => r.requestedByName ?? 'Unknown' },
    { key: 'createdAt', header: 'Proposed', cell: (r) => <DateText value={r.createdAt} withTime /> },
    { key: 'expiresAt', header: 'Expires', cell: (r) => <DateText value={r.expiresAt} withTime /> },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      cell: (r) =>
        r.status !== 'PENDING' ? null : r.requestedById === me?.user.id ? (
          <Button size="sm" onClick={() => setAction({ kind: 'cancel', change: r })}>
            Withdraw
          </Button>
        ) : (
          <div className="flex gap-1.5">
            <Button size="sm" variant="primary" onClick={() => setAction({ kind: 'confirm', change: r })}>
              Confirm
            </Button>
            <Button size="sm" onClick={() => setAction({ kind: 'reject', change: r })}>
              Reject
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Admin changes"
        description="Changes to administrator accounts need a second administrator. A proposal expires after 48 hours."
        actions={<Badge tone="info">Two-person rule</Badge>}
      />
      <DataTable
        caption="Admin changes"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        empty={{ title: 'No admin changes', description: 'Proposals to grant, revoke or reset an admin account appear here.' }}
        toolbar={
          <>
            <MultiFilter
              list={list}
              name="status"
              label="Status"
              options={[
                { value: 'PENDING', label: 'Pending' },
                { value: 'CONFIRMED', label: 'Confirmed' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'EXPIRED', label: 'Expired' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      {action && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setAction(null)}
          title={action.kind === 'confirm' ? 'Confirm this change?' : action.kind === 'reject' ? 'Reject this change?' : 'Withdraw this proposal?'}
          description={describe(action.change)}
          confirmLabel={action.kind === 'confirm' ? 'Confirm' : action.kind === 'reject' ? 'Reject' : 'Withdraw'}
          destructive={action.kind !== 'confirm'}
          onConfirm={run}
        />
      )}
    </>
  );
}
