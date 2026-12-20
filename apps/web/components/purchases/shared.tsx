'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, Upload } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';
import { Pair } from '@/components/domain/people/shared';
import { Button, Card, CardBody, Field, Input, Money } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { attachmentsApi, type Attachment } from '@/lib/api/master';
import { PURCHASE_PATHS, type Totals as Amounts } from '@/lib/api/purchases';
import { saveBlob } from '@/lib/save-blob';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';

export const PURCHASE_NAV = [
  { path: '/purchases/requests', label: 'Purchase requests' },
  { path: '/purchases/orders', label: 'Purchase orders' },
  { path: '/purchases/receipts', label: 'Goods receipts' },
  { path: '/purchases/vendor-returns', label: 'Vendor returns' },
  { path: '/purchases/spend', label: 'Spend', permission: 'reports.finance' },
  { path: '/purchases/withholding', label: 'Withholding', permission: 'reports.finance' },
];

export const purchaseRef = (prefix: string, number: number) => `${prefix}-${String(number).padStart(6, '0')}`;
export const purchaseLink = 'font-mono text-[12.5px] font-medium text-accent hover:underline';
export const dateInput = (value?: string | null) => value?.slice(0, 10) ?? '';

export function PurchaseNav() {
  const path = usePathname();
  const mayRead = useCan('purchases.read');
  const maySeeFinance = useCan('reports.finance');
  return (
    <nav aria-label="Purchasing" className="mb-4 flex flex-wrap gap-1">
      {PURCHASE_NAV.map(({ path: href, label, permission }) => {
        const active = path === href || path.startsWith(`${href}/`);
        return (
          ((permission ? maySeeFinance : mayRead) || active) && (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn('rounded-control px-2.5 py-1 text-[13px] font-medium text-fg-muted transition-colors duration-100 hover:bg-surface-2 hover:text-fg', active && 'bg-accent-soft text-fg')}
            >
              {label}
            </Link>
          )
        );
      })}
    </nav>
  );
}

export function PurchaseCard({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions}
        </div>
        {children}
      </CardBody>
    </Card>
  );
}

export function LineTable({ headers, children, label }: { headers: string[]; children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px] tnum">
        <caption className="sr-only">{label}</caption>
        <thead className="border-b border-border text-xs text-fg-muted">
          <tr>
            {headers.map((header) => (
              <th scope="col" className="px-2 py-2 font-medium first:pl-0 last:pr-0" key={header}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border [&_td]:px-2 [&_td]:py-2 [&_td]:align-top [&_td:first-child]:pl-0 [&_td:last-child]:pr-0">{children}</tbody>
      </table>
    </div>
  );
}

export function Totals({ amounts, currency }: { amounts?: Amounts; currency: string }) {
  return (
    <dl className="grid grid-cols-2 gap-3 rounded-control border border-border bg-surface-2 p-3 sm:grid-cols-3">
      <Pair label="Net">
        <Money currency={currency} value={amounts?.net} />
      </Pair>
      <Pair label="Sales tax">
        <Money currency={currency} value={amounts?.salesTax} />
      </Pair>
      <Pair label="Gross">
        <Money currency={currency} value={amounts?.gross} className="font-semibold" />
      </Pair>
    </dl>
  );
}

export function PurchaseWarning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-control border border-warning-border bg-warning-bg p-3 text-[13px] text-warning-fg">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

export function usePurchaseRefresh() {
  const qc = useQueryClient();
  return async () => {
    await Promise.all([...Object.values(PURCHASE_PATHS), 'approvals', 'waiting', 'stock', 'assets', 'licenses'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
  };
}

export const optionalDate = z.string().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date');
export const positiveMoney = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals')
  .refine((v) => Number(v) > 0, 'Enter an amount greater than zero');
export const nonnegativeMoney = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with up to two decimals');
export const rate = z.string().refine((v) => !v || (/^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100), 'Enter a rate from 0 to 100');
export const wholeQuantity = z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000, 'Enter a whole quantity from 1 to 10,000');

export function DownloadAttachment({ id, name, label }: { id: string; name?: string; label?: string }) {
  const task = useMutation({
    mutationFn: () => attachmentsApi.download(id),
    onSuccess: (blob) => saveBlob(blob, name || 'attachment'),
    onError: (e) => notify.error(e),
  });
  return (
    <Button size="sm" loading={task.isPending} onClick={() => task.mutate()}>
      <Download className="size-3.5" aria-hidden />
      {label ?? name ?? 'Download'}
    </Button>
  );
}

const DOCUMENT_TYPES = 'application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg';

export function PurchasingDocuments({ ownerType, ownerId, files, onChange }: { ownerType: 'GOODS_RECEIPT' | 'VENDOR_RETURN'; ownerId: string; files?: Attachment[]; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const mayUpload = useCan(['purchases.receive', 'attachments.manage']);
  const type = ownerType === 'GOODS_RECEIPT' ? 'Invoice' : 'Debit note';
  const upload = useMutation({
    mutationFn: (document: File) => attachmentsApi.upload(ownerType, ownerId, document, ownerType === 'GOODS_RECEIPT' ? 'INVOICE' : 'PROOF'),
    onSuccess: () => {
      setFile(null);
      setInputKey((key) => key + 1);
      notify.success(`${type} uploaded`);
      onChange();
    },
    onError: (e) => notify.error(e),
  });
  return (
    <PurchaseCard title={ownerType === 'GOODS_RECEIPT' ? 'Invoices' : 'Debit notes'}>
      {files?.length ? (
        <div className="flex flex-wrap gap-2">
          {files.map((a) => (
            <DownloadAttachment key={a.id} id={a.id} name={a.name} />
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-fg-muted">No documents attached.</p>
      )}
      {mayUpload && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={`${type} file`} hint="PDF, PNG or JPEG">
            {({ id, describedBy }) => (
              <Input key={inputKey} id={id} type="file" accept={DOCUMENT_TYPES} aria-describedby={describedBy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            )}
          </Field>
          <Button disabled={!file} loading={upload.isPending} onClick={() => file && upload.mutate(file)}>
            <Upload className="size-3.5" aria-hidden />
            Upload
          </Button>
        </div>
      )}
    </PurchaseCard>
  );
}
