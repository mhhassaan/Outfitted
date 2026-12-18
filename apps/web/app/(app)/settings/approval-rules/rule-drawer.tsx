'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { UserField } from '@/components/assets/pickers';
import { CheckboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { Badge, Button, IconButton, notify } from '@/components/ui';
import { APPROVER_TYPES, APPROVER_TYPE_LABEL, POSITION_KEYS, POSITION_LABEL, RULE_SUBJECTS, approvalRulesApi, type ApprovalRule, type RuleBody, type RuleSubject } from '@/lib/api/approval-rules';
import { useApiForm } from '@/lib/forms';
import { sentenceCase } from '@/lib/utils';
import { FormDrawer } from '../_components/kit';
import { OptionalSelectField, useRuleLookups } from './rule-lookups';
import { SimulatePanel } from './simulate-panel';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const cents = (v: string) => {
  const [w, f = ''] = v.split('.');
  return BigInt(w) * 100n + BigInt((f + '00').slice(0, 2));
};

// Mirrors CreateApprovalRuleBody (apps/api/src/approvals/rules/approval-rules.dto.ts) and ruleProblems().
const stepSchema = z
  .object({
    approverType: z.enum(APPROVER_TYPES),
    roleId: z.string(),
    userId: z.string(),
    positionKey: z.string(),
  })
  .superRefine((s, ctx) => {
    if (s.approverType === 'ROLE' && !s.roleId) ctx.addIssue({ code: 'custom', path: ['roleId'], message: 'Choose the role' });
    if (s.approverType === 'USER' && !s.userId) ctx.addIssue({ code: 'custom', path: ['userId'], message: 'Choose the person' });
    if (s.approverType === 'POSITION' && !s.positionKey) ctx.addIssue({ code: 'custom', path: ['positionKey'], message: 'Choose the position' });
  });

const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120, 'At most 120 characters'),
    subject: z.enum(RULE_SUBJECTS),
    requestTypeId: z.string(),
    categoryId: z.string(),
    departmentId: z.string(),
    minAmount: z
      .string()
      .trim()
      .refine((v) => v === '' || MONEY.test(v), 'Digits with up to two decimals'),
    maxAmount: z
      .string()
      .trim()
      .refine((v) => v === '' || MONEY.test(v), 'Digits with up to two decimals'),
    priority: z.coerce.number({ message: 'Enter a number' }).int('Use a whole number').min(0, 'At least 0').max(1000, 'At most 1,000'),
    isAdditive: z.boolean(),
    active: z.boolean(),
    steps: z.array(stepSchema).min(1, 'Add at least one step').max(8, 'At most 8 steps'),
    reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(1000, 'At most 1,000 characters'),
  })
  .superRefine((v, ctx) => {
    if (v.minAmount && v.maxAmount && MONEY.test(v.minAmount) && MONEY.test(v.maxAmount) && cents(v.minAmount) >= cents(v.maxAmount)) {
      ctx.addIssue({ code: 'custom', path: ['maxAmount'], message: 'Must be above the lower amount' });
    }
  });
type Values = z.output<typeof schema>;

const nz = (v: string) => (v.trim() === '' ? null : v.trim());

function toBody(v: Values): RuleBody {
  return {
    name: v.name,
    subject: v.subject,
    requestTypeId: v.subject === 'REQUEST' ? nz(v.requestTypeId) : null,
    categoryId: nz(v.categoryId),
    departmentId: nz(v.departmentId),
    minAmount: nz(v.minAmount),
    maxAmount: nz(v.maxAmount),
    isAdditive: v.isAdditive,
    priority: v.priority,
    active: v.active,
    steps: v.steps.map((s, i) => ({
      stepOrder: i + 1,
      approverType: s.approverType,
      ...(s.approverType === 'ROLE' ? { roleId: s.roleId } : {}),
      ...(s.approverType === 'USER' ? { userId: s.userId } : {}),
      ...(s.approverType === 'POSITION' ? { positionKey: s.positionKey as (typeof POSITION_KEYS)[number] } : {}),
    })),
    reason: v.reason,
  };
}

function StepsEditor({ userNames }: { userNames: Record<string, string> }) {
  const { control } = useFormContext<Values>();
  const { fields, append, remove, move } = useFieldArray({ control, name: 'steps' });
  const steps = useWatch({ control, name: 'steps' });
  const lookups = useRuleLookups();
  const { formState } = useFormContext<Values>();
  const rootErr =
    (formState.errors.steps as { message?: string; root?: { message?: string } } | undefined)?.message ?? (formState.errors.steps as { root?: { message?: string } } | undefined)?.root?.message;
  return (
    <fieldset className="flex flex-col gap-2" data-testid="steps-editor">
      <legend className="mb-1 text-[13px] font-medium">Approval steps, in order</legend>
      {fields.map((f, i) => {
        const type = steps?.[i]?.approverType;
        return (
          <div key={f.id} className="flex flex-col gap-2 rounded-card border border-border p-3" data-testid={`step-${i + 1}`}>
            <div className="flex items-center gap-2">
              <Badge>Step {i + 1}</Badge>
              <span className="flex-1" />
              <IconButton label={`Move step ${i + 1} up`} size="sm" disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUp className="size-4" aria-hidden />
              </IconButton>
              <IconButton label={`Move step ${i + 1} down`} size="sm" disabled={i === fields.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDown className="size-4" aria-hidden />
              </IconButton>
              <IconButton label={`Remove step ${i + 1}`} size="sm" disabled={fields.length === 1} onClick={() => remove(i)}>
                <Trash2 className="size-4" aria-hidden />
              </IconButton>
            </div>
            <SelectField<Values> name={`steps.${i}.approverType`} label="Who approves" options={APPROVER_TYPES.map((t) => ({ value: t, label: APPROVER_TYPE_LABEL[t] }))} />
            {type === 'ROLE' && (
              <SelectField<Values>
                name={`steps.${i}.roleId`}
                label="Role"
                required
                placeholder="Choose a role"
                options={lookups.roles}
                hint="The first active holder decides; any other holder may too."
              />
            )}
            {type === 'USER' && (
              <UserField<Values>
                name={`steps.${i}.userId`}
                label="Person"
                required
                selected={steps?.[i]?.userId && userNames[steps[i].userId] ? { value: steps[i].userId, label: userNames[steps[i].userId] } : undefined}
              />
            )}
            {type === 'POSITION' && (
              <SelectField<Values>
                name={`steps.${i}.positionKey`}
                label="Position"
                required
                placeholder="Choose a position"
                options={POSITION_KEYS.map((k) => ({ value: k, label: POSITION_LABEL[k] }))}
                hint="Resolved from the approver positions under Limits and approvers."
              />
            )}
            {type === 'LINE_MANAGER' && <p className="text-xs text-fg-muted">The requester&apos;s line manager. Skipped when that is the requester.</p>}
            {type === 'DEPT_HEAD' && <p className="text-xs text-fg-muted">The head of the department of the request.</p>}
          </div>
        );
      })}
      {rootErr && (
        <p role="alert" className="text-xs text-danger-fg">
          {rootErr}
        </p>
      )}
      <div>
        <Button
          size="sm"
          leftIcon={<Plus className="size-4" aria-hidden />}
          disabled={fields.length >= 8}
          onClick={() => append({ approverType: 'LINE_MANAGER', roleId: '', userId: '', positionKey: '' })}
        >
          Add step
        </Button>
      </div>
    </fieldset>
  );
}

function ConditionFields() {
  const { control } = useFormContext<Values>();
  const subject = useWatch({ control, name: 'subject' });
  const lookups = useRuleLookups();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {subject === 'REQUEST' && <OptionalSelectField<Values> name="requestTypeId" label="Request type" options={lookups.types} />}
      <OptionalSelectField<Values> name="categoryId" label="Category" options={lookups.categories} hint="Includes its sub-categories." />
      <OptionalSelectField<Values> name="departmentId" label="Department" options={lookups.departments} />
      <TextField<Values> name="minAmount" label="Amount from (PKR)" inputMode="decimal" hint="Included. Empty: no lower limit." />
      <TextField<Values> name="maxAmount" label="Amount to (PKR)" inputMode="decimal" hint="Not included. Empty: no upper limit." />
    </div>
  );
}

/**
 * Create or edit one approval rule (SCR-66). Saving proposes a two-person change: the rule is written when a second
 * administrator confirms it on Admin changes (FR-AUD-026). Requests already submitted keep their saved chain.
 */
export function RuleDrawer({ editing, onClose }: { editing: ApprovalRule | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [done, setDone] = useState<{ pending: boolean } | null>(null);
  const userNames = Object.fromEntries((editing?.steps ?? []).filter((s) => s.userId).map((s) => [s.userId as string, s.label]));
  const form = useApiForm(schema, {
    defaultValues: {
      name: editing?.name ?? '',
      subject: (editing?.subject ?? 'REQUEST') as RuleSubject,
      requestTypeId: editing?.requestType?.id ?? '',
      categoryId: editing?.category?.id ?? '',
      departmentId: editing?.department?.id ?? '',
      minAmount: editing?.minAmount ? String(Number(editing.minAmount)) : '',
      maxAmount: editing?.maxAmount ? String(Number(editing.maxAmount)) : '',
      priority: editing?.priority ?? 100,
      isAdditive: editing?.isAdditive ?? false,
      active: editing?.active ?? true,
      steps: editing?.steps.length
        ? editing.steps.map((s) => ({ approverType: s.approverType, roleId: s.roleId ?? '', userId: s.userId ?? '', positionKey: s.positionKey ?? '' }))
        : [{ approverType: 'LINE_MANAGER' as const, roleId: '', userId: '', positionKey: '' }],
      reason: '',
    },
  });
  const subject = useWatch({ control: form.control, name: 'subject' });

  async function save(v: Values) {
    const body = toBody(v);
    const r = editing ? await approvalRulesApi.update(editing.id, body) : await approvalRulesApi.create(body);
    await qc.invalidateQueries({ queryKey: ['approval-rules'] });
    await qc.invalidateQueries({ queryKey: ['admin-changes'] });
    setDone({ pending: r.status === 'PENDING' });
    if (r.status === 'PENDING') notify.success('Sent for confirmation. A second administrator confirms it under Admin changes.');
    else notify.success('Rule saved');
  }

  const draft = () => {
    const v = form.getValues();
    const parsed = schema.safeParse({ ...v, reason: v.reason || 'simulation only' });
    if (!parsed.success) return null;
    const b = toBody(parsed.data);
    return {
      name: b.name,
      isAdditive: b.isAdditive,
      priority: b.priority,
      minAmount: b.minAmount,
      maxAmount: b.maxAmount,
      requestTypeId: b.requestTypeId,
      categoryId: b.categoryId,
      departmentId: b.departmentId,
      steps: b.steps,
    };
  };

  if (done) {
    return (
      <FormDrawer open onClose={onClose} title={editing ? 'Rule change sent' : 'Rule sent'} formId="rule-form" submitLabel="Close" dirty={false} className="w-[min(42rem,100vw)]!">
        <div className="flex flex-col gap-3 text-[13px]" data-testid="rule-sent">
          {done.pending ? (
            <>
              <p>The change is waiting for a second administrator. It is applied when they confirm it, within 48 hours. Until then the current rules stay in force.</p>
              <p>
                <Link href="/settings/admin-changes" className="text-accent hover:underline">
                  Open Admin changes
                </Link>
              </p>
            </>
          ) : (
            <p>The rule is saved. The two-person rule was skipped because there is no second administrator to confirm.</p>
          )}
          <div>
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      </FormDrawer>
    );
  }

  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit approval rule' : 'New approval rule'}
      description="Saving asks a second administrator to confirm. Requests already submitted keep their chain."
      formId="rule-form"
      submitLabel="Save for confirmation"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
      className="w-[min(42rem,100vw)]!"
    >
      <Form id="rule-form" form={form} guardUnsaved={false} className="flex flex-col gap-4" onSubmit={(v) => save(v as Values)}>
        <TextField<Values> name="name" label="Name" required maxLength={120} />
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <SelectField<Values> name="subject" label="Applies to" required options={RULE_SUBJECTS.map((s) => ({ value: s, label: sentenceCase(s) }))} />
          <TextField<Values> name="priority" label="Priority" type="number" inputMode="numeric" hint="Higher wins." />
        </div>
        <div className="flex flex-wrap gap-6">
          <CheckboxField<Values> name="isAdditive" label="Additive" hint="Adds its steps after the base rule instead of competing with it." />
          <CheckboxField<Values> name="active" label="Active" />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium">When it applies</legend>
          <ConditionFields />
        </fieldset>
        <StepsEditor userNames={userNames} />
        <TextareaField<Values> name="reason" label="Reason for the change" required rows={2} maxLength={1000} hint="Recorded with the change for the administrator who confirms it." />
        <details className="rounded-card border border-border p-3" data-testid="simulate-details">
          <summary className="cursor-pointer text-[13px] font-medium">Try this rule with a sample amount</summary>
          <div className="mt-3">
            <SimulatePanel
              key={subject}
              initial={{ subject, requestTypeId: form.getValues('requestTypeId'), categoryId: form.getValues('categoryId'), departmentId: form.getValues('departmentId') }}
              draft={draft}
              draftRuleId={editing?.id}
              lockSubject
            />
          </div>
        </details>
      </Form>
    </FormDrawer>
  );
}
