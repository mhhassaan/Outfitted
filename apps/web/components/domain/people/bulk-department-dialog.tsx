'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Select, Textarea } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ApiError } from '@/lib/api/errors';
import { employeesApi, type Employee } from '@/lib/api/people';
import { plural, cn } from '@/lib/utils';
import { useDepartments } from './shared';

interface Failure {
  userId: string;
  message: string;
}

/** SCR-105: move up to 200 people to another department. All or nothing: a refusal lists every person who blocked it. */
export function BulkDepartmentDialog({ open, onOpenChange, people, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; people: Employee[]; onDone: () => void }) {
  const depts = useDepartments();
  const qc = useQueryClient();
  const [dept, setDept] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [failures, setFailures] = useState<Failure[] | null>(null);
  const [done, setDone] = useState<{ changed: number; to: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDept(null);
      setReason('');
      setFailures(null);
      setDone(null);
    }
  }, [open]);

  const m = useMutation({
    mutationFn: () => employeesApi.bulkDepartment({ userIds: people.map((p) => p.id), departmentId: dept as string, reason: reason.trim() }),
    onSuccess: (r) => {
      setDone({ changed: r.changed, to: depts.options.find((o) => o.value === dept)?.label ?? '' });
      void qc.invalidateQueries({ queryKey: ['employees'] });
      notify.success(`${plural(r.changed, 'person', 'people')} moved`);
    },
    onError: (e) => {
      const raw = e instanceof ApiError ? e.details.failures : undefined;
      if (Array.isArray(raw)) setFailures(raw as Failure[]);
      else notify.error(e);
    },
  });

  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const tooMany = people.length > 200;
  const short = reason.trim().length < 10;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o && done) onDone();
      }}
      title="Change department"
      description={done ? undefined : `${plural(people.length, 'person', 'people')} selected. Everyone moves, or nobody does.`}
      className="max-w-lg"
      footer={
        done ? (
          <Button
            variant="primary"
            onClick={() => {
              onOpenChange(false);
              onDone();
            }}
          >
            Close
          </Button>
        ) : (
          <>
            <Button onClick={() => onOpenChange(false)} disabled={m.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={m.isPending} disabled={!dept || short || tooMany} onClick={() => m.mutate()}>
              Move {plural(people.length, 'person', 'people')}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div role="status" className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-[13px] text-success-fg">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {plural(done.changed, 'person', 'people')} moved to <strong>{done.to}</strong>. One audit row was written for each person, with your reason.
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {tooMany && <p className="text-[13px] text-danger-fg">You can change at most 200 people at once. Select fewer rows.</p>}
          <Field label="New department" required>
            {({ id, describedBy }) => (
              <Select id={id} aria-describedby={describedBy} value={dept} onValueChange={setDept} options={depts.options} placeholder={depts.isPending ? 'Loading…' : 'Choose a department'} />
            )}
          </Field>
          <Field label="Reason" required hint="At least 10 characters. It is saved on the audit row of every person.">
            {({ id, describedBy }) => (
              <>
                <Textarea id={id} aria-describedby={describedBy} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                <p className="-mt-1 text-right text-xs text-fg-subtle tnum" aria-live="polite">
                  <span className={cn(short ? 'text-warning-fg' : 'text-success-fg')}>{reason.trim().length}</span> / 10 minimum
                </p>
              </>
            )}
          </Field>
          <details className="text-[13px]">
            <summary className="cursor-pointer text-fg-muted">Who moves ({people.length})</summary>
            <ul className="mt-1 max-h-32 overflow-y-auto pl-4">
              {people.map((p) => (
                <li key={p.id} className="list-disc">
                  {p.name} <span className="text-fg-subtle">{p.department?.name ?? 'No department'}</span>
                </li>
              ))}
            </ul>
          </details>
          {failures && (
            <div role="alert" className="rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="size-4" aria-hidden />
                Nothing was changed. Fix these and try again.
              </p>
              <ul className="mt-1.5 list-disc pl-5">
                {failures.map((f) => (
                  <li key={f.userId}>
                    <strong>{name(f.userId)}</strong>: {f.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
