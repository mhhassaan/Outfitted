'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DialogForm } from '@/components/assets/dialog-form';
import { CheckboxField, TextField, TextareaField } from '@/components/forms/form';
import { Input, notify } from '@/components/ui';
import { disposalsApi, type LossReportInput } from '@/lib/api/disposals';
import { useCan } from '@/lib/session';
import { attachmentsApi } from '@/lib/api/master';

const schema = z
  .object({
    reason: z.string().trim().min(10, 'Describe what happened in at least 10 characters').max(1000),
    theft: z.boolean(),
    policeReportRef: z.string().trim().max(60),
    lastSeenAt: z.string(),
  })
  .refine((value) => !value.theft || value.policeReportRef.length > 0, {
    path: ['policeReportRef'],
    message: 'Enter the police report reference for a theft',
  });

const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function TheftFields() {
  const { control } = useFormContext();
  const theft = useWatch({ control, name: 'theft' });
  return (
    <>
      <CheckboxField name="theft" label="The asset was stolen" />
      {theft && <TextField name="policeReportRef" label="Police report reference" maxLength={60} required />}
    </>
  );
}

export function ReportLostDialog({
  asset,
  onClose,
  submit,
  ticketId,
  description = 'The write-off goes to the line manager and then to Finance. The asset keeps its current status during review.',
  successMessage = 'Loss report sent for approval',
  submitLabel = 'Report lost',
}: {
  asset: { id: string; tag: string };
  onClose: () => void;
  ticketId?: string;
  submit?: (body: LossReportInput) => Promise<{ id: string } | void>;
  description?: string;
  successMessage?: string;
  submitLabel?: string;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const canUpload = useCan([ticketId ? 'tickets.manage' : 'assets.update', 'attachments.manage']);
  const [file, setFile] = useState<File | null>(null);
  const [uploaded, setUploaded] = useState<string | undefined>();
  return (
    <DialogForm
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Report ${asset.tag} lost`}
      description={description}
      destructive
      schema={schema}
      defaultValues={{ reason: '', theft: false, policeReportRef: '', lastSeenAt: '' }}
      submitLabel={submitLabel}
      onSubmit={async (value) => {
        let lossAttachmentId = uploaded;
        if (file && !lossAttachmentId) {
          lossAttachmentId = (await attachmentsApi.upload(ticketId ? 'TICKET' : 'ASSET', ticketId ?? asset.id, file, 'PROOF')).id;
          setUploaded(lossAttachmentId);
        }
        const body: LossReportInput = {
          reason: value.reason,
          theft: value.theft,
          policeReportRef: value.theft ? value.policeReportRef : undefined,
          lastSeenAt: value.lastSeenAt || undefined,
          lossAttachmentId,
        };
        const report = submit ? await submit(body) : await disposalsApi.reportLost(asset.id, body);
        notify.success(successMessage);
        if (report?.id) router.push(`/disposals/${report.id}`);
        await Promise.all(['disposals', 'assets', 'approvals', 'tickets', 'loans', 'my-items', 'waiting', 'attachments'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      }}
    >
      <TextareaField name="reason" label="What happened" required rows={3} maxLength={1000} />
      <TheftFields />
      <TextField name="lastSeenAt" label="Date last seen" type="date" />
      {canUpload && (
        <label className="space-y-1 text-[13px] font-medium">
          <span>Supporting document</span>
          <Input
            type="file"
            accept={FILE_TYPES.join(',')}
            className="h-auto w-full py-1.5"
            onChange={(e) => {
              const next = e.target.files?.[0] ?? null;
              if (next && (!FILE_TYPES.includes(next.type) || next.size === 0 || next.size > 10 * 1024 * 1024)) {
                e.target.value = '';
                setFile(null);
                setUploaded(undefined);
                notify.error('Choose a PDF, PNG, JPEG or WEBP file under 10 MB.');
                return;
              }
              setFile(next);
              setUploaded(undefined);
            }}
          />
          <span className="block text-xs font-normal text-fg-muted">Optional. PDF, PNG, JPEG or WEBP, up to 10 MB.</span>
        </label>
      )}
    </DialogForm>
  );
}
