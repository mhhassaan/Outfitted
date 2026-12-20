'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { FlowShell, PersonSummary, PreviewCard } from '@/components/domain/people/flow';
import { useDepartments, useFloors, usePersonSearch, useVacantDesks } from '@/components/domain/people/shared';
import { ComboboxField, Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Badge, Button, Card, CardBody } from '@/components/ui';
import { eventsApi, type EmployeeDetail, type KitLine } from '@/lib/api/people';
import { useApiForm } from '@/lib/forms';

const schema = z.object({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the effective date'),
  toDepartmentId: z.string(),
  toFloorLocationId: z.string(),
  toDeskLocationId: z.string(),
  toManagerId: z.string(),
  note: z.string().max(1000, 'At most 1,000 characters'),
});

const kitName = (l: KitLine) => String(l.name ?? l.label ?? l.itemModelId ?? l.softwareLicenseId ?? 'Item');

function MoverForm({ d }: { d: EmployeeDetail }) {
  const router = useRouter();
  const depts = useDepartments();
  const floors = useFloors();
  const mgr = usePersonSearch({ status: 'ACTIVE' });
  const form = useApiForm(schema, { defaultValues: { effectiveDate: '', toDepartmentId: '', toFloorLocationId: '', toDeskLocationId: '', toManagerId: '', note: '' } });
  const toDept = useWatch({ control: form.control, name: 'toDepartmentId' });
  const toFloor = useWatch({ control: form.control, name: 'toFloorLocationId' });
  const toDesk = useWatch({ control: form.control, name: 'toDeskLocationId' });
  const desks = useVacantDesks(toFloor || undefined);
  const preview = useQuery({
    queryKey: ['events', 'mover-preview', d.id, toDept, toDesk],
    queryFn: () => eventsApi.moverPreview({ userId: d.id, toDepartmentId: toDept || undefined, toDeskLocationId: toDesk || undefined }),
  });
  const p = preview.data;
  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
      <Card>
        <CardBody>
          <PersonSummary d={d} />
          <Form
            form={form}
            className="mt-4 flex flex-col gap-3"
            successMessage="Mover started"
            onSubmit={async (v) => {
              if (!v.toDepartmentId && !v.toFloorLocationId && !v.toDeskLocationId && !v.toManagerId) throw new Error('Choose at least one thing that changes: department, floor, desk or manager');
              await eventsApi.create({
                type: 'MOVER',
                userId: d.id,
                effectiveDate: v.effectiveDate,
                toDepartmentId: v.toDepartmentId || undefined,
                toFloorLocationId: v.toFloorLocationId || undefined,
                toDeskLocationId: v.toDeskLocationId || undefined,
                toManagerId: v.toManagerId || undefined,
                note: v.note || undefined,
              });
              form.reset(v);
              router.push(`/employees/${d.id}`);
            }}
          >
            <TextField name="effectiveDate" label="Effective date" type="date" required />
            <SelectField
              name="toDepartmentId"
              label={`New department (now ${d.department?.name ?? 'none'})`}
              options={[{ value: '', label: 'No change' }, ...depts.options.filter((o) => o.value !== d.department?.id)]}
            />
            <ComboboxField name="toManagerId" label={`New manager (now ${d.manager?.name ?? 'none'})`} options={mgr.options} onSearch={mgr.onSearch} loading={mgr.loading} placeholder="No change" />
            <SelectField name="toFloorLocationId" label={`New floor (now ${d.floor.name})`} options={[{ value: '', label: 'No change' }, ...floors.options]} />
            <SelectField
              name="toDeskLocationId"
              label="New desk"
              options={[{ value: '', label: 'No change' }, ...desks.options]}
              hint={toFloor ? 'Vacant desks on the new floor.' : 'Choose a floor to list vacant desks.'}
            />
            <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                Start mover
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
      <PreviewCard title="What happens to what they hold" loading={preview.isPending} error={preview.error}>
        {p && (
          <div className="flex flex-col gap-4 text-[13px]">
            <section>
              <h3 className="mb-1 flex items-center gap-2 text-xs font-medium text-fg-muted">
                Desk-bound {p.deskBound.staysWithDesk ? <Badge tone="info">Stays with the old desk</Badge> : <Badge>Desk is not changing</Badge>}
              </h3>
              {p.deskBound.items.length ? (
                <ul className="list-disc pl-5">
                  {p.deskBound.items.map((a) => (
                    <li key={a.assignmentId}>
                      <span className="font-mono text-xs">{a.tag}</span> {a.itemModel} {a.disposalPending && <DisposalPendingBadge />}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-fg-subtle">None</p>
              )}
            </section>
            <section>
              <h3 className="mb-1 text-xs font-medium text-fg-muted">Goes with the person</h3>
              {p.staysWithEmployee.length ? (
                <ul className="list-disc pl-5">
                  {p.staysWithEmployee.map((a) => (
                    <li key={a.assignmentId}>
                      <span className="font-mono text-xs">{a.tag}</span> {a.itemModel} {a.disposalPending && <DisposalPendingBadge />}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-fg-subtle">None</p>
              )}
            </section>
            <section>
              <h3 className="mb-1 text-xs font-medium text-fg-muted">Kit differences</h3>
              {p.kitDiff.add.length + p.kitDiff.remove.length === 0 ? (
                <p className="text-fg-subtle">{toDept ? 'The kits are the same.' : 'Choose a new department to compare kits.'}</p>
              ) : (
                <ul>
                  {p.kitDiff.add.map((l, i) => (
                    <li key={`a${i}`}>
                      <Badge tone="success">Add</Badge> {kitName(l)}
                    </li>
                  ))}
                  {p.kitDiff.remove.map((l, i) => (
                    <li key={`r${i}`} className="mt-1">
                      <Badge tone="warning">Remove</Badge> {kitName(l)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {p.seatsToRevoke.length > 0 && (
              <section>
                <h3 className="mb-1 text-xs font-medium text-fg-muted">Seats to revoke</h3>
                <ul className="list-disc pl-5">
                  {p.seatsToRevoke.map((s) => (
                    <li key={s.seatId}>{s.product}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </PreviewCard>
    </div>
  );
}

export default function MoverPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <FlowShell id={id} title="Start mover" description="Change department, floor, desk or manager from a date. Desk-bound items stay with the desk.">
      {(d) => <MoverForm d={d} />}
    </FlowShell>
  );
}
