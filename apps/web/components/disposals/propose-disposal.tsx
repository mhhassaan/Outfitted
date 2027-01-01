'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { optionsOf } from '@/components/assets/dialog-form';
import { useLookup } from '@/components/assets/pickers';
import { ComboboxField, Form, SelectField, TextareaField } from '@/components/forms/form';
import { Button, buttonVariants, Card, CardBody, EmptyState, ErrorState, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { assetsApi } from '@/lib/api/assets';
import { DISPOSAL_METHODS, disposalsApi } from '@/lib/api/disposals';
import { useApiForm } from '@/lib/forms';
import { useCan, useSession } from '@/lib/session';

const methods = ['RESALE', 'DONATION', 'SCRAP'] as const satisfies readonly (typeof DISPOSAL_METHODS)[number][];

const methodSchema = z.enum(methods, { error: 'Choose the disposal method' });

const schema = z.object({
  assetId: z.string().uuid('Choose an asset'),
  method: z.string().pipe(methodSchema),
  reason: z.string().trim().min(10, 'Enter a reason of at least 10 characters').max(1000),
});

const eligibleStatuses = ['IN_STOCK', 'IN_REPAIR'];

export function ProposeDisposal() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { isLoading } = useSession();
  const canPropose = useCan('disposals.propose');
  const canCost = useCan(['assets.cost.read', 'reports.finance']);
  const fromAsset = params.get('assetId') ?? '';
  const ticketId = params.get('ticketId');
  const back = ticketId ? `/tickets/${ticketId}` : fromAsset ? `/assets/${fromAsset}` : '/disposals';
  const form = useApiForm(schema, { defaultValues: { assetId: fromAsset, method: '', reason: '' } });
  const assetId = useWatch({ control: form.control, name: 'assetId' });
  const lookup = useLookup(
    'disposal-assets',
    async (q) => {
      const page = await assetsApi.list({ q, page: 1, pageSize: 25, 'filter[status]': eligibleStatuses, 'filter[disposalPending]': 'false' });
      return { ...page, items: page.items.filter((row) => !row.disposalPending && !row.lossReviewPending) };
    },
    (row) => ({ value: row.id, label: row.tag, description: row.itemModel.name }),
    canPropose,
  );
  const asset = useQuery({ queryKey: ['assets', 'detail', assetId], queryFn: () => assetsApi.get(assetId), enabled: canPropose && !!assetId });
  const a = asset.data;
  const eligible = a && eligibleStatuses.includes(a.status) && !a.disposalPending && !a.lossReviewPending;
  if (isLoading) return <Skeleton className="h-56 w-full" />;

  return (
    <>
      <PageHeader title="Propose disposal" breadcrumbs={[{ label: 'Disposals', href: '/disposals' }, { label: 'Propose disposal' }]} />
      {!canPropose ? (
        <EmptyState title="You do not have access" description="Ask your admin." />
      ) : (
        <Card className="max-w-xl">
          <CardBody>
            <Form
              form={form}
              successMessage="Disposal proposed"
              className="flex flex-col gap-4"
              onSubmit={async (values) => {
                const disposal = await disposalsApi.propose({ ...values, method: methodSchema.parse(values.method) });
                await Promise.all([qc.invalidateQueries({ queryKey: ['disposals'] }), qc.invalidateQueries({ queryKey: ['assets'] }), qc.invalidateQueries({ queryKey: ['tickets'] })]);
                router.push(`/disposals/${disposal.id}`);
              }}
            >
              <ComboboxField
                name="assetId"
                label="Asset"
                required
                {...lookup}
                selected={a ? { value: a.id, label: a.tag, description: a.itemModel.name } : undefined}
                placeholder="Search by tag or serial"
              />
              {assetId && asset.isPending && <Skeleton className="h-16 w-full" />}
              {asset.isError && <ErrorState error={asset.error} onRetry={() => void asset.refetch()} title="Could not load the asset" />}
              {a && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-border bg-surface-2 p-3 text-[13px]">
                  <StatusBadge value={a.status} />
                  {canCost && (
                    <span>
                      Current book value <Money value={a.bookValue} currency={a.currency} restricted={a.costMasked} className="ml-1 font-medium" />
                    </span>
                  )}
                  {!eligible && (
                    <p className="w-full text-fg-muted">
                      {a.disposalPending
                        ? 'This asset already has a disposal in progress.'
                        : a.lossReviewPending
                          ? 'This asset has a loss report under review.'
                          : 'Choose an asset in stock or in repair. A loss report opens the write-off process.'}
                    </p>
                  )}
                  {a.disposalPending && a.pendingDisposalId && (
                    <Link href={`/disposals/${a.pendingDisposalId}`} className="text-accent hover:underline">
                      Open pending disposal
                    </Link>
                  )}
                </div>
              )}
              <SelectField name="method" label="Method" required options={optionsOf(methods)} />
              <TextareaField name="reason" label="Reason" required rows={4} maxLength={1000} hint="At least 10 characters." />
              <p className="text-xs text-fg-muted">After approval, record the wipe method on the disposal if a wipe is required.</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Link href={back} className={buttonVariants()}>
                  Cancel
                </Link>
                <Button type="submit" variant="primary" disabled={!eligible} loading={form.formState.isSubmitting}>
                  Propose disposal
                </Button>
              </div>
            </Form>
          </CardBody>
        </Card>
      )}
    </>
  );
}
