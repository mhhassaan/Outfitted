'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { UserField } from '@/components/assets/pickers';
import { SelectField, TextField, TextareaField } from '@/components/forms/form';
import { WIPE_METHODS } from '@/lib/api/assets';
import { disposalsApi, type Disposal } from '@/lib/api/disposals';
import { attachmentsApi } from '@/lib/api/master';
import { useSession } from '@/lib/session';

interface ActionProps {
  disposal: Disposal;
  onClose: () => void;
  refresh: (updated: Disposal) => Promise<void>;
}

const wipeSchema = z.object({
  dataWipeMethod: z.string().pipe(z.enum(WIPE_METHODS, { error: 'Choose the recorded wipe method' })),
  wipeDoneById: z.string().uuid('Choose the person who performed the wipe'),
  wipeDoneAt: z.string().min(1, 'Enter the time of the wipe'),
  note: z.string().trim().max(1000),
});

export function RecordDisposalWipe({ disposal, onClose, refresh }: ActionProps) {
  const { me } = useSession();
  return (
    <DialogForm
      open
      onOpenChange={(open) => !open && onClose()}
      title="Record data wipe"
      schema={wipeSchema}
      defaultValues={{
        dataWipeMethod: disposal.dataWipeMethod ?? '',
        wipeDoneById: disposal.wipeDoneById ?? me?.user.id ?? '',
        wipeDoneAt: disposal.wipeDoneAt ? new Date(Date.parse(disposal.wipeDoneAt) + 5 * 3600_000).toISOString().slice(0, 16) : '',
        note: disposal.wipeNote ?? '',
      }}
      submitLabel="Save wipe record"
      successMessage="Wipe recorded"
      onSubmit={async (value) => {
        await refresh(await disposalsApi.wipe(disposal.id, { ...value, wipeDoneAt: new Date(`${value.wipeDoneAt}+05:00`).toISOString(), note: value.note || undefined }));
      }}
    >
      <SelectField
        name="dataWipeMethod"
        label="Wipe method"
        required
        options={optionsOf(disposal.asset.requiresDataWipe ? WIPE_METHODS.filter((method) => method !== 'NOT_APPLICABLE') : WIPE_METHODS)}
      />
      <UserField
        name="wipeDoneById"
        label="Performed by"
        required
        selected={disposal.wipeDoneBy ? { value: disposal.wipeDoneBy.id, label: disposal.wipeDoneBy.name } : me ? { value: me.user.id, label: me.user.name } : undefined}
      />
      <TextField name="wipeDoneAt" label="Wipe date and time" type="datetime-local" hint="Asia/Karachi" required />
      <TextareaField name="note" label="Note" maxLength={1000} />
    </DialogForm>
  );
}

const completeSchema = z.object({
  reason: z.string().trim().min(10, 'Enter a reason of at least 10 characters').max(1000),
  proceeds: z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with up to two decimal places'),
  counterparty: z.string().trim().max(150),
  certificateAttachmentId: z.string(),
});

export function CompleteDisposal({ disposal, onClose, refresh }: ActionProps) {
  const needsCertificate = disposal.method === 'SCRAP' || disposal.method === 'DONATION';
  const { data: documents } = useQuery({ queryKey: ['attachments', 'DISPOSAL', disposal.id], queryFn: () => attachmentsApi.list('DISPOSAL', disposal.id) });
  const certificates = documents?.filter((doc) => doc.kind !== 'INVOICE' && doc.kind !== 'QUOTE') ?? [];
  return (
    <DialogForm
      open
      onOpenChange={(open) => !open && onClose()}
      title="Complete disposal"
      description="The asset becomes disposed and its book value is recorded at completion."
      schema={completeSchema.refine((value) => !needsCertificate || value.certificateAttachmentId, {
        path: ['certificateAttachmentId'],
        message: 'Select a certificate or receipt. Upload the file first if needed.',
      })}
      defaultValues={{ reason: '', proceeds: '0.00', counterparty: '', certificateAttachmentId: disposal.certificateAttachmentId ?? '' }}
      submitLabel="Complete disposal"
      destructive
      successMessage="Disposal completed"
      onSubmit={async (value) => {
        await refresh(
          await disposalsApi.complete(disposal.id, { ...value, counterparty: value.counterparty || undefined, certificateAttachmentId: value.certificateAttachmentId || undefined, currency: 'PKR' }),
        );
      }}
    >
      <TextareaField name="reason" label="Reason" required maxLength={1000} hint="At least 10 characters." />
      <TextField name="proceeds" label="Proceeds (PKR)" inputMode="decimal" required />
      <TextField name="counterparty" label="Buyer or recipient" maxLength={150} />
      <SelectField
        name="certificateAttachmentId"
        label="Certificate or receipt"
        required={needsCertificate}
        options={[{ value: '', label: 'None selected' }, ...certificates.map((doc) => ({ value: doc.id, label: doc.name }))]}
        hint="Upload the file under Certificates and receipts on the disposal page."
      />
    </DialogForm>
  );
}
