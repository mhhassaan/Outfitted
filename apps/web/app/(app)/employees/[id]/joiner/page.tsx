'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { FlowShell, PersonSummary, PreviewCard } from '@/components/domain/people/flow';
import { useFloors, useVacantDesks } from '@/components/domain/people/shared';
import { Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, Badge } from '@/components/ui';
import { eventsApi, type EmployeeDetail } from '@/lib/api/people';
import { useApiForm } from '@/lib/forms';

const schema = z.object({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the start date'),
  toFloorLocationId: z.string().min(1, 'Choose a floor'),
  toDeskLocationId: z.string(),
  note: z.string().max(1000, 'At most 1,000 characters'),
});

function JoinerForm({ d }: { d: EmployeeDetail }) {
  const router = useRouter();
  const floors = useFloors();
  const form = useApiForm(schema, { defaultValues: { effectiveDate: d.joinedAt, toFloorLocationId: d.floor.id, toDeskLocationId: d.desk?.id ?? '', note: '' } });
  const floor = useWatch({ control: form.control, name: 'toFloorLocationId' });
  const desks = useVacantDesks(floor || undefined);
  const deskOptions = [{ value: '', label: 'No desk yet' }, ...desks.options, ...(d.desk && !desks.options.some((o) => o.value === d.desk?.id) ? [{ value: d.desk.id, label: d.desk.name }] : [])];
  const preview = useQuery({ queryKey: ['events', 'joiner-preview', d.id], queryFn: () => eventsApi.joinerPreview({ userId: d.id }) });
  const lines = preview.data?.kit.lines ?? [];

  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
      <Card>
        <CardBody>
          <PersonSummary d={d} />
          <Form
            form={form}
            className="mt-4 flex flex-col gap-3"
            successMessage="Joiner started"
            onSubmit={async (v) => {
              await eventsApi.create({
                type: 'JOINER',
                userId: d.id,
                effectiveDate: v.effectiveDate,
                toFloorLocationId: v.toFloorLocationId,
                toDeskLocationId: v.toDeskLocationId || undefined,
                note: v.note || undefined,
              });
              form.reset(v);
              router.push(`/employees/${d.id}`);
            }}
          >
            <TextField name="effectiveDate" label="Start date" type="date" required />
            <SelectField name="toFloorLocationId" label="Floor" required options={floors.options} placeholder="Choose a floor" />
            <SelectField name="toDeskLocationId" label="Desk" options={deskOptions} hint="Vacant desks on the chosen floor." />
            <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                {preview.isPending || lines.length > 0 ? 'Create kit request' : 'Start joiner without a kit'}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
      <PreviewCard title="Kit this person will receive" loading={preview.isPending} error={preview.error} empty="No kit is set for this department">
        {preview.data && (
          <div className="flex flex-col gap-2 text-[13px]">
            <p className="text-fg-muted">
              {preview.data.kit.kitName ? (
                <>
                  Kit <strong className="text-fg">{preview.data.kit.kitName}</strong>
                </>
              ) : (
                'No kit found for this department and employment type.'
              )}
            </p>
            {lines.length > 0 ? (
              <ul className="divide-y divide-border">
                {lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1.5">
                    <span>{String(l.name ?? l.label ?? l.itemModelId ?? l.softwareLicenseId ?? 'Item')}</span>
                    <span className="tnum text-fg-muted">× {String(l.quantity ?? 1)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-warning-fg">
                This kit has no items, so no kit request is made and IT will not see anything. Add items to the kit in Settings, or choose another employment type or department.
              </p>
            )}
            {preview.data.requestWillBePreApproved && (
              <Badge tone="info" className="self-start">
                Request is pre-approved
              </Badge>
            )}
          </div>
        )}
      </PreviewCard>
    </div>
  );
}

export default function JoinerPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <FlowShell id={id} title="Start joiner">
      {(d) => <JoinerForm d={d} />}
    </FlowShell>
  );
}
