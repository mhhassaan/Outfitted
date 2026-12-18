'use client';

import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Button, Card, CardHeader, CardTitle, Combobox, Dialog, ErrorState, Field, IconButton, Input, Money, PageHeader, Skeleton, Switch, Textarea, notify } from '@/components/ui';
import { api } from '@/lib/api';
import { settingsApi, type SettingRow, type UserRow } from '@/lib/api/admin';
import { errorMessage } from '@/lib/api/errors';
import type { Page } from '@/lib/api/types';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { ViewOnlyBanner } from '../_components/kit';

const GROUPS = [
  'approvals',
  'assets',
  'loans',
  'stock',
  'alerts',
  'purchasing',
  'finance',
  'licenses',
  'maintenance',
  'loss',
  'people',
  'attachments',
  'import',
  'calendar',
  'company',
  'security',
  'retention',
];
const GROUP_LABEL: Record<string, string> = {
  approvals: 'Approvals and approver positions',
  assets: 'Assets',
  loans: 'Loans',
  stock: 'Stock',
  alerts: 'Alerts',
  purchasing: 'Purchasing',
  finance: 'Finance',
  licenses: 'Licenses',
  maintenance: 'Maintenance',
  loss: 'Loss and damage',
  people: 'People',
  attachments: 'Attachments',
  import: 'Imports',
  calendar: 'Calendar',
  company: 'Company',
  security: 'Security',
  retention: 'Retention',
};
const isApprover = (k: string) => k.startsWith('approver.');

function useUserName(id: string | null | undefined) {
  return useQuery({ queryKey: ['users', 'name', id], queryFn: () => api.get<UserRow>(`/users/${id}`), enabled: !!id, staleTime: 60_000 });
}

function ValueText({ row, names }: { row: SettingRow; names: Map<string, string> }) {
  const v = row.value;
  if (v === null || v === undefined) return <span className="text-fg-subtle">Not set</span>;
  if (row.valueType === 'money') return <Money value={v as number} />;
  if (row.valueType === 'boolean') return <Badge tone={v ? 'success' : 'neutral'}>{v ? 'On' : 'Off'}</Badge>;
  if (row.valueType === 'userId') return <span>{names.get(v as string) ?? 'Loading…'}</span>;
  if (row.valueType === 'json') return <span className="tnum font-mono text-xs break-all">{JSON.stringify(v)}</span>;
  return <span className="tnum">{String(v)}</span>;
}

function EditDialog({ row, onClose }: { row: SettingRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(row.valueType === 'json' ? JSON.stringify(row.value) : row.value === null || row.value === undefined ? '' : String(row.value));
  const [bool, setBool] = useState(row.value === true);
  const [user, setUser] = useState<{ value: string; label: string } | null>(null);
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useUserName(row.valueType === 'userId' ? (row.value as string | null) : null);
  const users = useQuery({
    queryKey: ['users', 'approvers', search],
    queryFn: () => api.get<Page<UserRow>>('/users', { q: search, status: 'ACTIVE', pageSize: 20 }),
    enabled: row.valueType === 'userId',
    placeholderData: (p) => p,
    staleTime: 30_000,
  });
  const approver = isApprover(row.key);
  const chosen = user ?? (current.data ? { value: current.data.id, label: current.data.name } : null);

  const parse = (): { ok: true; value: unknown } | { ok: false; message: string } => {
    switch (row.valueType) {
      case 'boolean':
        return { ok: true, value: bool };
      case 'userId':
        return chosen ? { ok: true, value: chosen.value } : { ok: false, message: 'Choose a person.' };
      case 'json':
        try {
          return { ok: true, value: JSON.parse(text) };
        } catch {
          return { ok: false, message: 'Enter valid JSON, for example [1, 3, 7, 14].' };
        }
      case 'string':
        return { ok: true, value: text };
      default: {
        if (text.trim() === '' || Number.isNaN(Number(text))) return { ok: false, message: 'Enter a number.' };
        return { ok: true, value: Number(text) };
      }
    }
  };

  const save = async () => {
    setError(null);
    const p = parse();
    if (!p.ok) return setError(p.message);
    if (reason.trim().length < 10) return setError('Give a reason of at least 10 characters.');
    setBusy(true);
    try {
      const res = (await settingsApi.set(row.key, p.value, reason.trim())) as { status?: string } | undefined;
      if (res?.status === 'PENDING_CONFIRMATION') notify.info('Saved as a pending change. A second administrator must confirm it before it applies.');
      else notify.success('Setting saved');
      await qc.invalidateQueries({ queryKey: ['settings'] });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Change ${row.key}`}
      description={row.description}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {approver ? 'Propose change' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {approver && (
          <p className="rounded-control bg-info-bg p-2 text-[13px] text-info-fg">
            An approver position change needs a second administrator to confirm. The fallback must be an active user who can decide approvals.
          </p>
        )}
        {row.valueType === 'boolean' ? (
          <Switch label={bool ? 'On' : 'Off'} checked={bool} onCheckedChange={setBool} />
        ) : row.valueType === 'userId' ? (
          <Field label="Person" required>
            {({ id }) => (
              <Combobox
                id={id}
                value={chosen}
                onValueChange={setUser}
                options={(users.data?.items ?? []).map((u) => ({ value: u.id, label: u.name, description: u.employeeCode }))}
                onSearch={setSearch}
                loading={users.isFetching}
                clearable={false}
                placeholder="Search active users"
              />
            )}
          </Field>
        ) : row.valueType === 'json' ? (
          <Field label="Value (JSON)" required>
            {({ id }) => <Textarea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} className="font-mono" />}
          </Field>
        ) : (
          <Field label={row.valueType === 'money' ? 'Amount (PKR)' : 'Value'} required>
            {({ id }) => <Input id={id} value={text} onChange={(e) => setText(e.target.value)} inputMode={row.valueType === 'string' ? 'text' : 'decimal'} className="tnum" />}
          </Field>
        )}
        <Field label="Reason" required hint="At least 10 characters. Kept in the audit log.">
          {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
        </Field>
        {error && (
          <p role="alert" className="rounded-control bg-danger-bg p-2 text-[13px] text-danger-fg">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

export default function LimitsPage() {
  const manage = useCan('settings.manage');
  const q = useQuery({ queryKey: ['settings'], queryFn: settingsApi.list });
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<SettingRow | null>(null);
  const rows = q.data?.items ?? [];
  const userIds = useMemo(() => [...new Set(rows.filter((r) => r.valueType === 'userId' && r.value).map((r) => r.value as string))], [rows]);
  const nameQs = useQueries({ queries: userIds.map((id) => ({ queryKey: ['users', 'name', id], queryFn: () => api.get<UserRow>(`/users/${id}`), staleTime: 60_000 })) });
  const names = new Map(userIds.map((id, i) => [id, nameQs[i]?.data?.name ?? '…']));
  const f = filter.trim().toLowerCase();
  const grouped = GROUPS.map((g) => ({ g, items: rows.filter((r) => r.group === g && (!f || r.key.toLowerCase().includes(f) || r.description.toLowerCase().includes(f))) })).filter(
    (x) => x.items.length,
  );
  return (
    <>
      <PageHeader
        title="Limits and approver positions"
        description="Thresholds, reminder days, loan rules and who holds each approver position. Every change needs a reason and is written to the audit log."
      />
      <ViewOnlyBanner manage="settings.manage" />
      <div className="relative mb-4 max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Find a setting"
          aria-label="Find a setting"
          className="h-8 w-full rounded-control border border-border-strong bg-surface pr-2 pl-8 text-[13px] placeholder:text-fg-subtle"
        />
      </div>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : grouped.length === 0 ? (
        <p className="text-[13px] text-fg-muted">No setting matches “{filter}”.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {grouped.map(({ g, items }) => (
            <Card key={g}>
              <CardHeader>
                <CardTitle>{GROUP_LABEL[g] ?? sentenceCase(g)}</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-border">
                {items.map((r) => (
                  <li key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto]">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium break-all">{r.key}</p>
                      <p className="max-w-[65ch] text-xs text-fg-muted">{r.description}</p>
                    </div>
                    <div className="order-3 col-span-2 text-[13px] sm:order-none sm:col-span-1 sm:text-right">
                      <ValueText row={r} names={names} />
                    </div>
                    {manage ? (
                      <IconButton label={`Change ${r.key}`} size="sm" onClick={() => setEditing(r)}>
                        <Pencil className="size-4" aria-hidden />
                      </IconButton>
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {editing && <EditDialog key={editing.key} row={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
