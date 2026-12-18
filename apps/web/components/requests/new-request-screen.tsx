'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { UserField } from '@/components/assets/pickers';
import { Form, SelectField, SwitchField, TextField, TextareaField } from '@/components/forms/form';
import { CatalogueField } from '@/components/workflow/shared';
import { Button, Card, CardBody, ErrorState, PageHeader, Skeleton, notify } from '@/components/ui';
import { requestsApi } from '@/lib/api/requests';
import { useApiForm } from '@/lib/forms';
import { Can, useCan, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

// Mirrors the CreateRequest DTO of SRS 5.2.2: five fields for the requester, one extra for IT acting on behalf.
const schema = z
  .object({
    requestTypeId: z.string().min(1, 'Choose what kind of request this is'),
    itemModelId: z.string().min(1, 'Choose an item from the catalogue'),
    quantity: z.coerce.number({ message: 'Enter a quantity' }).int('Use a whole number').min(1, 'At least 1').max(1000, 'At most 1,000'),
    reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(1000, 'At most 1,000 characters'),
    urgent: z.boolean(),
    urgentReason: z.string().max(500, 'At most 500 characters').optional(),
    requesterId: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.urgent && (v.urgentReason ?? '').trim().length < 10) ctx.addIssue({ code: 'custom', path: ['urgentReason'], message: 'Say why it is urgent (at least 10 characters)' });
  });

function UrgentReason() {
  const urgent = useWatch({ name: 'urgent' });
  return urgent ? <TextareaField name="urgentReason" label="Why is it urgent?" required rows={2} maxLength={500} /> : null;
}

export function NewRequestScreen() {
  const router = useRouter();
  const { me } = useSession();
  const onBehalf = useCan('requests.create.onbehalf');
  const types = useQuery({ queryKey: ['request-types', 'active'], queryFn: requestsApi.types, staleTime: 60_000 });
  const form = useApiForm(schema, { defaultValues: { requestTypeId: '', itemModelId: '', quantity: 1, reason: '', urgent: false, urgentReason: '', requesterId: '' } });

  async function send(values: z.output<typeof schema>, submit: boolean) {
    const created = await requestsApi.create({
      requestTypeId: values.requestTypeId,
      reason: values.reason,
      urgent: values.urgent,
      ...(values.urgent ? { urgentReason: values.urgentReason?.trim() } : {}),
      ...(onBehalf && values.requesterId ? { requesterId: values.requesterId } : {}),
      lines: [{ itemModelId: values.itemModelId, quantity: values.quantity }],
      formData: {},
      submit,
    });
    notify.success(submit ? 'Request submitted' : 'Draft saved');
    router.push(created.id ? `/requests/${created.id}` : '/my-requests');
  }

  return (
    <>
      <PageHeader
        title="New request"
        breadcrumbs={[{ label: 'My requests', href: '/my-requests' }, { label: 'New' }]}
        description="Say what you need and why. Your manager and any other approvers are picked for you."
      />
      {types.isError ? (
        <ErrorState error={types.error} onRetry={() => void types.refetch()} />
      ) : (
        <Card className="max-w-xl">
          <CardBody>
            <Form form={form} className="flex flex-col gap-3" onSubmit={(v) => send(v as z.output<typeof schema>, true)}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-control bg-surface-2 px-3 py-2 text-[13px]">
                <dt className="text-fg-muted">Requester</dt>
                <dd>{me?.user.name ?? <Skeleton className="h-4 w-32" />}</dd>
                <dt className="text-fg-muted">Approval</dt>
                <dd className="text-fg-muted">Starts with your line manager, then the approvers the rules add.</dd>
              </dl>
              <Can perm="requests.create.onbehalf">
                <UserField name="requesterId" label="On behalf of" hint="Leave empty to raise it for yourself." />
              </Can>
              {types.isLoading ? (
                <Skeleton className="h-14 w-full" />
              ) : (
                <SelectField name="requestTypeId" label="Type" required placeholder="Choose a type" options={(types.data ?? []).map((t) => ({ value: t.id, label: t.name || sentenceCase(t.kind) }))} />
              )}
              <CatalogueField name="itemModelId" label="Item" required />
              <TextField name="quantity" label="Quantity" type="number" inputMode="numeric" required className="max-w-32" />
              <TextareaField name="reason" label="Reason" required rows={3} maxLength={1000} hint="What is it for? Approvers read this first." />
              <SwitchField name="urgent" label="This is urgent" />
              <UrgentReason />
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button
                  onClick={() =>
                    void form.handleSubmit(async (v) => {
                      try {
                        await send(v as z.output<typeof schema>, false);
                      } catch (e) {
                        notify.error(e);
                      }
                    })()
                  }
                  disabled={form.formState.isSubmitting}
                >
                  Save as draft
                </Button>
                <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                  Submit request
                </Button>
              </div>
            </Form>
          </CardBody>
        </Card>
      )}
    </>
  );
}
