'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, Dialog, PageHeader, ReasonDialog, notify } from '@/components/ui';
import { APPROVER_TYPE_LABEL, RULE_SUBJECTS, approvalRulesApi, type ApprovalRule } from '@/lib/api/approval-rules';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { ViewOnlyBanner } from '../_components/kit';
import { RuleDrawer } from './rule-drawer';
import { SimulatePanel } from './simulate-panel';

function conditionsOf(r: ApprovalRule): string {
  const parts = [
    r.requestType?.name,
    r.category?.name && `Category ${r.category.name}`,
    r.department?.name && `Department ${r.department.name}`,
    r.conditions !== 'any amount' ? r.conditions : null,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Everything';
}

/** SCR-66: the approval rules builder. Every change goes through a second administrator (SCR-82). */
export default function ApprovalRulesPage() {
  const qc = useQueryClient();
  const manage = useCan('settings.manage');
  const list = useListParams({});
  const subject = list.params.filters.subject?.[0];
  const status = list.params.filters.status?.[0];
  const query = useQuery({
    queryKey: ['approval-rules', list.params.page, list.params.pageSize, list.params.q, subject, status],
    queryFn: () =>
      approvalRulesApi.list({
        page: list.params.page,
        pageSize: list.params.pageSize,
        q: list.params.q || undefined,
        subject,
        active: status === 'ACTIVE' ? 'true' : status === 'INACTIVE' ? 'false' : undefined,
        archived: status === 'ARCHIVED' ? 'true' : undefined,
      }),
    placeholderData: (p) => p,
  });
  const [editing, setEditing] = useState<ApprovalRule | 'new' | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [archiving, setArchiving] = useState<ApprovalRule | null>(null);
  const [busy, setBusy] = useState(false);

  async function archive(reason: string) {
    if (!archiving) return;
    setBusy(true);
    try {
      const r = await approvalRulesApi.archive(archiving.id, reason);
      notify.success(r.status === 'PENDING' ? 'Sent for confirmation. A second administrator confirms it under Admin changes.' : 'Rule archived');
      setArchiving(null);
      await qc.invalidateQueries({ queryKey: ['approval-rules'] });
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<ApprovalRule>[] = [
    {
      key: 'name',
      header: 'Rule',
      cell: (r) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{r.name}</span>
          {r.pendingChangeId && (
            <Link href="/settings/admin-changes" className="w-fit">
              <Badge tone="info">Change waiting for confirmation</Badge>
            </Link>
          )}
        </div>
      ),
    },
    { key: 'subject', header: 'Applies to', cell: (r) => sentenceCase(r.subject) },
    { key: 'conditions', header: 'When', cell: (r) => <span className="text-fg-muted">{conditionsOf(r)}</span> },
    {
      key: 'steps',
      header: 'Steps',
      cell: (r) => (
        <ol className="flex flex-col gap-0.5 text-[13px]">
          {r.steps.map((s) => (
            <li key={s.stepOrder}>
              <span className="tnum text-fg-muted">{s.stepOrder}.</span>{' '}
              {s.approverType === 'ROLE' || s.approverType === 'USER' || s.approverType === 'POSITION' ? s.label : (APPROVER_TYPE_LABEL[s.approverType] ?? s.label)}
            </li>
          ))}
        </ol>
      ),
    },
    { key: 'priority', header: 'Priority', cell: (r) => <span className="tnum">{r.priority}</span> },
    { key: 'kind', header: 'Kind', cell: (r) => (r.isAdditive ? <Badge tone="info">Adds steps</Badge> : <Badge>Base</Badge>) },
    { key: 'status', header: 'Status', cell: (r) => (r.archivedAt ? <Badge>Archived</Badge> : r.active ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Inactive</Badge>) },
  ];

  return (
    <>
      <PageHeader
        title="Approval rules"
        description="Who approves what. A saved rule applies to requests submitted after a second administrator confirms it."
        actions={
          <div className="flex gap-2">
            <Button onClick={() => setSimulating(true)}>Simulate</Button>
            {manage && (
              <Button variant="primary" leftIcon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
                New rule
              </Button>
            )}
          </div>
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <DataTable
        caption="Approval rules"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          manage && !r.archivedAt
            ? [
                { key: 'edit', label: 'Edit', icon: <Pencil className="size-4" aria-hidden />, onSelect: () => setEditing(r), disabled: !!r.pendingChangeId },
                { key: 'archive', label: 'Archive', icon: <Archive className="size-4" aria-hidden />, onSelect: () => setArchiving(r), disabled: !!r.pendingChangeId },
              ]
            : []
        }
        empty={{ title: 'No approval rules', description: 'Without a rule, requests go to the fallback approver.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search rules" />
            <MultiFilter list={list} name="subject" label="Applies to" options={RULE_SUBJECTS.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <MultiFilter
              list={list}
              name="status"
              label="Status"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'ARCHIVED', label: 'Archived' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      {editing && <RuleDrawer key={editing === 'new' ? 'new' : editing.id} editing={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <Dialog open={simulating} onOpenChange={setSimulating} title="Simulate an approval chain" description="Pick a sample and see which rules match and who would approve." className="max-w-2xl">
        <SimulatePanel initial={{ subject: 'REQUEST', requestTypeId: '', categoryId: '', departmentId: '' }} />
      </Dialog>
      <ReasonDialog
        open={!!archiving}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving?.name ?? 'rule'}?`}
        description="A second administrator has to confirm. Requests already submitted keep their chain."
        confirmLabel="Send for confirmation"
        loading={busy}
        onConfirm={archive}
      />
    </>
  );
}
