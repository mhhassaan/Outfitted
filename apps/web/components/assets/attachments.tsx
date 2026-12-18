'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Trash2, Upload, Download as DownloadIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, EmptyState, ErrorState, IconButton, ReasonDialog, Select, Skeleton, notify } from '@/components/ui';
import { api, download } from '@/lib/api/client';
import { lookupsApi, saveBlob, type Attachment } from '@/lib/api/assets';
import { DateText } from '@/components/ui';
import { sentenceCase } from '@/lib/utils';

const KINDS = ['INVOICE', 'QUOTE', 'CERTIFICATE', 'CONTRACT', 'PHOTO', 'PROOF', 'OTHER'];
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Files of one asset (SCR-16f): upload (assets.update), download, remove with a reason. INVOICE and QUOTE files are listed
 * by the API only to cost readers, so a missing file for others is expected. Minimal on purpose: the shared panel replaces it.
 */
export function AssetAttachments({ assetId, canWrite }: { assetId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const key = ['assets', 'attachments', assetId];
  const list = useQuery({ queryKey: key, queryFn: () => lookupsApi.attachments(assetId) });
  const rows: Attachment[] = Array.isArray(list.data) ? list.data : (list.data?.items ?? []);
  const [kind, setKind] = useState('OTHER');
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('ownerType', 'ASSET');
      fd.append('ownerId', assetId);
      fd.append('kind', kind);
      return api.post<Attachment>('/attachments', fd);
    },
    onSuccess: () => {
      notify.success('File uploaded');
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => notify.error(e, 'Upload failed'),
  });
  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.delete(`/attachments/${id}`, { body: { reason } }),
    onSuccess: () => {
      notify.success('File removed');
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => notify.error(e, 'Could not remove the file'),
  });

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) return void notify.error(new Error('That file is larger than 10 MB.'));
    upload.mutate(file);
    if (input.current) input.current.value = '';
  };

  return (
    <div className="flex flex-col gap-3">
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-40">
            <label className="mb-1 block text-xs text-fg-muted" htmlFor="att-kind">
              Type
            </label>
            <Select id="att-kind" value={kind} onValueChange={(v) => setKind(v ?? 'OTHER')} options={KINDS.map((k) => ({ value: k, label: sentenceCase(k) }))} />
          </div>
          <input ref={input} type="file" accept={ACCEPT} className="sr-only" id="att-file" onChange={(e) => pick(e.target.files?.[0])} />
          <Button leftIcon={<Upload className="size-3.5" aria-hidden />} loading={upload.isPending} onClick={() => input.current?.click()}>
            Upload file
          </Button>
          <p className="text-xs text-fg-subtle">PDF, PNG, JPEG or WEBP, up to 10 MB.</p>
        </div>
      )}
      {list.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No files yet" description={canWrite ? 'Upload an invoice, a warranty card or a photo.' : 'Nothing is attached to this asset.'} icon={<FileText aria-hidden />} />
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border">
          {rows.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <FileText className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.name}</p>
                <p className="text-xs text-fg-muted tnum">
                  {sentenceCase(a.kind)} · {size(a.size)} · <DateText value={a.createdAt} />
                </p>
              </div>
              <IconButton
                label={`Download ${a.name}`}
                onClick={() =>
                  void download(`/attachments/${a.id}/download`).then(
                    (b) => saveBlob(b, a.name),
                    (e) => notify.error(e, 'Download failed'),
                  )
                }
              >
                <DownloadIcon className="size-4" aria-hidden />
              </IconButton>
              {canWrite && (
                <IconButton label={`Remove ${a.name}`} variant="danger-ghost" onClick={() => setRemoving(a)}>
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? 'file'}?`}
        description="The file is retired and the removal stays in the audit log."
        confirmLabel="Remove file"
        loading={remove.isPending}
        onConfirm={(reason) => void (removing && remove.mutate({ id: removing.id, reason }))}
      />
    </div>
  );
}
