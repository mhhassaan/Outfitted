'use client';

import { useMutation } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AuditNav } from '@/components/domain/audit/nav';
import { formatAuditTime } from '@/components/domain/audit/format';
import { PersonPicker } from '@/components/domain/people/shared';
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, Field, Input, PageHeader, Tabs, type ComboboxOption } from '@/components/ui';
import { api } from '@/lib/api/client';
import type { Page } from '@/lib/api/types';
import { auditApi, type CustodyAssetResult, type CustodyUserResult } from '@/lib/api/audit';
import { sentenceCase } from '@/lib/utils';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date().toISOString().slice(0, 10);

function Audit({ id }: { id: string | null }) {
  return id ? (
    <Link className="text-xs text-accent hover:underline" href={`/audit?entityId=${id}`}>
      Audit rows
    </Link>
  ) : (
    <span className="text-xs text-fg-subtle">No audit row found</span>
  );
}

function Result({ r }: { r: CustodyAssetResult | CustodyUserResult }) {
  const rows = 'holders' in r ? r.holders : r.items;
  if (rows.length === 0) return <EmptyState title="Nothing found for that day" description={'holders' in r ? 'Nobody held this asset on that date.' : 'This person held nothing on that date.'} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <caption className="sr-only">Custody on {r.date}</caption>
        <thead className="text-left text-xs text-fg-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{'holders' in r ? 'Holder' : 'Item'}</th>
            <th className="px-3 py-2 font-medium">From</th>
            <th className="px-3 py-2 font-medium">To</th>
            <th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Audit</th>
          </tr>
        </thead>
        <tbody>
          {'holders' in r
            ? r.holders.map((h) => (
                <tr key={h.sourceId} className="border-t border-border">
                  <td className="px-3 py-2">
                    {h.userId ? (
                      <Link className="font-medium hover:underline" href={`/employees/${h.userId}`}>
                        {h.name}
                      </Link>
                    ) : (
                      <span className="text-fg-muted">Location {h.locationId?.slice(0, 8)}…</span>
                    )}
                  </td>
                  <td className="px-3 py-2 tnum">{formatAuditTime(h.from)}</td>
                  <td className="px-3 py-2 tnum">{h.to ? formatAuditTime(h.to) : <Badge tone="info">Still holding</Badge>}</td>
                  <td className="px-3 py-2">
                    <Badge>{sentenceCase(h.source)}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Audit id={h.auditId} />
                  </td>
                </tr>
              ))
            : r.items.map((h) => (
                <tr key={h.sourceId} className="border-t border-border">
                  <td className="px-3 py-2">
                    {h.kind === 'ASSET' ? (
                      <Link className="font-mono text-xs text-accent hover:underline" href={`/assets/${h.id}`}>
                        {h.tag}
                      </Link>
                    ) : (
                      h.product
                    )}
                  </td>
                  <td className="px-3 py-2 tnum">{formatAuditTime(h.from)}</td>
                  <td className="px-3 py-2 tnum">{h.to ? formatAuditTime(h.to) : <Badge tone="info">Still holding</Badge>}</td>
                  <td className="px-3 py-2">
                    <Badge>{sentenceCase(h.source)}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Audit id={h.auditId} />
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CustodyPage() {
  const [date, setDate] = useState(today());
  const [assetId, setAssetId] = useState('');
  const [person, setPerson] = useState<ComboboxOption | null>(null);
  const [mode, setMode] = useState('asset');
  const m = useMutation({
    mutationFn: async (q: Record<string, string>) => {
      if (q.assetTag) {
        const found = await api.get<Page<{ id: string; tag: string }>>('/assets', { q: q.assetTag, pageSize: 10 });
        const hit = found.items.find((a) => a.tag.toLowerCase() === q.assetTag.toLowerCase());
        if (!hit) throw new Error(`No asset has the tag ${q.assetTag}`);
        return auditApi.custody({ assetId: hit.id, date: q.date });
      }
      return auditApi.custody(q);
    },
  });
  const run = (e: React.FormEvent) => {
    e.preventDefault();
    const v = assetId.trim();
    m.mutate(mode === 'asset' ? (UUID.test(v) ? { assetId: v, date } : { assetTag: v, date }) : { userId: person?.value ?? '', date });
  };
  const idBad = false;
  const ready = mode === 'asset' ? assetId.trim().length >= 3 : !!person;
  return (
    <>
      <PageHeader title="Custody lookup" description="Who held an asset on a day, or what a person held. Rebuilt from assignments, loans and software seats." />
      <AuditNav />
      <Card className="mb-4 max-w-3xl">
        <CardBody>
          <form onSubmit={run} className="flex flex-col gap-3">
            <Tabs
              value={mode}
              onValueChange={(v) => {
                setMode(v);
                m.reset();
              }}
              items={[
                { value: 'asset', label: 'Who held this asset' },
                { value: 'user', label: 'What this person held' },
              ]}
            />
            <div className="grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
              {mode === 'asset' ? (
                <Field label="Asset tag" required hint="For example OFT-LAP-98001. An asset id also works." error={idBad ? 'Not a valid id' : undefined}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      aria-invalid={invalid || undefined}
                      className="font-mono text-xs"
                      value={assetId}
                      onChange={(e) => setAssetId(e.target.value)}
                      placeholder="OFT-LAP-98001"
                      autoComplete="off"
                    />
                  )}
                </Field>
              ) : (
                <Field label="Person" required>
                  {({ id }) => <PersonPicker id={id} extra={{}} value={person} onChange={setPerson} />}
                </Field>
              )}
              <Field label="Date" required>
                {({ id }) => <Input id={id} type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
              <Button type="submit" variant="primary" loading={m.isPending} disabled={!ready || !date} leftIcon={<Search className="size-3.5" aria-hidden />}>
                Look up
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
      {m.isError && <ErrorState error={m.error} title="Lookup failed" />}
      {m.data && (
        <Card>
          <div className="border-b border-border px-4 py-3 text-[13px]">
            {'holders' in m.data ? (
              <>
                Holders of <span className="font-mono text-xs">{m.data.tag}</span> on <strong>{m.data.date}</strong>
              </>
            ) : (
              <>
                What <strong>{m.data.name}</strong> held on <strong>{m.data.date}</strong>
              </>
            )}
            . The lookup is logged.
          </div>
          <Result r={m.data} />
        </Card>
      )}
    </>
  );
}
