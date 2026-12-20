'use client';

import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { z } from 'zod';
import { FlowShell, PersonSummary, PreviewCard } from '@/components/domain/people/flow';
import { Form, TextareaField, TextField } from '@/components/forms/form';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { Button, Card, CardBody, DateText, StatusBadge } from '@/components/ui';
import { eventsApi, type EmployeeDetail } from '@/lib/api/people';
import { useApiForm } from '@/lib/forms';
import { plural } from '@/lib/utils';

const schema = z.object({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the last working day'),
  note: z.string().max(1000, 'At most 1,000 characters'),
});

function LeaverForm({ d }: { d: EmployeeDetail }) {
  const router = useRouter();
  const form = useApiForm(schema, { defaultValues: { effectiveDate: '', note: '' } });
  const h = d.holdings;
  const lines = h.assets.length + h.seats.length + h.loans.length;
  const inRepair = h.assets.filter((a) => a.status === 'IN_REPAIR').length;
  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
      <Card>
        <CardBody>
          <PersonSummary d={d} />
          <div role="note" className="mt-3 flex items-start gap-2 rounded-control border border-warning-border bg-warning-bg p-3 text-[13px] text-warning-fg">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>The person goes on notice at once. Sign-in works until the end of the last working day. Return lines and the departure checklist are created, and IT and Admin are told.</span>
          </div>
          <Form
            form={form}
            className="mt-4 flex flex-col gap-3"
            successMessage="Leaver started"
            onSubmit={async (v) => {
              const ev = await eventsApi.create({ type: 'LEAVER', userId: d.id, effectiveDate: v.effectiveDate, note: v.note || undefined });
              form.reset(v);
              router.push(`/clearances/${ev.id}`);
            }}
          >
            <TextField name="effectiveDate" label="Last working day" type="date" required />
            <TextareaField name="note" label="Reason or note" rows={3} maxLength={1000} hint="Visible on the clearance and in the audit trail." />
            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" variant="danger" loading={form.formState.isSubmitting}>
                Start leaver
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
      <PreviewCard title={`Return lines that will be created (${lines})`} empty="This person holds nothing to return">
        {lines > 0 ? (
          <div className="flex flex-col gap-3 text-[13px]">
            <ul className="divide-y divide-border">
              {h.assets.map((a) => (
                <li key={a.assignmentId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span>
                    <span className="font-mono text-xs">{a.tag}</span> {a.itemModel} {a.disposalPending && <DisposalPendingBadge />}
                  </span>
                  {a.status === 'IN_REPAIR' ? (
                    <StatusBadge value="IN_REPAIR" />
                  ) : (
                    <span className="text-fg-muted">
                      since <DateText value={a.assignedAt} />
                    </span>
                  )}
                </li>
              ))}
              {h.loans.map((l) => (
                <li key={l.loanId} className="flex justify-between gap-2 py-1.5">
                  <span>
                    <span className="font-mono text-xs">{l.tag}</span> {l.itemModel} {l.disposalPending && <DisposalPendingBadge />}
                  </span>
                  <span className="text-fg-muted">Loan</span>
                </li>
              ))}
              {h.seats.map((s) => (
                <li key={s.seatId} className="flex justify-between gap-2 py-1.5">
                  <span>{s.product}</span>
                  <span className="text-fg-muted">Software seat</span>
                </li>
              ))}
            </ul>
            {inRepair > 0 && <p className="text-fg-muted">{plural(inRepair, 'asset')} in repair count as returned at once.</p>}
          </div>
        ) : undefined}
      </PreviewCard>
    </div>
  );
}

export default function LeaverPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <FlowShell id={id} title="Start leaver" description="Set the last working day. Everything the person holds becomes a return line.">
      {(d) => <LeaverForm d={d} />}
    </FlowShell>
  );
}
