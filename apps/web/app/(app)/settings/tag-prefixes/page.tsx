'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Form, TextField } from '@/components/forms/form';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, IconButton, PageHeader, Skeleton } from '@/components/ui';
import { categoriesApi, type Category } from '@/lib/api/master';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { ViewOnlyBanner } from '../_components/kit';

const schema = z.object({
  tagPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/, 'Use 2 to 6 letters or digits'),
});
const TAG_ROOT = 'OFT';
const preview = (prefix: string, next: string) => `${TAG_ROOT}-${prefix}-${next.padStart(5, '0')}`;

function PrefixDialog({ category, onClose }: { category: Category; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useApiForm(schema, { defaultValues: { tagPrefix: category.tagPrefix ?? '' } });
  const value = form.watch('tagPrefix');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Tag prefix for ${category.name}`} description="New tags use the new prefix. Tags already printed keep the old one.">
      <Form
        form={form}
        guardUnsaved={false}
        successMessage="Tag prefix saved"
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          await categoriesApi.update(category.id, { tagPrefix: v.tagPrefix.toUpperCase() });
          await qc.invalidateQueries({ queryKey: ['categories'] });
          await qc.invalidateQueries({ queryKey: ['tag-sequences'] });
          onClose();
        }}
      >
        <TextField name="tagPrefix" label="Prefix" required maxLength={6} hint="2 to 6 letters or digits, unique among active categories." />
        <p className="text-[13px] text-fg-muted">
          Preview: <span className="font-mono">{preview(/^[A-Za-z0-9]{2,6}$/.test(value) ? value.toUpperCase() : 'XXX', '1')}</span>
        </p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export default function TagPrefixesPage() {
  const manage = useCan('settings.manage');
  const cats = useQuery({ queryKey: ['categories', 'all-assets'], queryFn: () => categoriesApi.all() });
  const seqs = useQuery({ queryKey: ['tag-sequences'], queryFn: categoriesApi.tagSequences });
  const [editing, setEditing] = useState<Category | null>(null);
  const rows = useMemo(() => {
    const next = new Map((seqs.data ?? []).map((s) => [s.prefix, s.nextValue]));
    return (cats.data?.items ?? [])
      .filter((c) => c.kind === 'ASSET')
      .map((c) => ({ c, next: c.tagPrefix ? (next.get(c.tagPrefix) ?? '1') : null }))
      .sort((a, b) => (a.c.tagPrefix ?? '~').localeCompare(b.c.tagPrefix ?? '~'));
  }, [cats.data, seqs.data]);
  const error = cats.error ?? seqs.error;
  return (
    <>
      <PageHeader title="Tag prefixes" description="Every asset tag is OFT, the category prefix and a five digit number. The next number is read-only: it only moves when a tag is issued." />
      <ViewOnlyBanner manage="settings.manage" />
      <Card>
        {error ? (
          <ErrorState
            error={error}
            onRetry={() => {
              void cats.refetch();
              void seqs.refetch();
            }}
          />
        ) : cats.isLoading || seqs.isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No asset categories yet" description="Add an asset category to give it a tag prefix." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <caption className="sr-only">Tag prefix per asset category</caption>
              <thead className="border-b border-border bg-surface-2 text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Prefix
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Next number
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Next tag
                  </th>
                  {manage && (
                    <th scope="col" className="w-12 px-2 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ c, next }) => (
                  <tr key={c.id}>
                    <td className="max-w-64 truncate px-4 py-2 font-medium" title={c.name}>
                      {c.name}
                    </td>
                    <td className="px-4 py-2">{c.tagPrefix ? <span className="font-mono text-xs">{c.tagPrefix}</span> : <Badge tone="warning">No prefix</Badge>}</td>
                    <td className="tnum px-4 py-2 text-right">{next ?? '—'}</td>
                    <td className="px-4 py-2">{c.tagPrefix && next ? <span className="font-mono text-xs">{preview(c.tagPrefix, next)}</span> : <span className="text-fg-subtle">—</span>}</td>
                    {manage && (
                      <td className="px-2 py-1">
                        <IconButton label={`Change the prefix of ${c.name}`} size="sm" onClick={() => setEditing(c)}>
                          <Pencil className="size-4" aria-hidden />
                        </IconButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <PrefixDialog key={editing.id} category={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
