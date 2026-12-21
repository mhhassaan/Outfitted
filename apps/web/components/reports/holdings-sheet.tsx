'use client';

import { useMutation } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, CardBody, CardHeader, CardTitle, notify, type ComboboxOption } from '@/components/ui';
import { reportsApi } from '@/lib/api/reports';
import { saveBlob } from '@/lib/save-blob';
import { PersonPicker, useReportPerson } from './report-filters';

export function HoldingsSheet() {
  const search = useSearchParams();
  const [chosen, setChosen] = useState<ComboboxOption | null>();
  const id = search.get('userId') ?? search.get('filter[userId]') ?? '';
  const query = useReportPerson(chosen === undefined ? id : '');
  const selected = chosen === undefined ? (query.data ?? null) : chosen;

  const pdf = useMutation({
    mutationFn: ({ userId }: { userId: string; tab: Window | null }) => reportsApi.holdingsPdf(userId),
    onSuccess: (blob, { userId, tab }) => {
      if (!tab || tab.closed) {
        saveBlob(blob, `holdings-${userId}.pdf`);
        notify.success('Holdings sheet downloaded');
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      tab.location.replace(objectUrl);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    },
    onError: (error, { tab }) => {
      tab?.close();
      notify.error(error, 'Could not open the holdings sheet');
    },
  });

  function openSheet() {
    if (!selected) return;
    const tab = window.open('about:blank', '_blank');
    if (tab) {
      tab.opener = null;
      tab.document.title = 'Holdings sheet';
      tab.document.body.textContent = 'Preparing holdings sheet…';
    }
    pdf.mutate({ userId: selected.value, tab });
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Select a person</CardTitle>
      </CardHeader>
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            openSheet();
          }}
        >
          <PersonPicker value={selected} onChange={setChosen} />
          {query.isError && (
            <p role="alert" className="text-[13px] text-danger-fg">
              Could not load this person. Search for them by name or employee code.
            </p>
          )}
          <Button variant="primary" type="submit" disabled={!selected} loading={pdf.isPending} leftIcon={<FileText className="size-4" aria-hidden />}>
            Open PDF (new tab)
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
