'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { z } from 'zod';
import { useLookup } from '@/components/assets/pickers';
import { ComboboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { Button, Card, CardBody, ErrorState, IconButton, PageHeader, notify } from '@/components/ui';
import { api } from '@/lib/api/client';
import { assetsApi } from '@/lib/api/assets';
import { attachmentsApi } from '@/lib/api/master';
import { rec, str, text, toPage } from '@/lib/api/normalize';
import { PRIORITIES, ticketsApi } from '@/lib/api/tickets';
import { useApiForm } from '@/lib/forms';
import { formatBytes } from '@/lib/save-blob';
import { sentenceCase } from '@/lib/utils';
import { MaintenanceNav } from './maintenance-nav';

const schema = z.object({
  assetId: z.string().min(1, 'Choose the asset'),
  title: z.string().trim().max(150, 'At most 150 characters').optional(),
  description: z.string().trim().min(10, 'Describe the fault in at least 10 characters').max(2000, 'At most 2,000 characters'),
  priority: z.enum(PRIORITIES),
});

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];

function AssetField() {
  const l = useLookup(
    'ticket-assets',
    async (q) =>
      toPage(await api.get<unknown>('/assets', { q, page: 1, pageSize: 20 }), (r) => ({
        id: text(r.id),
        tag: text(r.tag),
        status: text(r.status),
        model: text(rec(r.itemModel).name),
        holder: str(rec(r.currentHolder).name),
      })),
    (a) => ({ value: a.id, label: a.tag, description: [a.model, a.holder ? `held by ${a.holder}` : null].filter(Boolean).join(' - ') }),
  );
  return <ComboboxField name="assetId" label="Asset" required {...l} placeholder="Search by tag or serial" hint="Scan the label on the asset to open this form with the asset filled in." />;
}

/** SCR-45: report a fault. `?assetId=` comes from the scan page, the asset page and My items. */
function Screen() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const preset = params.get('assetId') ?? '';
  const asset = useQuery({ queryKey: ['assets', 'detail', preset], queryFn: () => assetsApi.get(preset), enabled: !!preset });
  const form = useApiForm(schema, { defaultValues: { assetId: preset, title: '', description: '', priority: 'MEDIUM' as const } });
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return notify.error('Use a PNG, JPEG, WEBP or PDF file');
    if (f.size > MAX_BYTES) return notify.error('The file is over 10 MB');
    setPhoto(f);
  };
  if (preset && asset.isError) return <ErrorState error={asset.error} onRetry={() => void asset.refetch()} />;
  const a = asset.data;
  return (
    <>
      <PageHeader
        title="Report a fault"
        description="The asset is marked in repair as soon as you send this, so nobody else is given it."
        breadcrumbs={[{ label: 'Tickets', href: '/tickets' }, { label: 'Report a fault' }]}
      />
      <MaintenanceNav />
      <Card className="max-w-xl">
        <CardBody>
          <Form
            form={form}
            className="flex flex-col gap-3"
            onSubmit={async (v) => {
              const t = await ticketsApi.create({ assetId: v.assetId, title: v.title || undefined, description: v.description, priority: v.priority });
              if (photo) {
                try {
                  await attachmentsApi.upload('TICKET', t.id, photo, 'PHOTO');
                } catch (e) {
                  notify.error(e);
                }
              }
              await Promise.all(['tickets', 'loans', 'assets', 'my-items', 'waiting'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
              notify.success(`Ticket ${t.displayNumber} opened`);
              router.push(`/tickets/${t.id}`);
            }}
          >
            {preset && a ? (
              <div className="rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px]">
                <span className="font-mono">{a.tag}</span> <span className="text-fg-muted">{[a.itemModel.manufacturer, a.itemModel.name].filter(Boolean).join(' ')}</span>
                {a.currentHolder && <span className="text-fg-muted"> · held by {a.currentHolder.name}</span>}
                {a.status === 'ON_LOAN' && <p className="mt-1 text-xs text-fg-muted">Sending this asset for repair ends the loan. IT can offer the borrower a loaner.</p>}
              </div>
            ) : (
              <AssetField />
            )}
            <TextareaField name="description" label="What is wrong?" required rows={5} maxLength={2000} hint="10 to 2,000 characters. What happens, when it started, any error shown." />
            <TextField name="title" label="Short title" maxLength={150} hint="Optional. Defaults to the start of the description." />
            <SelectField name="priority" label="Priority" required options={PRIORITIES.map((p) => ({ value: p, label: sentenceCase(p) }))} className="max-w-48" />
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Photo</span>
              <input ref={fileRef} type="file" accept={TYPES.join(',')} capture="environment" className="sr-only" aria-label="Choose a photo" onChange={(e) => pick(e.target.files?.[0])} />
              {photo ? (
                <p className="flex items-center gap-2 text-[13px]">
                  <Paperclip className="size-3.5 text-fg-muted" aria-hidden />
                  <span className="min-w-0 truncate">{photo.name}</span>
                  <span className="text-xs text-fg-subtle">{formatBytes(photo.size)}</span>
                  <IconButton label="Remove the photo" onClick={() => setPhoto(null)}>
                    <X className="size-3.5" aria-hidden />
                  </IconButton>
                </p>
              ) : (
                <div>
                  <Button type="button" leftIcon={<Paperclip className="size-3.5" aria-hidden />} onClick={() => fileRef.current?.click()}>
                    Add a photo
                  </Button>
                  <p className="mt-1 text-xs text-fg-subtle">Optional. PNG, JPEG, WEBP or PDF, up to 10 MB.</p>
                </div>
              )}
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                Send report
              </Button>
              <Button type="button" onClick={() => router.back()}>
                Cancel
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
    </>
  );
}

export function NewTicketScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
