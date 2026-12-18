'use client';

import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Button, ConfirmDialog, Drawer, ReasonDialog, Select, notify } from '@/components/ui';
import { errorMessage } from '@/lib/api/errors';
import { api } from '@/lib/api/client';
import { categoriesApi, type CategoryNode } from '@/lib/api/master';
import type { Page } from '@/lib/api/types';
import type { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';

/** SRS 5.1.3: with the read code but without the manage code a settings screen is read-only and says so. */
export function ViewOnlyBanner({ manage }: { manage: string | string[] }) {
  const ok = useCan(manage);
  if (ok) return null;
  return (
    <p role="status" className="mb-4 flex items-center gap-2 rounded-control border border-info-border bg-info-bg px-3 py-2 text-[13px] text-info-fg">
      <Eye className="size-4 shrink-0" aria-hidden />
      View only. You can see this page but not change it.
    </p>
  );
}

/** Drawer with a form: Cancel and a submit button wired to the form by id. Closing a dirty form asks first (UI-018). */
export function FormDrawer({
  open,
  onClose,
  title,
  description,
  formId,
  submitLabel = 'Save',
  submitting,
  dirty,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  formId: string;
  submitLabel?: string;
  submitting?: boolean;
  dirty?: boolean;
  /** Overrides the drawer width, for example `w-[min(42rem,100vw)]`. */
  className?: string;
  children: ReactNode;
}) {
  const [ask, setAsk] = useState(false);
  const tryClose = () => (dirty ? setAsk(true) : onClose());
  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(o) => !o && tryClose()}
        title={title}
        description={description}
        className={className}
        footer={
          <>
            <Button onClick={tryClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" form={formId} variant="primary" loading={submitting}>
              {submitLabel}
            </Button>
          </>
        }
      >
        <div className="p-4">{children}</div>
      </Drawer>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title="Discard unsaved changes?"
        description="You have changes that are not saved. If you close now they will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          setAsk(false);
          onClose();
        }}
      />
    </>
  );
}

/** Archive with a reason (at least 10 characters) and restore, shared by the settings lists. */
export function useArchiveFlow<T extends { id: string }>({
  noun,
  nameOf,
  archive,
  restore,
  invalidate,
  description,
}: {
  noun: string;
  nameOf: (row: T) => string;
  archive: (id: string, reason: string) => Promise<unknown>;
  restore?: (id: string) => Promise<unknown>;
  invalidate: QueryKey;
  description?: (row: T) => ReactNode;
}) {
  const qc = useQueryClient();
  const [target, setTarget] = useState<T | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: invalidate });
  const arch = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => archive(id, reason),
    onSuccess: () => {
      notify.success(`${noun} archived`);
      setTarget(null);
      done();
    },
    onError: (e) => {
      // 409 IN_USE says what blocks it; keep the dialog open with the reason text.
      setBlocked(errorMessage(e));
      notify.error(e);
    },
  });
  const rest = useMutation({
    mutationFn: (id: string) => (restore ? restore(id) : Promise.resolve()),
    onSuccess: () => {
      notify.success(`${noun} restored`);
      done();
    },
    onError: (e) => notify.error(e),
  });
  const dialog = (
    <ReasonDialog
      open={!!target}
      onOpenChange={(o) => {
        if (!o) {
          setTarget(null);
          setBlocked(null);
        }
      }}
      title={target ? `Archive ${nameOf(target)}?` : `Archive ${noun}?`}
      description={
        <>
          {target && description ? description(target) : `Archived ${noun}s are hidden from forms. Records that already refer to it keep the reference.`}
          {blocked && (
            <span role="alert" className="mt-2 block rounded-control bg-danger-bg p-2 text-danger-fg">
              {blocked}
            </span>
          )}
        </>
      }
      confirmLabel={`Archive ${noun}`}
      loading={arch.isPending}
      onConfirm={async (reason) => {
        if (target) await arch.mutateAsync({ id: target.id, reason }).catch(() => undefined);
      }}
    />
  );
  return {
    ask: (row: T) => {
      setBlocked(null);
      setTarget(row);
    },
    restore: (row: T) => rest.mutate(row.id),
    dialog,
  };
}

/** Active / Archived / All, bound to `?filter[archived]`. */
export function ArchivedFilter({ list }: { list: ReturnType<typeof useListParams> }) {
  const v = list.params.filters.archived?.[0] ?? 'false';
  return (
    <Select
      aria-label="Show"
      className="w-32"
      value={v}
      onValueChange={(n) => list.setFilter('archived', n && n !== 'false' ? n : null)}
      options={[
        { value: 'false', label: 'Active' },
        { value: 'true', label: 'Archived' },
        { value: 'all', label: 'All' },
      ]}
    />
  );
}

export function nullIfEmpty(v: string | undefined | null): string | null {
  const t = (v ?? '').trim();
  return t === '' ? null : t;
}

/** Active categories as indented options (parents first). Shared by the settings screens that pick a category. */
export function useCategoryOptions(kinds?: string[]) {
  const q = useQuery({ queryKey: ['categories', 'tree', 'false'], queryFn: () => categoriesApi.tree('false'), staleTime: 60_000 });
  const options = useMemo(() => {
    const out: { value: string; label: string; kind: string }[] = [];
    const walk = (nodes: CategoryNode[], depth: number) => {
      for (const n of nodes) {
        if (!kinds || kinds.includes(n.kind)) out.push({ value: n.id, label: `${'— '.repeat(depth)}${n.name}`, kind: n.kind });
        walk(n.children, depth + 1);
      }
    };
    walk(q.data ?? [], 0);
    return out;
  }, [q.data, kinds]);
  return { options, query: q };
}

/** Async vendor picker data: first matches for the typed text, plus the currently selected one. */
export function useVendorOptions() {
  const [text, setText] = useState('');
  const q = useQuery({
    queryKey: ['vendors', 'search', text],
    queryFn: () => api.get<Page<{ id: string; name: string }>>('/vendors', { q: text, pageSize: 20 }),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  return { options: (q.data?.items ?? []).map((v) => ({ value: v.id, label: v.name })), onSearch: setText, loading: q.isFetching };
}
