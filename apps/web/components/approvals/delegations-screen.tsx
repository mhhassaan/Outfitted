'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Suspense, useState } from 'react';
import { z } from 'zod';
import { UserField } from '@/components/assets/pickers';
import { DialogForm } from '@/components/assets/dialog-form';
import { DATE_RE, clean, todayIso } from '@/components/assets/schema-parts';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { SelectFilter } from '@/components/domain/people/shared';
import { TextField, TextareaField } from '@/components/forms/form';
import { Badge, Button, ConfirmDialog, DateText, PageHeader, notify } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { delegationsApi, type Delegation } from '@/lib/api/requests';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can, useCan, useSession } from '@/lib/session';

const schema = z
  .object({
    delegatorId: z.string().optional(),
    delegateId: z.string().min(1, 'Choose who acts for you'),
    startsAt: z.string().regex(DATE_RE, 'Choose a start date'),
    endsAt: z.string().regex(DATE_RE, 'Choose an end date'),
    reason: z.string().max(500, 'At most 500 characters').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.startsAt && v.endsAt && v.endsAt < v.startsAt) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end cannot be before the start' });
    const days = (Date.parse(v.endsAt) - Date.parse(v.startsAt)) / 86_400_000;
    if (days > 90) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'A delegation lasts at most 90 days' });
  });

function Screen() {
  const { me } = useSession();
  const qc = useQueryClient();
  const manage = useCan('delegations.manage');
  const list = useListParams();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<Delegation | null>(null);
  const query = useQuery({
    queryKey: ['delegations', list.params],
    queryFn: () => delegationsApi.list(listQuery(list.params, manage ? {} : { 'filter[mine]': 'true' })),
    placeholderData: keepPreviousData,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['delegations'] });
  const columns: Column<Delegation>[] = [
    { key: 'delegator', header: 'Approver', primary: true, cell: (r) => r.delegator?.name ?? '-' },
    { key: 'delegate', header: 'Acts for them', cell: (r) => r.delegate?.name ?? '-' },
    {
      key: 'window',
      header: 'Window',
      cell: (r) => (
        <span className="tnum">
          <DateText value={r.startsAt} /> to <DateText value={r.endsAt} />
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) =>
        r.revokedAt ? <Badge>Revoked</Badge> : r.active ? <Badge tone="success">Active</Badge> : Date.parse(r.startsAt) > Date.now() ? <Badge tone="info">Scheduled</Badge> : <Badge>Ended</Badge>,
    },
    { key: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-1 max-w-[30ch]">{r.reason ?? '-'}</span> },
  ];
  return (
    <>
      <PageHeader
        title="Delegations"
        breadcrumbs={[{ label: 'Approvals', href: '/approvals' }, { label: 'Delegations' }]}
        description="Out of office? Let someone else decide for you for up to 90 days. You can end it early."
        actions={
          <Can perm={['requests.approve', 'delegations.manage']}>
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              New delegation
            </Button>
          </Can>
        }
      />
      <DataTable
        caption="Delegations"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => (r.revokedAt || Date.parse(r.endsAt) < Date.now() ? [] : [{ key: 'revoke', label: 'End now', danger: true, onSelect: () => setRevoking(r) }])}
        empty={{ title: 'No delegations', description: 'When you are away, delegate your approvals so requests keep moving.' }}
        toolbar={
          <>
            <SelectFilter list={list} name="active" label="State" options={[{ value: 'true', label: 'Active now' }]} />
            <ClearFilters list={list} />
          </>
        }
      />
      <DialogForm
        open={creating}
        onOpenChange={setCreating}
        title="New delegation"
        schema={schema}
        defaultValues={{ delegatorId: '', delegateId: '', startsAt: todayIso(), endsAt: '', reason: '' }}
        submitLabel="Create delegation"
        successMessage="Delegation created"
        onSubmit={async (v) => {
          await delegationsApi.create({
            delegateId: v.delegateId,
            startsAt: new Date(`${v.startsAt}T00:00:00+05:00`).toISOString(),
            endsAt: new Date(`${v.endsAt}T23:59:59+05:00`).toISOString(),
            ...clean({ delegatorId: manage ? v.delegatorId : undefined, reason: v.reason?.trim() }),
          });
          await refresh();
        }}
      >
        {manage && <UserField name="delegatorId" label="Approver" hint={`Leave empty to delegate your own approvals${me ? ` (${me.user.name})` : ''}.`} />}
        <UserField name="delegateId" label="Delegate" required />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="startsAt" label="From" type="date" required />
          <TextField name="endsAt" label="Until" type="date" required />
        </div>
        <TextareaField name="reason" label="Reason" rows={2} maxLength={500} hint="Optional, for example annual leave." />
      </DialogForm>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="End this delegation now?"
        description={revoking ? `${revoking.delegate?.name ?? 'The delegate'} will no longer be able to decide for ${revoking.delegator?.name ?? 'the approver'}.` : undefined}
        confirmLabel="End delegation"
        destructive
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await delegationsApi.revoke(revoking.id);
            await refresh();
            notify.success('Delegation ended');
            setRevoking(null);
          } catch (e) {
            notify.error(e);
          }
        }}
      />
    </>
  );
}

export function DelegationsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
