'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLookup, userOption } from '@/components/assets/pickers';
import { Badge, Button, Combobox, Field, Input, Select, notify, type ComboboxOption } from '@/components/ui';
import { approvalRulesApi, APPROVER_TYPE_LABEL, RULE_SUBJECTS, type RuleSubject, type SimulateBody, type Simulation } from '@/lib/api/approval-rules';
import { lookupsApi } from '@/lib/api/assets';
import { sentenceCase } from '@/lib/utils';
import { ANY, useRuleLookups } from './rule-lookups';

export interface SimulateFacts {
  subject: RuleSubject;
  requestTypeId: string;
  categoryId: string;
  departmentId: string;
}

/**
 * "Who would approve this?" (SCR-66): runs the real chain planner on a sample amount and shows the matched rules and the
 * resolved approvers. With `draft` it tries an unsaved rule next to the live ones (or in place of `draftRuleId`).
 */
export function SimulatePanel({ initial, draft, draftRuleId, lockSubject }: { initial: SimulateFacts; draft?: () => SimulateBody['draft'] | null; draftRuleId?: string; lockSubject?: boolean }) {
  const lookups = useRuleLookups();
  const users = useLookup('sim-users', lookupsApi.users, userOption);
  const [facts, setFacts] = useState(initial);
  const [amount, setAmount] = useState('250000');
  const [requester, setRequester] = useState<ComboboxOption | null>(null);
  const [result, setResult] = useState<Simulation | null>(null);

  const run = useMutation({
    mutationFn: () => {
      const d = draft?.() ?? undefined;
      return approvalRulesApi.simulate({
        subject: facts.subject,
        amount: amount.trim(),
        ...(facts.requestTypeId && facts.subject === 'REQUEST' ? { requestTypeId: facts.requestTypeId } : {}),
        ...(facts.categoryId ? { categoryId: facts.categoryId } : {}),
        ...(facts.departmentId ? { departmentId: facts.departmentId } : {}),
        ...(requester ? { requesterId: requester.value } : {}),
        ...(d ? { draft: d, ...(draftRuleId ? { draftRuleId } : {}) } : {}),
      });
    },
    onSuccess: setResult,
    onError: (e) => notify.error(e),
  });
  const amountOk = /^\d{1,12}(\.\d{1,2})?$/.test(amount.trim());

  return (
    <div className="flex flex-col gap-3" data-testid="simulate-panel">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Subject">
          {(ids) => (
            <Select
              id={ids.id}
              disabled={lockSubject}
              value={facts.subject}
              onValueChange={(v) => setFacts({ ...facts, subject: (v as RuleSubject) ?? 'REQUEST' })}
              options={RULE_SUBJECTS.map((s) => ({ value: s, label: sentenceCase(s) }))}
            />
          )}
        </Field>
        <Field label="Sample amount (PKR)" error={amount && !amountOk ? 'Use digits with up to two decimals' : undefined}>
          {(ids) => <Input id={ids.id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={ids.invalid || undefined} aria-describedby={ids.describedBy} />}
        </Field>
        <Field label="Category">
          {(ids) => (
            <Select
              id={ids.id}
              value={facts.categoryId || ANY}
              onValueChange={(v) => setFacts({ ...facts, categoryId: !v || v === ANY ? '' : v })}
              options={[{ value: ANY, label: 'Any' }, ...lookups.categories]}
            />
          )}
        </Field>
        <Field label="Department">
          {(ids) => (
            <Select
              id={ids.id}
              value={facts.departmentId || ANY}
              onValueChange={(v) => setFacts({ ...facts, departmentId: !v || v === ANY ? '' : v })}
              options={[{ value: ANY, label: "The requester's own" }, ...lookups.departments]}
            />
          )}
        </Field>
        {facts.subject === 'REQUEST' && (
          <Field label="Request type">
            {(ids) => (
              <Select
                id={ids.id}
                value={facts.requestTypeId || ANY}
                onValueChange={(v) => setFacts({ ...facts, requestTypeId: !v || v === ANY ? '' : v })}
                options={[{ value: ANY, label: 'Any' }, ...lookups.types]}
              />
            )}
          </Field>
        )}
        <Field label="Requester" hint="Whose line manager and department apply. Default: you.">
          {(ids) => <Combobox id={ids.id} value={requester} onValueChange={setRequester} {...users} placeholder="Search by name or code" />}
        </Field>
      </div>
      <div>
        <Button variant="primary" onClick={() => run.mutate()} loading={run.isPending} disabled={!amountOk}>
          Simulate
        </Button>
      </div>
      {result && (
        <div className="flex flex-col gap-3 rounded-card border border-border p-3 text-[13px]" aria-live="polite" data-testid="simulate-result">
          {result.error ? (
            <p role="alert" className="text-danger-fg">
              {result.error.message}
            </p>
          ) : null}
          <div>
            <p className="mb-1 text-xs font-medium text-fg-muted">Rules that match PKR {result.amount}</p>
            {result.matchedRules.length === 0 ? (
              <p className="text-fg-muted">No rule matches. The fallback approver would decide.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {result.matchedRules.map((m) => (
                  <li key={`${m.id ?? 'draft'}-${m.name}`}>
                    <Badge tone={m.draft ? 'info' : m.base ? 'success' : 'neutral'}>
                      {m.name}
                      {m.base ? ' (base)' : m.additive ? ' (adds steps)' : ''}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {result.steps.length > 0 && (
            <ol className="flex flex-col gap-1" aria-label="Resolved chain">
              {result.steps.map((s) => (
                <li key={s.stepOrder} className="flex flex-wrap items-baseline gap-2">
                  <span className="tnum w-5 text-fg-muted">{s.stepOrder}.</span>
                  <span className="font-medium">{s.approver?.name ?? 'Nobody'}</span>
                  <span className="text-xs text-fg-muted">{APPROVER_TYPE_LABEL[s.approverType] ?? s.approverType}</span>
                  {s.anyOf.length > 1 && (
                    <span className="text-xs text-fg-muted">
                      or{' '}
                      {s.anyOf
                        .slice(1, 4)
                        .map((a) => a.name)
                        .join(', ')}
                      {s.anyOf.length > 4 ? ' and others' : ''}
                    </span>
                  )}
                  {s.status === 'SKIPPED' && <Badge tone="warning">Skipped: {sentenceCase(s.skipReason ?? 'not needed')}</Badge>}
                  {s.fallback && <Badge tone="warning">Fallback approver</Badge>}
                  {s.ruleName && <span className="text-xs text-fg-subtle">from {s.ruleName}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
