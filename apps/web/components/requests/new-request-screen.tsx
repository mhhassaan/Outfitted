'use client';

import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { locationOption, useLookup, userOption } from '@/components/assets/pickers';
import { UnsavedChangesGuard } from '@/components/forms/form';
import { Badge, Button, Card, CardBody, Combobox, ErrorState, Field, IconButton, Input, PageHeader, Select, Skeleton, Switch, Textarea, notify, type ComboboxOption } from '@/components/ui';
import { catalogueItem, catalogueOption } from '@/components/workflow/shared';
import { api } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { toPage } from '@/lib/api/normalize';
import { lookupsApi } from '@/lib/api/assets';
import { answerText, requestsApi, type FormField, type RequestTypeLite } from '@/lib/api/requests';
import { useCan, useSession } from '@/lib/session';
import { cn, plural, sentenceCase } from '@/lib/utils';
import {
  KIND_HELP,
  MAX_LINES,
  MAX_QUANTITY,
  TARGET_LABEL,
  hasQuantity,
  keepLines,
  lineBody,
  lineIndexOf,
  linesProblem,
  reasonProblem,
  targetsOf,
  type DraftLine,
  type LineTarget,
} from './request-lines';

const STEPS = ['Type', 'Items', 'Reason', 'Review'] as const;

function Steps({ step }: { step: number }) {
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-2 text-[13px]" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === step ? 'step' : undefined}>
          <span
            className={cn(
              'flex size-5 items-center justify-center rounded-full border text-xs tnum',
              i === step ? 'border-accent bg-accent text-white' : i < step ? 'border-accent text-accent' : 'border-border text-fg-subtle',
            )}
          >
            {i + 1}
          </span>
          <span className={cn(i === step ? 'font-medium' : 'text-fg-muted')}>{s}</span>
          {i < STEPS.length - 1 && <span aria-hidden className="mx-1 h-px w-6 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

let seq = 0;
const nextKey = () => `line-${++seq}`;

/** Adds one line: a catalogue item, a software license, or something the requester holds. */
function LineAdder({ kind, holderId, self, existing, onAdd }: { kind: string; holderId: string; self: boolean; existing: DraftLine[]; onAdd: (l: DraftLine) => void }) {
  const targets = targetsOf(kind);
  const [target, setTarget] = useState<LineTarget>(targets[0]);
  const active = targets.includes(target) ? target : targets[0];
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  const [quantity, setQuantity] = useState('1');

  const items = useLookup(
    `req-catalogue-${kind}`,
    async (q) =>
      toPage(
        await api.get<unknown>('/item-models/catalogue', {
          q,
          page: 1,
          pageSize: 25,
          ...(kind === 'CONSUMABLE' ? { 'filter[kind]': 'CONSUMABLE' } : kind === 'NEW_ITEM' || kind === 'REPLACEMENT' ? { 'filter[kind]': 'ASSET' } : {}),
        }),
        catalogueItem,
      ),
    catalogueOption,
    active === 'item',
  );
  const licenses = useLookup(
    'req-licenses',
    (q) => requestsApi.licenseCatalogue(q),
    (l) => ({ value: l.id, label: l.name, description: [l.vendor, l.hasFreeSeats ? null : 'No free seats yet'].filter(Boolean).join(' - ') || undefined }),
    active === 'license' && kind === 'LICENSE',
  );
  const held = useQuery({
    queryKey: ['request-holdings', holderId],
    queryFn: () => requestsApi.holdings(holderId, self),
    staleTime: 15_000,
    enabled: active === 'asset' || (active === 'license' && kind !== 'LICENSE'),
  });

  const taken = new Set(existing.map((l) => l.refId));
  const heldAssets = (held.data?.assets ?? []).filter((a) => !taken.has(a.id)).map((a) => ({ value: a.id, label: a.tag, description: a.model }));
  const heldSeats = (held.data?.seats ?? []).filter((s) => !taken.has(s.licenseId)).map((s) => ({ value: s.licenseId, label: s.product, description: 'Software seat' }));

  const pickerProps =
    active === 'item'
      ? { options: items.options, onSearch: items.onSearch, loading: items.loading, placeholder: 'Search the catalogue' }
      : active === 'license' && kind === 'LICENSE'
        ? { options: licenses.options, onSearch: licenses.onSearch, loading: licenses.loading, placeholder: 'Search licenses' }
        : active === 'license'
          ? { options: heldSeats, loading: held.isLoading, placeholder: 'Choose a seat you hold', emptyText: 'No software seats to return' }
          : {
              options: heldAssets,
              loading: held.isLoading,
              placeholder: 'Choose something you hold',
              emptyText: self ? 'You hold nothing that is not already on the request' : 'This person holds nothing that is not already on the request',
            };

  function add() {
    if (!picked) return;
    const q = Number.parseInt(quantity, 10);
    onAdd({ key: nextKey(), target: active, refId: picked.value, label: picked.label, detail: picked.description, quantity: active === 'item' ? (Number.isFinite(q) ? q : 0) : 1 });
    setPicked(null);
    setQuantity('1');
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border border-dashed border-border-strong p-3" data-testid="line-adder">
      {targets.length > 1 && (
        <Field label="What is it about" className="max-w-xs">
          {(ids) => (
            <Select
              id={ids.id}
              value={active}
              onValueChange={(v) => {
                setTarget((v as LineTarget) ?? targets[0]);
                setPicked(null);
              }}
              options={targets.map((t) => ({
                value: t,
                label:
                  kind === 'RETURN'
                    ? t === 'asset'
                      ? 'Equipment I hold'
                      : 'A software seat I hold'
                    : kind === 'REPLACEMENT'
                      ? t === 'asset'
                        ? 'Something I hold, to replace'
                        : 'A catalogue model'
                      : TARGET_LABEL[t],
              }))}
            />
          )}
        </Field>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field label={active === 'item' ? 'Item' : active === 'license' ? 'License' : 'Asset'} className="min-w-64 flex-1">
          {(ids) => <Combobox id={ids.id} value={picked} onValueChange={setPicked} {...pickerProps} />}
        </Field>
        {active === 'item' && (
          <Field label="Quantity" className="w-28">
            {(ids) => <Input id={ids.id} type="number" inputMode="numeric" min={1} max={MAX_QUANTITY} value={quantity} onChange={(e) => setQuantity(e.target.value)} />}
          </Field>
        )}
        <Button onClick={add} disabled={!picked || existing.length >= MAX_LINES}>
          Add to request
        </Button>
      </div>
      {active === 'item' && (kind === 'NEW_ITEM' || kind === 'REPLACEMENT') && (
        <p className="text-xs text-fg-subtle">Tagged equipment only. For pens, paper and other consumables, use the Consumable request type.</p>
      )}
    </div>
  );
}

/** One extra question of the request type (Settings > Request types). */
function QuestionField({ field, value, error, onChange }: { field: FormField; value: unknown; error?: string; onChange: (v: unknown) => void }) {
  if (field.type === 'boolean') return <Switch checked={value === true} onCheckedChange={onChange} label={field.label} />;
  return (
    <Field label={field.label} required={field.required} error={error}>
      {(ids) =>
        field.type === 'textarea' ? (
          <Textarea
            id={ids.id}
            rows={3}
            maxLength={2000}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={ids.invalid || undefined}
            aria-describedby={ids.describedBy}
          />
        ) : field.type === 'select' ? (
          <Select
            id={ids.id}
            value={typeof value === 'string' && value ? value : null}
            onValueChange={(v) => onChange(v ?? '')}
            options={field.options.map((o) => ({ value: o, label: o }))}
            invalid={ids.invalid}
            aria-describedby={ids.describedBy}
          />
        ) : (
          <Input
            id={ids.id}
            type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
            maxLength={field.type === 'text' ? 200 : undefined}
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => onChange(field.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)}
            aria-invalid={ids.invalid || undefined}
            aria-describedby={ids.describedBy}
          />
        )
      }
    </Field>
  );
}

export function NewRequestScreen() {
  const router = useRouter();
  const { me } = useSession();
  const onBehalf = useCan('requests.create.onbehalf');
  const types = useQuery({ queryKey: ['request-types', 'active'], queryFn: requestsApi.types, staleTime: 60_000 });

  const [step, setStep] = useState(0);
  const [type, setType] = useState<RequestTypeLite | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [reason, setReason] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [urgentReason, setUrgentReason] = useState('');
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [requester, setRequester] = useState<ComboboxOption | null>(null);
  const [beneficiary, setBeneficiary] = useState<ComboboxOption | null>(null);
  const [toPlace, setToPlace] = useState<ComboboxOption | null>(null);
  const [targetKind, setTargetKind] = useState<'person' | 'location'>('person');
  const [errors, setErrors] = useState<{ type?: string; lines?: string; reason?: string; urgentReason?: string; beneficiary?: string; toLocation?: string; form?: Record<string, string> }>({});
  const [serverMsg, setServerMsg] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const [sent, setSent] = useState(false);

  const users = useLookup('req-users', lookupsApi.users, userOption, onBehalf);
  const people = useLookup('req-beneficiary', lookupsApi.users, userOption, type?.kind === 'TRANSFER');
  const places = useLookup('req-to-location', (q) => lookupsApi.locations(q), locationOption, type?.kind === 'TRANSFER');

  const kind = type?.kind ?? 'NEW_ITEM';
  const holderId = requester?.value ?? me?.user.id ?? '';
  // EMP-06: "Return" on My items opens this form with the type and the item already filled in.
  const params = useSearchParams();
  const prefilled = useRef(false);
  useEffect(() => {
    const wanted = params.get('type');
    const assetId = params.get('assetId');
    if (prefilled.current || !wanted || !types.data) return;
    const t = types.data.find((x) => x.code.toLowerCase() === wanted.toLowerCase());
    if (!t) return;
    prefilled.current = true;
    setType(t);
    if (assetId && t.kind === 'RETURN') {
      setLines([{ key: nextKey(), target: 'asset', refId: assetId, label: params.get('tag') ?? 'Item', detail: params.get('model') ?? undefined, quantity: 1 }]);
      setStep(2);
    } else setStep(1);
  }, [params, types.data]);
  const dirty = !sent && (!!type || lines.length > 0 || reason.length > 0);
  const typeOptions = useMemo(() => (types.data ?? []).map((t) => ({ value: t.id, label: t.name || sentenceCase(t.kind) })), [types.data]);

  function chooseType(id: string | null) {
    const t = (types.data ?? []).find((x) => x.id === id) ?? null;
    setType(t);
    setAnswers({});
    setErrors((e) => ({ ...e, type: undefined }));
    if (t) {
      setLines((cur) => keepLines(cur, t.kind));
      if (!t.allowUrgent) setUrgent(false);
    }
  }

  function next() {
    if (step === 0) {
      if (!type) return setErrors({ type: 'Choose what kind of request this is' });
      if (type.kind === 'TRANSFER' && targetKind === 'person' && !beneficiary) return setErrors({ beneficiary: 'Choose who receives it' });
      if (type.kind === 'TRANSFER' && targetKind === 'location' && !toPlace) return setErrors({ toLocation: 'Choose the location that receives it' });
    }
    if (step === 1) {
      const p = linesProblem(lines);
      if (p) return setErrors({ lines: p });
    }
    if (step === 2) {
      const p = reasonProblem(reason, urgent, urgentReason);
      const missing = (type?.formSchema ?? []).filter((f) => f.required && f.type !== 'boolean' && (answers[f.key] === undefined || answers[f.key] === ''));
      if (p.reason || p.urgentReason || missing.length) {
        setErrors({ ...p, form: Object.fromEntries(missing.map((f) => [f.key, `${f.label} is required`])) });
        return;
      }
    }
    setErrors({});
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function send(submit: boolean) {
    if (!type) return;
    setBusy(submit ? 'submit' : 'draft');
    setServerMsg(null);
    setLineErrors({});
    try {
      const created = await requestsApi.create({
        requestTypeId: type.id,
        reason: reason.trim(),
        urgent,
        ...(urgent ? { urgentReason: urgentReason.trim() } : {}),
        ...(onBehalf && requester ? { requesterId: requester.value } : {}),
        ...(type.kind === 'TRANSFER' && targetKind === 'person' && beneficiary ? { beneficiaryId: beneficiary.value } : {}),
        ...(type.kind === 'TRANSFER' && targetKind === 'location' && toPlace ? { toLocationId: toPlace.value } : {}),
        lines: lines.map(lineBody),
        formData: Object.fromEntries((type.formSchema ?? []).filter((f) => answers[f.key] !== undefined && answers[f.key] !== '').map((f) => [f.key, answers[f.key]])),
        submit,
      });
      setSent(true);
      notify.success(submit ? 'Request submitted' : 'Draft saved');
      router.push(created.id ? `/requests/${created.id}` : '/my-requests');
    } catch (e) {
      if (e instanceof ApiError && e.fields.length) {
        const byLine: Record<number, string> = {};
        const rest: string[] = [];
        for (const f of e.fields) {
          const i = lineIndexOf(f.field);
          if (i !== null) byLine[i] = f.message;
          else rest.push(`${f.field}: ${f.message}`);
        }
        setLineErrors(byLine);
        setServerMsg(rest.length ? rest.join('. ') : 'Fix the lines marked below, then try again.');
      } else {
        notify.error(e);
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <PageHeader title="New request" breadcrumbs={[{ label: 'My requests', href: '/my-requests' }, { label: 'New' }]} />
      {types.isError ? (
        <ErrorState error={types.error} onRetry={() => void types.refetch()} />
      ) : (
        <Card className="max-w-2xl">
          <CardBody className="flex flex-col gap-4">
            <Steps step={step} />
            {serverMsg && (
              <div role="alert" className="rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
                {serverMsg}
              </div>
            )}

            {step === 0 && (
              <div className="flex flex-col gap-3">
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-control bg-surface-2 px-3 py-2 text-[13px]">
                  <dt className="text-fg-muted">Requester</dt>
                  <dd>{requester?.label ?? me?.user.name ?? <Skeleton className="h-4 w-32" />}</dd>
                  <dt className="text-fg-muted">Approval</dt>
                  <dd className="text-fg-muted">Starts with your line manager, then the approvers the rules add.</dd>
                </dl>
                {onBehalf && (
                  <Field label="On behalf of" hint="Leave empty to raise it for yourself.">
                    {(ids) => (
                      <Combobox
                        id={ids.id}
                        value={requester}
                        onValueChange={(o) => {
                          setRequester(o);
                          setLines([]);
                        }}
                        {...users}
                        placeholder="Search by name or code"
                      />
                    )}
                  </Field>
                )}
                <Field label="Type" required error={errors.type}>
                  {(ids) =>
                    types.isLoading ? (
                      <Skeleton className="h-8 w-full" />
                    ) : (
                      <Select
                        id={ids.id}
                        value={type?.id ?? null}
                        onValueChange={chooseType}
                        options={typeOptions}
                        placeholder="Choose a type"
                        invalid={ids.invalid}
                        aria-describedby={ids.describedBy}
                      />
                    )
                  }
                </Field>
                {type && (
                  <p className="text-[13px] text-fg-muted" data-testid="kind-help">
                    <Badge className="mr-2">{sentenceCase(type.kind)}</Badge>
                    {type.description ?? KIND_HELP[type.kind]}
                  </p>
                )}
                {type?.kind === 'TRANSFER' && (
                  <>
                    <Field label="Hand over to" className="max-w-xs">
                      {(ids) => (
                        <Select
                          id={ids.id}
                          value={targetKind}
                          onValueChange={(v) => setTargetKind((v as 'person' | 'location') ?? 'person')}
                          options={[
                            { value: 'person', label: 'A person' },
                            { value: 'location', label: 'A location' },
                          ]}
                        />
                      )}
                    </Field>
                    {targetKind === 'person' ? (
                      <Field label="Receiving person" required hint="Who the item is handed over to." error={errors.beneficiary}>
                        {(ids) => <Combobox id={ids.id} value={beneficiary} onValueChange={setBeneficiary} {...people} placeholder="Search by name or code" invalid={ids.invalid} />}
                      </Field>
                    ) : (
                      <Field label="Receiving location" required hint="The room or desk that receives the item." error={errors.toLocation}>
                        {(ids) => <Combobox id={ids.id} value={toPlace} onValueChange={setToPlace} {...places} placeholder="Search by name" invalid={ids.invalid} />}
                      </Field>
                    )}
                  </>
                )}
              </div>
            )}

            {step === 1 && type && (
              <div className="flex flex-col gap-3">
                <p className="text-[13px] text-fg-muted">{KIND_HELP[kind]}</p>
                {lines.length > 0 && (
                  <ul className="divide-y divide-border rounded-card border border-border" aria-label="Lines of the request">
                    {lines.map((l, i) => (
                      <li key={l.key} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[13px]">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{l.label}</p>
                          <p className="text-xs text-fg-muted">{[TARGET_LABEL[l.target], l.detail].filter(Boolean).join(' - ')}</p>
                          {lineErrors[i] && (
                            <p role="alert" className="text-xs text-danger-fg">
                              {lineErrors[i]}
                            </p>
                          )}
                        </div>
                        {hasQuantity(l) && (
                          <Input
                            aria-label={`Quantity of ${l.label}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={MAX_QUANTITY}
                            className="w-20"
                            value={Number.isFinite(l.quantity) ? l.quantity : ''}
                            onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, quantity: Number.parseInt(e.target.value, 10) } : x)))}
                          />
                        )}
                        <IconButton label={`Remove ${l.label}`} onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}>
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                )}
                <LineAdder
                  kind={kind}
                  holderId={holderId}
                  self={!requester || requester.value === me?.user.id}
                  existing={lines}
                  onAdd={(l) => {
                    setLines((cur) => [...cur, l]);
                    setErrors({});
                  }}
                />
                {errors.lines && (
                  <p role="alert" className="text-xs text-danger-fg">
                    {errors.lines}
                  </p>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="flex flex-col gap-3">
                <Field label="Reason" required hint="What is it for? Approvers read this first." error={errors.reason}>
                  {(ids) => (
                    <Textarea
                      id={ids.id}
                      rows={3}
                      maxLength={1000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      aria-invalid={ids.invalid || undefined}
                      aria-describedby={ids.describedBy}
                    />
                  )}
                </Field>
                {(type?.formSchema ?? []).map((f) => (
                  <QuestionField key={f.key} field={f} value={answers[f.key]} error={errors.form?.[f.key]} onChange={(v) => setAnswers((a) => ({ ...a, [f.key]: v }))} />
                ))}
                <Switch checked={urgent} onCheckedChange={setUrgent} disabled={type ? !type.allowUrgent : false} label="This is urgent" />
                {urgent && (
                  <Field label="Why is it urgent?" required error={errors.urgentReason}>
                    {(ids) => (
                      <Textarea
                        id={ids.id}
                        rows={2}
                        maxLength={500}
                        value={urgentReason}
                        onChange={(e) => setUrgentReason(e.target.value)}
                        aria-invalid={ids.invalid || undefined}
                        aria-describedby={ids.describedBy}
                      />
                    )}
                  </Field>
                )}
              </div>
            )}

            {step === 3 && type && (
              <div className="flex flex-col gap-3" data-testid="review">
                <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-[13px]">
                  <dt className="text-fg-muted">Type</dt>
                  <dd>{type.name || sentenceCase(type.kind)}</dd>
                  <dt className="text-fg-muted">Requester</dt>
                  <dd>{requester?.label ?? me?.user.name}</dd>
                  {kind === 'TRANSFER' && targetKind === 'person' && beneficiary && (
                    <>
                      <dt className="text-fg-muted">Receiving person</dt>
                      <dd>{beneficiary.label}</dd>
                    </>
                  )}
                  {kind === 'TRANSFER' && targetKind === 'location' && toPlace && (
                    <>
                      <dt className="text-fg-muted">Receiving location</dt>
                      <dd>{toPlace.label}</dd>
                    </>
                  )}
                  <dt className="text-fg-muted">{plural(lines.length, 'Line')}</dt>
                  <dd>
                    <ul className="flex flex-col gap-0.5">
                      {lines.map((l) => (
                        <li key={l.key}>
                          {hasQuantity(l) && l.quantity > 1 ? `${l.quantity} x ` : ''}
                          {l.label} <span className="text-fg-muted">({TARGET_LABEL[l.target].toLowerCase()})</span>
                        </li>
                      ))}
                    </ul>
                  </dd>
                  <dt className="text-fg-muted">Reason</dt>
                  <dd className="whitespace-pre-wrap">{reason.trim()}</dd>
                  {(type.formSchema ?? []).map((f) => (
                    <div key={f.key} className="contents">
                      <dt className="text-fg-muted">{f.label}</dt>
                      <dd className="whitespace-pre-wrap">{answerText(f, answers[f.key])}</dd>
                    </div>
                  ))}
                  {urgent && (
                    <>
                      <dt className="text-fg-muted">Urgent</dt>
                      <dd>
                        <Badge tone="danger">Urgent</Badge> {urgentReason.trim()}
                      </dd>
                    </>
                  )}
                </dl>
                <p className="text-xs text-fg-muted">Submitting sends it to your approvers. A draft stays with you until you submit it.</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button onClick={() => (step === 0 ? router.push('/my-requests') : setStep((s) => s - 1))} disabled={busy !== null}>
                {step === 0 ? 'Cancel' : 'Back'}
              </Button>
              <div className="flex flex-wrap gap-2">
                {step === STEPS.length - 1 ? (
                  <>
                    <Button onClick={() => void send(false)} loading={busy === 'draft'} disabled={busy !== null}>
                      Save as draft
                    </Button>
                    <Button variant="primary" onClick={() => void send(true)} loading={busy === 'submit'} disabled={busy !== null}>
                      Submit request
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" onClick={next}>
                    Next
                  </Button>
                )}
              </div>
            </div>
          </CardBody>
        </Card>
      )}
    </>
  );
}
