'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { LocationField } from '@/components/assets/pickers';
import { clean } from '@/components/assets/schema-parts';
import { SelectField, TextField } from '@/components/forms/form';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { stockApi } from '@/lib/api/stock';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(120),
  kind: z.enum(['STORE', 'PANTRY']),
  locationId: z.string().min(1, 'Choose the floor or room it sits in'),
  responsibleName: z.string().max(120).optional(),
});

export function StockLocationsScreen() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['stock', 'locations', 'settings'], queryFn: () => stockApi.locations() });
  return (
    <>
      <PageHeader
        title="Stock locations"
        description="Stores and floor pantries that hold consumables. Each one sits at a floor or room."
        actions={
          <Can perm="settings.manage">
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              Add stock location
            </Button>
          </Can>
        }
      />
      {q.isLoading ? (
        <ScreenSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState title="No stock locations" description="Add a store before receiving stock." />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {q.data?.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[13px]">
                <span className="font-medium">{l.name}</span>
                <Badge>{sentenceCase(l.kind)}</Badge>
                <span className="text-fg-muted">{[l.locationName, l.responsibleName].filter(Boolean).join(' - ')}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <DialogForm
        open={creating}
        onOpenChange={setCreating}
        title="Add stock location"
        schema={schema}
        defaultValues={{ name: '', kind: 'STORE', locationId: '', responsibleName: '' }}
        submitLabel="Add location"
        successMessage="Stock location added"
        onSubmit={async (v) => {
          await stockApi.createLocation({ name: v.name, kind: v.kind, locationId: v.locationId, ...clean({ responsibleName: v.responsibleName?.trim() }) });
          await qc.invalidateQueries({ queryKey: ['stock', 'locations'] });
        }}
      >
        <TextField name="name" label="Name" required maxLength={120} />
        <SelectField name="kind" label="Kind" required options={optionsOf(['STORE', 'PANTRY'])} />
        <LocationField name="locationId" label="Sits at" required types={['FLOOR', 'ROOM']} />
        <TextField name="responsibleName" label="Responsible person" hint="Optional, for example the office boy of this floor." maxLength={120} />
      </DialogForm>
    </>
  );
}
