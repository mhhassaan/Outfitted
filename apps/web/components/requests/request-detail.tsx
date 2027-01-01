'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Send } from 'lucide-react';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DialogForm } from '@/components/assets/dialog-form';
import { reason as reasonRule } from '@/components/assets/schema-parts';
import { SelectField, TextField, TextareaField, ComboboxField } from '@/components/forms/form';
import { useLookup } from '@/components/assets/pickers';
import { ApproveDialog, OverrideDialog, RejectDialog, useRefreshWorkflow } from '@/components/approvals/dialogs';
import { LinkButton, PersonLink } from '@/components/domain/people/shared';
import { ConfirmDialog, Badge, Button, Card, CardBody, CardHeader, CardTitle, DateText, ErrorState, Money, PageHeader, Skeleton, StatusBadge, Textarea, notify, ReasonDialog } from '@/components/ui';
import { useStockLocations, UrgentBadge, requestRef } from '@/components/workflow/shared';
import { api } from '@/lib/api/client';
import { toPage, text, str, rec } from '@/lib/api/normalize';
import { answerText, requestsApi, type ApprovalStep, type RequestDetail, type RequestLine } from '@/lib/api/requests';
import { Can, useCan, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const FINAL = ['COMPLETED', 'CANCELLED', 'REJECTED'];

function Timeline({ steps }: { steps: ApprovalStep[] }) {
  if (!steps.length) return <p className="text-[13px] text-fg-muted">No approval needed, or the chain has not been saved yet (it is saved when the request is submitted).</p>;
  return (
    <ol className="flex flex-col gap-3" aria-label="Approval chain">
      {steps.map((s) => {
        const skipped = s.status === 'SKIPPED_BY_OVERRIDE';
        return (
          <li key={s.id} className="grid grid-cols-[1.5rem_1fr] gap-x-2">
            <span className="mt-0.5 flex size-5 items-center justify-center rounded-full border border-border bg-surface-2 text-[11px] tnum">{s.stepOrder}</span>
            <div className="min-w-0 text-[13px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{s.approver?.name ?? 'Approver'}</span>
                {skipped ? <Badge>Skipped by executive override</Badge> : <StatusBadge value={s.status} />}
                {s.isExecutiveDecision && <Badge tone="info">Executive decision</Badge>}
              </div>
              {s.delegate && !skipped && <p className="text-fg-muted">Decided by {s.delegate.name} as delegate</p>}
              {s.decidedAt && (
                <p className="text-fg-muted">
                  <DateText value={s.decidedAt} withTime />
                </p>
              )}
              {s.comment && <p className="mt-0.5 max-w-[65ch] whitespace-pre-wrap">{s.comment}</p>}
              {skipped && s.skipReason && <p className="text-fg-muted">{s.skipReason}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Comments({ id, initial }: { id: string; initial: RequestDetail['comments'] }) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const q = useQuery({ queryKey: ['requests', id, 'comments'], queryFn: () => requestsApi.comments(id), initialData: initial, staleTime: 10_000 });
  const add = useMutation({
    mutationFn: () => requestsApi.addComment(id, body.trim()),
    onSuccess: async () => {
      setBody('');
      await qc.invalidateQueries({ queryKey: ['requests', id] });
    },
    onError: (e) => notify.error(e),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Comments</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        {q.data.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No comments yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {q.data.map((c) => (
              <li key={c.id} className="text-[13px]">
                <p className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">{c.author?.name ?? 'Someone'}</span>
                  <span className="text-xs text-fg-subtle">
                    <DateText value={c.createdAt} withTime />
                  </span>
                </p>
                <p className="max-w-[65ch] whitespace-pre-wrap break-words">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          <Textarea aria-label="Add a comment" placeholder="Write a comment" rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex justify-end">
            <Button type="submit" leftIcon={<Send className="size-3.5" aria-hidden />} loading={add.isPending} disabled={!body.trim()}>
              Comment
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

// ---- fulfil a line ------------------------------------------------------------------------------------------------

const fulfilSchema = z
  .object({
    /** What the dialog asks for: a held asset and a license seat need no input, so nothing below applies to them. */
    mode: z.enum(['pick', 'held', 'license']),
    source: z.enum(['stock', 'asset']),
    stockLocationId: z.string().optional(),
    assetId: z.string().optional(),
    quantity: z.coerce.number({ message: 'Enter a quantity' }).min(1, 'At least 1'),
  })
  .superRefine((v, ctx) => {
    if (v.mode !== 'pick') return;
    if (v.source === 'stock' && !v.stockLocationId) ctx.addIssue({ code: 'custom', path: ['stockLocationId'], message: 'Choose the store to issue from' });
    if (v.source === 'asset' && !v.assetId) ctx.addIssue({ code: 'custom', path: ['assetId'], message: 'Choose the asset to assign' });
  });

function AssetPick({ itemModelId }: { itemModelId: string | null }) {
  const l = useLookup(
    `fulfil-assets-${itemModelId ?? 'any'}`,
    async (q) =>
      toPage(await api.get<unknown>('/assets', { q, page: 1, pageSize: 20, 'filter[status]': 'IN_STOCK', ...(itemModelId ? { 'filter[itemModelId]': itemModelId } : {}) }), (r) => ({
        id: text(r.id),
        tag: text(r.tag),
        serial: str(r.serial),
        model: text(rec(r.itemModel).name),
      })),
    (a) => ({ value: a.id, label: a.tag, description: [a.model, a.serial].filter(Boolean).join(' - ') }),
  );
  return <ComboboxField name="assetId" label="Asset in stock" required {...l} placeholder="Search by tag or serial" />;
}

function FulfilDialog({ request, line, open, onOpenChange }: { request: RequestDetail; line: RequestLine | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshWorkflow();
  const stores = useStockLocations(undefined, open);
  const remaining = line ? Math.max(1, line.quantity - line.fulfilledQuantity) : 1;
  const isLicense = line?.targetKind === 'license';
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Fulfil: ${line?.label ?? ''}`}
      description={`${remaining} still to hand over. Everything is done in one step and recorded.`}
      schema={fulfilSchema}
      defaultValues={{
        mode: line?.reserved ? 'held' : isLicense ? 'license' : 'pick',
        source: line?.consumable ? 'stock' : line?.targetKind === 'asset' || request.kind === 'NEW_ITEM' || request.kind === 'REPLACEMENT' ? 'asset' : 'stock',
        stockLocationId: '',
        assetId: '',
        quantity: remaining,
      }}
      submitLabel="Fulfil"
      successMessage="Fulfilled"
      onSubmit={async (v) => {
        if (!line) return;
        const payload = line.reserved
          ? { lineId: line.id, quantity: 1 }
          : isLicense && line.softwareLicenseId
            ? { lineId: line.id, softwareLicenseId: line.softwareLicenseId, quantity: v.quantity }
            : v.source === 'asset'
              ? { lineId: line.id, assetId: v.assetId, quantity: 1 }
              : { lineId: line.id, stockLocationId: v.stockLocationId, quantity: v.quantity };
        await requestsApi.fulfil(request.id, { lines: [payload as never], ...(request.status === 'PENDING_APPROVAL' && request.urgent ? { urgentBeforeApproval: true } : {}) });
        await refresh();
      }}
    >
      {line?.reserved ? (
        <p className="text-[13px] text-fg-muted">
          The held asset {line.assetTag} is handed over to {request.toLocation ? request.toLocation.name : ((request.beneficiary ?? request.requester)?.name ?? 'the requester')}.
        </p>
      ) : isLicense ? (
        <p className="text-[13px] text-fg-muted">A seat of this license is assigned to {(request.beneficiary ?? request.requester)?.name ?? 'the requester'}.</p>
      ) : (
        <>
          <SelectField
            name="source"
            label="Hand over from"
            options={[
              { value: 'stock', label: 'Consumable stock' },
              { value: 'asset', label: 'A tagged asset' },
            ]}
          />
          <FulfilSource itemModelId={line?.itemModelId ?? null} stores={stores.options} />
        </>
      )}
      {!isLicense && !line?.reserved && <FulfilQuantity />}
    </DialogForm>
  );
}

/** Only stock is issued in a chosen quantity. A tagged asset is handed over one at a time, so the field would be ignored. */
function FulfilQuantity() {
  const { control } = useFormContext();
  const source = useWatch({ control, name: 'source' });
  return source === 'stock' ? <TextField name="quantity" label="Quantity" type="number" inputMode="numeric" className="max-w-32" /> : null;
}

function FulfilSource({ itemModelId, stores }: { itemModelId: string | null; stores: { value: string; label: string }[] }) {
  const { control } = useFormContext();
  const source = useWatch({ control, name: 'source' });
  return source === 'asset' ? <AssetPick itemModelId={itemModelId} /> : <SelectField name="stockLocationId" label="Store" required placeholder="Choose a store" options={stores} />;
}

const holdSchema = z.object({ assetId: z.string().min(1, 'Choose the asset to hold') });

function HoldDialog({ request, line, open, onOpenChange }: { request: RequestDetail; line: RequestLine | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Hold an asset: ${line?.label ?? ''}`}
      description="The asset stays in stock but nobody else can be given it. The first hold starts fulfilment, and the requester can no longer cancel."
      schema={holdSchema}
      defaultValues={{ assetId: '' }}
      submitLabel="Hold asset"
      successMessage="Asset held"
      onSubmit={async (v) => {
        if (!line) return;
        await requestsApi.reserve(request.id, line.id, v.assetId);
        await refresh();
      }}
    >
      <AssetPick itemModelId={line?.itemModelId ?? null} />
    </DialogForm>
  );
}

const costSchema = z.object({ estimatedUnitCost: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Use digits with up to two decimals'), reason: reasonRule() });

function CostDialog({ request, line, open, onOpenChange }: { request: RequestDetail; line: RequestLine | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Edit estimated cost"
      description="The change is audited with the old and the new value."
      schema={costSchema}
      defaultValues={{ estimatedUnitCost: line?.estimatedUnitCost?.toFixed(2) ?? '', reason: '' }}
      submitLabel="Save cost"
      successMessage="Cost updated"
      onSubmit={async (v) => {
        if (!line) return;
        await requestsApi.lineCost(request.id, line.id, v);
        await refresh();
      }}
    >
      <TextField name="estimatedUnitCost" label="Unit cost (PKR)" required inputMode="decimal" className="max-w-48" />
      <TextareaField name="reason" label="Reason" required rows={2} maxLength={1000} />
    </DialogForm>
  );
}

// ---- screen -------------------------------------------------------------------------------------------------------

export function RequestDetailScreen({ id }: { id: string }) {
  const { me } = useSession();
  const refresh = useRefreshWorkflow();
  const q = useQuery({ queryKey: ['requests', id], queryFn: () => requestsApi.get(id) });
  const canFulfil = useCan('requests.fulfil');
  const canOverride = useCan('approvals.override');
  const canDecideAny = useCan('approvals.decide.any');
  const [dialog, setDialog] = useState<null | 'cancel' | 'approve' | 'reject' | 'override'>(null);
  const [fulfilLine, setFulfilLine] = useState<RequestLine | null>(null);
  const [costLine, setCostLine] = useState<RequestLine | null>(null);
  const [holdLine, setHoldLine] = useState<RequestLine | null>(null);
  const [cancelLine, setCancelLine] = useState<RequestLine | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.isLoading)
    return (
      <>
        <PageHeader title={<Skeleton className="h-6 w-48" />} />
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]" aria-busy>
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load this request" />;

  const r = q.data;
  const isRequester = r.requester?.id === me?.user.id;
  const live = r.approvals.find((a) => a.id === r.currentApprovalId) ?? r.approvals.find((a) => a.status === 'PENDING' || a.status === 'ESCALATED');
  const pending = r.status === 'PENDING_APPROVAL' && !!live;
  const iDecide = pending && !!live && (live.approver?.id === me?.user.id || canDecideAny);
  const later = r.approvals.filter((a) => live && a.stepOrder > live.stepOrder && a.status === 'PENDING');
  const open = !FINAL.includes(r.status);
  const canCancel = open && (canFulfil || (isRequester && r.status !== 'IN_FULFILMENT'));
  const fulfillable = canFulfil && (r.status === 'APPROVED' || r.status === 'IN_FULFILMENT' || (r.status === 'PENDING_APPROVAL' && r.urgent));
  const selfBlocked = pending && r.requester?.id === me?.user.id;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      notify.success(ok);
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
    }
  }

  const lineCols = fulfillable || canFulfil;
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{requestRef(r.number)}</span>
            <StatusBadge value={r.status} />
            {r.urgent && <UrgentBadge />}
          </span>
        }
        breadcrumbs={[{ label: isRequester ? 'My requests' : 'Request queue', href: isRequester ? '/my-requests' : '/fulfilment' }, { label: requestRef(r.number) }]}
        description={[r.typeName || sentenceCase(r.kind), r.requester ? `for ${r.requester.name}` : null].filter(Boolean).join(' ')}
        actions={
          <>
            {r.status === 'DRAFT' && isRequester && (
              <Button variant="primary" loading={busy} onClick={() => void run(() => requestsApi.submit(r.id), 'Request submitted')}>
                Submit
              </Button>
            )}
            {iDecide && (
              <>
                <Button variant="success" onClick={() => setDialog('approve')} disabled={selfBlocked}>
                  Approve
                </Button>
                <Button variant="danger" onClick={() => setDialog('reject')} disabled={selfBlocked}>
                  Reject
                </Button>
              </>
            )}
            {pending && canOverride && !selfBlocked && (
              <Button variant="caution" onClick={() => setDialog('override')}>
                Override
              </Button>
            )}
            {canCancel && (
              <Button variant="danger" onClick={() => setDialog('cancel')}>
                Cancel request
              </Button>
            )}
          </>
        }
      />

      {r.override && (
        <div role="status" className="mb-4 flex gap-2 rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">
              Approved by executive override{r.override.by ? ` by ${r.override.by.name}` : ''}
              {r.override.at ? ' on ' : ''}
              {r.override.at && <DateText value={r.override.at} withTime />}
            </p>
            {r.override.reason && <p className="max-w-[65ch] whitespace-pre-wrap">{r.override.reason}</p>}
          </div>
        </div>
      )}
      {r.status === 'REJECTED' && r.rejectionReason && (
        <div role="status" className="mb-4 rounded-control border border-danger-border bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
          <p className="font-medium">Rejected</p>
          <p className="max-w-[65ch] whitespace-pre-wrap">{r.rejectionReason}</p>
        </div>
      )}
      {r.status === 'CANCELLED' && (
        <div role="status" className="mb-4 rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px]">
          <p className="font-medium">
            Cancelled{r.cancelledAt ? ' on ' : ''}
            {r.cancelledAt && <DateText value={r.cancelledAt} />}
          </p>
          {r.cancelReason && <p className="max-w-[65ch] whitespace-pre-wrap text-fg-muted">{r.cancelReason}</p>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Request</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-3 text-[13px]">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                <dt className="text-fg-muted">Requester</dt>
                <dd>{r.requester ? <PersonLink id={r.requester.id} name={r.requester.name} /> : '-'}</dd>
                {r.toLocation && (
                  <>
                    <dt className="text-fg-muted">To location</dt>
                    <dd>{r.toLocation.name}</dd>
                  </>
                )}
                {r.beneficiary && !r.toLocation && (
                  <>
                    <dt className="text-fg-muted">For</dt>
                    <dd>
                      <PersonLink id={r.beneficiary.id} name={r.beneficiary.name} />
                    </dd>
                  </>
                )}
                <dt className="text-fg-muted">Created</dt>
                <dd>
                  <DateText value={r.createdAt} withTime />
                </dd>
                <dt className="text-fg-muted">Estimated value</dt>
                <dd>
                  <Money value={r.estimatedValue} />
                </dd>
                {r.urgent && (
                  <>
                    <dt className="text-fg-muted">Urgent because</dt>
                    <dd className="whitespace-pre-wrap">{r.urgentReason ?? '-'}</dd>
                  </>
                )}
                {r.formAnswers.map(({ field, value }) => (
                  <div key={field.key} className="contents">
                    <dt className="text-fg-muted">{field.label}</dt>
                    <dd className="whitespace-pre-wrap">{answerText(field, value)}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <p className="text-fg-muted">Reason</p>
                <p className="max-w-[65ch] whitespace-pre-wrap break-words">{r.reason || '-'}</p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Lines</CardTitle>
            </CardHeader>
            <CardBody className="p-0">
              {r.lines.length === 0 ? (
                <p className="p-4 text-[13px] text-fg-muted">This request has no lines.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {r.lines.map((l) => {
                    const done = l.fulfilledQuantity >= l.quantity || l.cancelled;
                    return (
                      <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{l.label}</p>
                          <p className="text-xs text-fg-muted tnum">
                            {l.quantity} requested{l.fulfilledQuantity > 0 ? `, ${l.fulfilledQuantity} handed over` : ''}
                            {l.estimatedUnitCost !== null && (
                              <>
                                {' '}
                                at <Money value={l.estimatedUnitCost} /> each
                              </>
                            )}
                          </p>
                          {l.reserved && <p className="text-xs text-fg-muted">Held: {l.assetTag}</p>}
                          {fulfillable && !done && !l.cancelled && !l.canHandle && l.managedByName && (
                            <p className="mt-1 text-[13px] text-fg-muted">Only the {l.managedByName} role hands this item over.</p>
                          )}
                          {l.cancelled && <p className="text-xs text-fg-muted">Line cancelled: {l.cancelNote}</p>}
                          {l.note && <p className="text-xs text-fg-muted">{l.note}</p>}
                        </div>
                        {l.cancelled ? <StatusBadge value="CANCELLED" label="Line cancelled" /> : done && <StatusBadge value="COMPLETED" label="Handed over" />}
                        <div className="flex flex-wrap items-center gap-2">
                          {open && !done && (l.itemModelId || l.softwareLicenseId) && (r.status === 'APPROVED' || r.status === 'IN_FULFILMENT') && (
                            <Can perm="purchases.create">
                              <LinkButton href={`/purchases/requests/new?sourceRequestLineId=${l.id}`}>Purchase</LinkButton>
                            </Can>
                          )}
                          {lineCols && open && (
                            <div className="flex gap-2">
                              <Can perm={['requests.fulfil', 'reports.finance']}>
                                <Button size="sm" onClick={() => setCostLine(l)}>
                                  Edit cost
                                </Button>
                              </Can>
                              {fulfillable && !done && !l.cancelled && r.status !== 'PENDING_APPROVAL' && (
                                <Button size="sm" onClick={() => setCancelLine(l)}>
                                  Cancel line
                                </Button>
                              )}
                              {fulfillable && !done && l.reserved && (
                                <Button size="sm" onClick={() => void run(() => requestsApi.release(r.id, l.id), 'Asset released')}>
                                  Release
                                </Button>
                              )}
                              {fulfillable &&
                                !done &&
                                !l.reserved &&
                                l.targetKind === 'item' &&
                                !l.consumable &&
                                l.canHandle &&
                                l.quantity === 1 &&
                                (r.kind === 'NEW_ITEM' || r.kind === 'REPLACEMENT') &&
                                r.status !== 'PENDING_APPROVAL' && (
                                  <Button size="sm" onClick={() => setHoldLine(l)}>
                                    Hold asset
                                  </Button>
                                )}
                              {fulfillable && !done && l.canHandle && (
                                <Button size="sm" variant="primary" onClick={() => setFulfilLine(l)}>
                                  Fulfil
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
          <Comments id={r.id} initial={r.comments} />
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Approval chain</CardTitle>
          </CardHeader>
          <CardBody>
            <Timeline steps={r.approvals} />
          </CardBody>
        </Card>
      </div>

      {live && (
        <>
          <ApproveDialog
            approvalId={live.id}
            subject={requestRef(r.number)}
            open={dialog === 'approve'}
            onOpenChange={(o) => !o && setDialog(null)}
            inPlaceOf={live.approver?.id !== me?.user.id ? live.approver?.name : null}
          />
          <RejectDialog approvalId={live.id} subject={requestRef(r.number)} open={dialog === 'reject'} onOpenChange={(o) => !o && setDialog(null)} />
          <OverrideDialog
            approvalId={live.id}
            subject={requestRef(r.number)}
            open={dialog === 'override'}
            onOpenChange={(o) => !o && setDialog(null)}
            requester={r.requester?.name}
            skipped={[live, ...later].filter((s, i) => i > 0).map((s) => ({ id: s.id, stepOrder: s.stepOrder, approverName: s.approver?.name ?? null }))}
          />
        </>
      )}
      {canFulfil ? (
        <ReasonDialog
          open={dialog === 'cancel'}
          onOpenChange={(o) => !o && setDialog(null)}
          title={`Cancel ${requestRef(r.number)}?`}
          description="Open approvals are cancelled and reservations are released. The requester is told why."
          confirmLabel="Cancel request"
          cancelLabel="Keep request"
          loading={busy}
          onConfirm={async (reason) => {
            await run(() => requestsApi.cancel(r.id, reason), 'Request cancelled');
            setDialog(null);
          }}
        />
      ) : (
        <ConfirmDialog
          open={dialog === 'cancel'}
          onOpenChange={(o) => !o && setDialog(null)}
          title={`Cancel ${requestRef(r.number)}?`}
          description="Approvals that are still open are cancelled. You can raise a new request later."
          confirmLabel="Cancel request"
          cancelLabel="Keep request"
          destructive
          loading={busy}
          onConfirm={async () => {
            await run(() => requestsApi.cancel(r.id), 'Request cancelled');
            setDialog(null);
          }}
        />
      )}
      <FulfilDialog request={r} line={fulfilLine} open={!!fulfilLine} onOpenChange={(o) => !o && setFulfilLine(null)} />
      <HoldDialog request={r} line={holdLine} open={!!holdLine} onOpenChange={(o) => !o && setHoldLine(null)} />
      <ReasonDialog
        open={!!cancelLine}
        onOpenChange={(o) => !o && setCancelLine(null)}
        title={`Cancel the line: ${cancelLine?.label ?? ''}?`}
        description="The line is not fulfilled. A held asset is released. The request is complete when every other line is done. Give a note."
        confirmLabel="Cancel line"
        cancelLabel="Keep line"
        loading={busy}
        onConfirm={async (note) => {
          const target = cancelLine;
          if (!target) return;
          await run(() => requestsApi.cancelLine(r.id, target.id, note), 'Line cancelled');
          setCancelLine(null);
        }}
      />
      <CostDialog request={r} line={costLine} open={!!costLine} onOpenChange={(o) => !o && setCostLine(null)} />
    </>
  );
}
