'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { DataTable, type Column } from '@/components/data-table';
import { ListViews } from '@/components/data-table/list-views';
import {
  Button,
  buttonVariants,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  DateText,
  EmptyState,
  ErrorState,
  Money,
  notify,
  PageHeader,
  Skeleton,
  StatusBadge,
  type ComboboxOption,
} from '@/components/ui';
import { reportCatalogueOptions, reportRowsOptions, reportsApi, type ReportColumn, type ReportDefinition, type ReportFilters, type ReportRow, type ReportValue } from '@/lib/api/reports';
import { formatNumber } from '@/lib/format';
import { useListParams, type UrlPatch } from '@/lib/hooks/use-url-state';
import { saveBlob } from '@/lib/save-blob';
import { useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { REPORT_DESCRIPTIONS } from './catalogue';
import { HoldingsSheet } from './holdings-sheet';
import { ReportFiltersForm } from './report-filters';

function cell(column: ReportColumn, value: ReportValue | undefined) {
  if (value === undefined || value === null || value === '') return <span className="text-fg-subtle">—</span>;
  if (column.type === 'money') return <Money value={String(value)} />;
  if (column.type === 'date' || column.type === 'datetime') return <DateText value={String(value)} withTime={column.type === 'datetime'} />;
  if (column.type === 'number' && Number.isFinite(Number(value))) return formatNumber(Number(value));
  if (column.type === 'boolean' || typeof value === 'boolean') return value === true || value === 'true' ? 'Yes' : 'No';
  if (/status$|^condition$/i.test(column.key) && /^[A-Z][A-Z0-9_]+$/.test(String(value))) return <StatusBadge value={String(value)} />;
  if (column.key === 'tag' || column.key === 'serial') return <span className="font-mono max-sm:[overflow-wrap:anywhere]">{value}</span>;
  if (typeof value === 'string' && /^[A-Z]+(?:_[A-Z0-9]+)+$/.test(value)) return sentenceCase(value);
  return <span className="max-sm:[overflow-wrap:anywhere]">{String(value)}</span>;
}

function AssetStatusChart({ rows }: { rows: ReportRow[] }) {
  const values = rows.filter((row) => typeof row.status === 'string' && Number(row.count) > 0);
  const total = values.reduce((sum, row) => sum + Number(row.count), 0);
  if (!total) return null;
  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle>Asset distribution</CardTitle>
        <span className="text-xs text-fg-muted tnum">{formatNumber(total)} assets</span>
      </CardHeader>
      <CardBody>
        <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2" aria-label="Assets by status">
          {values.map((row) => (
            <li key={String(row.status)} className="grid grid-cols-[7rem_minmax(1rem,1fr)_auto] items-center gap-2 text-[13px]">
              <span>{sentenceCase(String(row.status))}</span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(Number(row.count) / total) * 100}%` }} />
              </span>
              <span className="min-w-10 text-right font-medium tnum">{formatNumber(Number(row.count))}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function ReportResults({ userId, report }: { userId: string; report: ReportDefinition }) {
  const list = useListParams();
  const search = useSearchParams();
  const [selectedOptions, setSelectedOptions] = useState<Record<string, ComboboxOption>>({});
  const filters = Object.fromEntries(
    report.filters.flatMap(({ key }) => {
      const value = search.get(`filter[${key}]`)?.trim();
      return value ? [[key, value]] : [];
    }),
  );
  const savedList = { ...list, params: { ...list.params, q: '', sort: null, filters: Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, [value]])) } };
  const ready = report.filters.every((filter) => !filter.required || filters[filter.key] || filter.defaultValue);
  const query = useQuery({ ...reportRowsOptions(userId, report.id, list.params.page, list.params.pageSize, filters), enabled: ready });
  const csv = useMutation({
    mutationFn: (selected: ReportFilters) => reportsApi.csv(report.id, selected),
    onSuccess: (blob) => {
      saveBlob(blob, `${report.id}.csv`);
      notify.success('CSV downloaded');
    },
    onError: (error) => notify.error(error, 'Could not export CSV'),
  });
  const columns: Column<{ values: ReportRow; key: string }>[] = (query.data?.columns ?? report.columns).map((column) => ({
    key: column.key,
    header: column.label,
    align: column.type === 'money' || column.type === 'number' ? 'right' : undefined,
    cell: (row) => cell(column, row.values[column.key]),
  }));

  function apply(next: ReportFilters) {
    const patch: UrlPatch = { page: null };
    for (const filter of report.filters) patch[`filter[${filter.key}]`] = next[filter.key] ?? null;
    list.set(patch);
  }

  return (
    <>
      <PageHeader
        title={report.title}
        description={REPORT_DESCRIPTIONS[report.id]}
        breadcrumbs={[{ label: 'Reports', href: '/reports' }, { label: report.title }]}
        actions={
          <>
            {report.filters.length > 0 && <ListViews list={savedList} />}
            <Button
              variant="primary"
              loading={csv.isPending}
              disabled={!ready || query.isPending || query.isFetching || query.isError}
              leftIcon={<Download className="size-4" aria-hidden />}
              onClick={() => csv.mutate(filters)}
            >
              Export CSV
            </Button>
          </>
        }
      />
      {report.filters.length > 0 && (
        <ReportFiltersForm
          key={JSON.stringify(filters)}
          report={report}
          applied={filters}
          onApply={apply}
          selectedOptions={selectedOptions}
          onSelect={(option) => setSelectedOptions((current) => ({ ...current, [option.value]: option }))}
        />
      )}
      {ready ? (
        <>
          {report.id === 'assets-by-status' && query.data && query.data.total === query.data.items.length && !query.isPlaceholderData && (
            <AssetStatusChart rows={query.data.items.map((item) => item.values)} />
          )}
          <DataTable
            columns={columns}
            query={query}
            list={list}
            rowKey={(row) => row.key}
            caption={report.title}
            empty={{ title: 'No report data', description: 'There are no rows to show for this report.' }}
          />
        </>
      ) : (
        <Card>
          <EmptyState title="Choose the required filters" description="Apply the filters to view and export this report." />
        </Card>
      )}
    </>
  );
}

export function ReportScreen({ slug }: { slug: string }) {
  const { me } = useSession();
  const catalogue = useQuery(reportCatalogueOptions(me?.user.id));
  if (catalogue.isPending) return <ReportLoading />;
  if (catalogue.isError)
    return (
      <Card>
        <ErrorState title="Could not load the report" error={catalogue.error} onRetry={() => void catalogue.refetch()} />
      </Card>
    );
  const report = catalogue.data.find((definition) => definition.id === slug);
  if (!report || !me)
    return (
      <Card>
        <EmptyState
          title="Report unavailable"
          description="This report could not be opened with your current access."
          icon={<FileText aria-hidden />}
          action={
            <Link href="/reports" className={buttonVariants()}>
              Browse reports
            </Link>
          }
        />
      </Card>
    );
  if (report.format === 'pdf')
    return (
      <>
        <PageHeader title={report.title} description={REPORT_DESCRIPTIONS[report.id]} breadcrumbs={[{ label: 'Reports', href: '/reports' }, { label: report.title }]} />
        <HoldingsSheet />
      </>
    );
  return <ReportResults key={`${me.user.id}/${slug}`} userId={me.user.id} report={report} />;
}

export function ReportLoading() {
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">Loading report</span>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-32" />
      <Skeleton className="h-52" />
    </div>
  );
}
