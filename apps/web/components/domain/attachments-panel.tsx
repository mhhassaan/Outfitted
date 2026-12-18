'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Image as ImageIcon, Paperclip, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Card, CardBody, CardHeader, CardTitle, DateText, EmptyState, ErrorState, IconButton, ReasonDialog, Select, Skeleton, notify } from '@/components/ui';
import { ATTACHMENT_KINDS, attachmentsApi, type Attachment, type AttachmentKind } from '@/lib/api/master';
import { formatBytes, saveBlob } from '@/lib/save-blob';
import { sentenceCase } from '@/lib/utils';

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

/**
 * Documents attached to one record (FR-MDS-018): list, upload (PDF, PNG, JPEG or WEBP, 10 MB, 20 per record), download, remove with a reason.
 * `ownerType` is one of the API registry values (VENDOR, ASSET, TICKET…). INVOICE and QUOTE files are listed by the API only to cost readers.
 */
export function AttachmentsPanel({
  ownerType,
  ownerId,
  kinds = ATTACHMENT_KINDS,
  defaultKind = 'OTHER',
  canUpload = true,
  canRemove = canUpload,
  title = 'Documents',
  maxPerOwner = 20,
}: {
  ownerType: string;
  ownerId: string;
  kinds?: readonly AttachmentKind[];
  defaultKind?: AttachmentKind;
  canUpload?: boolean;
  canRemove?: boolean;
  title?: string;
  maxPerOwner?: number;
}) {
  const qc = useQueryClient();
  const key = ['attachments', ownerType, ownerId];
  const q = useQuery({ queryKey: key, queryFn: () => attachmentsApi.list(ownerType, ownerId) });
  const [kind, setKind] = useState<AttachmentKind>(defaultKind);
  const [problem, setProblem] = useState<string | null>(null);
  const [remove, setRemove] = useState<Attachment | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (file: File) => attachmentsApi.upload(ownerType, ownerId, file, kind),
    onSuccess: (a) => {
      notify.success(`${a.name} uploaded`);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => notify.error(e),
  });
  const del = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => attachmentsApi.remove(id, reason),
    onSuccess: () => {
      notify.success('Document removed');
      setRemove(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => notify.error(e),
  });

  const items = q.data ?? [];
  const full = items.length >= maxPerOwner;

  const pick = (files: FileList | null) => {
    setProblem(null);
    const f = files?.[0];
    if (!f) return;
    if (!TYPES.includes(f.type)) return setProblem('Choose a PDF, PNG, JPEG or WEBP file.');
    if (f.size > MAX_BYTES) return setProblem(`${f.name} is ${formatBytes(f.size)}. The limit is 10 MB.`);
    if (f.size === 0) return setProblem('That file is empty.');
    upload.mutate(f);
    if (input.current) input.current.value = '';
  };

  const open = async (a: Attachment) => {
    try {
      saveBlob(await attachmentsApi.download(a.id), a.name);
    } catch (e) {
      notify.error(e, 'Download failed');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Paperclip className="size-4 text-fg-subtle" aria-hidden />
          {title}
          {q.data && (
            <span className="tnum text-xs font-normal text-fg-subtle">
              {items.length} of {maxPerOwner}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        {canUpload && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!full) setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!full) pick(e.dataTransfer.files);
            }}
            className={`flex flex-wrap items-end gap-2 rounded-control border border-dashed p-3 transition-colors duration-150 ${drag ? 'border-accent bg-accent-soft' : 'border-border-strong'}`}
          >
            <div className="w-40">
              <span className="mb-1 block text-xs font-medium text-fg-muted">Document type</span>
              <Select aria-label="Document type" value={kind} onValueChange={(v) => setKind((v as AttachmentKind) ?? defaultKind)} options={kinds.map((k) => ({ value: k, label: sentenceCase(k) }))} />
            </div>
            <input ref={input} type="file" hidden accept={TYPES.join(',')} onChange={(e) => pick(e.target.files)} aria-label="Choose a file to upload" data-testid="attachment-input" />
            <Button onClick={() => input.current?.click()} loading={upload.isPending} disabled={full} leftIcon={<Upload className="size-3.5" aria-hidden />}>
              Upload file
            </Button>
            <p className="text-xs text-fg-subtle">{full ? `This record holds the most files allowed (${maxPerOwner}).` : 'PDF, PNG, JPEG or WEBP, up to 10 MB. You can also drop a file here.'}</p>
          </div>
        )}
        {problem && (
          <p role="alert" className="text-[13px] text-danger-fg">
            {problem}
          </p>
        )}
        {q.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load the documents" />
        ) : items.length === 0 ? (
          <EmptyState title="No documents yet" description={canUpload ? 'Upload a certificate, contract or proof.' : undefined} icon={<FileText aria-hidden />} />
        ) : (
          <ul className="divide-y divide-border rounded-control border border-border">
            {items.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                {a.contentType.startsWith('image/') ? <ImageIcon className="size-4 shrink-0 text-fg-subtle" aria-hidden /> : <FileText className="size-4 shrink-0 text-fg-subtle" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium" title={a.name}>
                    {a.name}
                  </p>
                  <p className="text-xs text-fg-subtle">
                    {sentenceCase(a.kind)} · <span className="tnum">{formatBytes(a.size)}</span> · <DateText value={a.createdAt} />
                  </p>
                </div>
                <IconButton label={`Download ${a.name}`} size="sm" onClick={() => void open(a)}>
                  <Download className="size-4" aria-hidden />
                </IconButton>
                {canRemove && (
                  <IconButton label={`Remove ${a.name}`} size="sm" onClick={() => setRemove(a)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ReasonDialog
        open={!!remove}
        onOpenChange={(o) => !o && setRemove(null)}
        title={remove ? `Remove ${remove.name}?` : 'Remove document?'}
        description="The file is retired and no longer downloadable. The audit record stays."
        confirmLabel="Remove document"
        loading={del.isPending}
        onConfirm={(reason) => {
          if (remove) del.mutate({ id: remove.id, reason });
        }}
      />
    </Card>
  );
}
