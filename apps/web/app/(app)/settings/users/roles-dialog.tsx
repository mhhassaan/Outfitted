'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Dialog, notify } from '@/components/ui';
import { rolesApi, usersApi, type UserRow } from '@/lib/api/admin';
import { errorMessage } from '@/lib/api/errors';

const ADMIN_ROLES = ['SYSTEM_ADMIN', 'SUPER_ADMIN'];
const REASON_MIN = 10;

/** Change the roles of one user (FR-AUTH-018, SCR-65). Adding or removing an administrator role waits for a second person (FR-AUTH-023). */
export function RolesDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: rolesApi.list, staleTime: 60_000 });
  const [chosen, setChosen] = useState<string[]>(user.roles.map((r) => r.id));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = (roles.data?.items ?? []).filter((r) => !r.archived || chosen.includes(r.id));
  const before = new Set(user.roles.map((r) => r.id));
  const adminTouched = list.some((r) => ADMIN_ROLES.includes(r.code) && before.has(r.id) !== chosen.includes(r.id));
  const unchanged = chosen.length === before.size && chosen.every((id) => before.has(id));
  const save = useMutation({
    mutationFn: () => usersApi.setRoles(user.id, { roleIds: chosen, reason: reason.trim() }),
    onSuccess: (r) => {
      notify.success(r.adminChanges?.length ? 'Sent for confirmation by a second administrator' : 'Roles saved');
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['admin-changes'] });
      onClose();
    },
    onError: (e) => {
      setError(errorMessage(e));
      notify.error(e);
    },
  });
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const short = reason.trim().length < REASON_MIN;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Roles of ${user.name}`}
      description="Tick the complete set of roles this person should have. Sessions pick up the change at the next refresh."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={unchanged || chosen.length === 0 || short} onClick={() => save.mutate()}>
            {adminTouched ? 'Send for confirmation' : 'Save roles'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px]">
        <fieldset className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          <legend className="sr-only">Roles</legend>
          {roles.isLoading && <p className="text-fg-muted">Loading roles…</p>}
          {list.map((r) => (
            <label key={r.id} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={chosen.includes(r.id)} onChange={() => toggle(r.id)} />
              <span>
                <span className="font-medium">{r.name}</span>
                {ADMIN_ROLES.includes(r.code) && <span className="ml-2 text-xs text-warning-fg">needs a second administrator</span>}
                {r.description && <span className="block text-xs text-fg-muted">{r.description}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        {adminTouched && (
          <p role="status" className="rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-warning-fg">
            Adding or removing an administrator role is a two-person change. It takes effect when another administrator confirms it under{' '}
            <Link className="underline" href="/settings/admin-changes">
              Admin role changes
            </Link>
            .
          </p>
        )}
        <label className="flex flex-col gap-1">
          <span className="font-medium">Reason</span>
          <textarea
            className="min-h-16 rounded-control border border-border bg-surface px-2 py-1.5"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby="roles-reason-help"
          />
          <span id="roles-reason-help" className="text-xs text-fg-subtle">
            At least {REASON_MIN} characters. It is saved in the audit log.
          </span>
        </label>
        {error && (
          <p role="alert" className="rounded-control bg-danger-bg p-2 text-danger-fg">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
