'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ListFilter } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Combobox, Field, Input, Select, type ComboboxOption } from '@/components/ui';
import { locationOption, modelOption, useLookup, vendorOption } from '@/components/assets/pickers';
import { assetsApi, auditsApi, lookupsApi as assetLookups, type ModelLite } from '@/lib/api/assets';
import { api, type QueryParams } from '@/lib/api/client';
import { employeesApi, lookupsApi as peopleLookups, usersApi } from '@/lib/api/people';
import type { ReportDefinition, ReportFilter, ReportFilters } from '@/lib/api/reports';
import { stockApi } from '@/lib/api/stock';
import type { Page } from '@/lib/api/types';
import { formatDateTime } from '@/lib/format';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const searchPage = (q: string): QueryParams => ({ q, page: 1, pageSize: 20 });
const named = (record: { id: string; name: string }): ComboboxOption => ({ value: record.id, label: record.name });
const findNamed = (path: string, q: string) => api.get<Page<{ id: string; name: string }>>(path, searchPage(q));
const optionsPage = async <T,>(page: Promise<Page<T>>, option: (row: T) => ComboboxOption): Promise<Page<ComboboxOption>> => {
  const result = await page;
  return { ...result, items: result.items.map(option) };
};

const LOOKUPS: Record<string, { fetch: (q: string) => Promise<Page<ComboboxOption>>; permission?: string }> = {
  categoryId: { fetch: (q) => optionsPage(findNamed('/categories', q), named) },
  departmentId: { fetch: (q) => optionsPage(peopleLookups.departments(searchPage(q)), named) },
  locationId: { fetch: (q) => optionsPage(assetLookups.locations(q), locationOption) },
  floorId: { fetch: (q) => optionsPage(assetLookups.locations(q, { 'filter[type]': 'FLOOR' }), locationOption) },
  roomId: { fetch: (q) => optionsPage(assetLookups.locations(q, { 'filter[type]': 'ROOM' }), locationOption) },
  vendorId: { fetch: (q) => optionsPage(assetLookups.vendors(q), vendorOption) },
  modelId: { fetch: (q) => optionsPage(assetLookups.models(q), modelOption) },
  itemModelId: { fetch: (q) => optionsPage(api.get<Page<ModelLite>>('/item-models', searchPage(q)), modelOption) },
  assetId: { fetch: (q) => optionsPage(assetsApi.list(searchPage(q)), (asset) => ({ value: asset.id, label: asset.tag })), permission: 'assets.read' },
  auditId: {
    fetch: async (q) => {
      const result = await optionsPage(auditsApi.list({ page: 1, pageSize: 100 }), (audit) => ({
        value: audit.id,
        label: formatDateTime(audit.startedAt),
        description: audit.note ?? sentenceCase(audit.status),
      }));
      const term = q.trim().toLowerCase();
      return { ...result, items: result.items.filter((option) => `${option.label} ${option.description} ${option.value}`.toLowerCase().includes(term)) };
    },
    permission: 'assets.audit',
  },
  licenseId: { fetch: (q) => optionsPage(findNamed('/licenses', q), named), permission: 'licenses.read' },
  stockLocationId: {
    fetch: async (q) => {
      const items = (await stockApi.locations({ 'filter[archived]': 'all' })).filter((location) => location.name.toLowerCase().includes(q.trim().toLowerCase())).map(named);
      return { items, total: items.length, page: 1, pageSize: items.length };
    },
    permission: 'stock.read',
  },
  userId: { fetch: (q) => optionsPage(employeesApi.list(searchPage(q)), (person) => ({ ...named(person), description: person.employeeCode })), permission: 'employees.read' },
};

const PERSON_FILTERS = new Set(['holderId', 'borrowerId', 'approverId', 'actorId', 'requesterId', 'superAdminId', 'employeeId']);
const LOOKUP_LABELS: Record<string, string> = { userId: 'Person', stockLocationId: 'Stock location', itemModelId: 'Item model' };
const keepOption = (option: ComboboxOption) => option;

function LookupInput({
  id,
  filterKey,
  value,
  onChange,
  selectedOptions,
  onSelect,
  label,
}: {
  id: string;
  filterKey: string;
  value: string;
  onChange: (value: string) => void;
  selectedOptions: Record<string, ComboboxOption>;
  onSelect: (option: ComboboxOption) => void;
  label: string;
}) {
  const key = PERSON_FILTERS.has(filterKey) ? 'userId' : filterKey;
  const config = LOOKUPS[key];
  const hasPermission = useCan(config.permission ?? []);
  const enabled = !config.permission || hasPermission;
  const lookup = useLookup(`report-${key}`, config.fetch, keepOption, enabled);
  const selected = selectedOptions[value] ?? lookup.options.find((option) => option.value === value) ?? (value ? { value, label: value } : null);

  if (!enabled) return <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={`${label} ID`} />;
  return (
    <Combobox
      id={id}
      {...lookup}
      placeholder={`Search ${label.toLowerCase()}`}
      value={selected}
      onValueChange={(option) => {
        if (option) onSelect(option);
        onChange(option?.value ?? '');
      }}
    />
  );
}

export function PersonPicker({ value, onChange }: { value: ComboboxOption | null; onChange: (value: ComboboxOption | null) => void }) {
  const people = useLookup('report-userId', LOOKUPS.userId.fetch, keepOption);
  return (
    <Field label="Person" required>
      {({ id }) => <Combobox id={id} {...people} value={value} onValueChange={onChange} placeholder="Search by name or employee code" />}
    </Field>
  );
}

export function useReportPerson(userId: string) {
  return useQuery({
    queryKey: ['report-person', userId],
    queryFn: async () => {
      const person = await usersApi.get(encodeURIComponent(userId));
      return { value: person.id, label: person.name, description: person.employeeCode };
    },
    enabled: !!userId,
    retry: false,
  });
}

export function reportOptionLabel(value: string) {
  return /^[A-Z][A-Z0-9_]+$/.test(value) || /^[a-z]+(?:[_-][a-z]+)+$/.test(value) ? sentenceCase(value) : value.charAt(0).toUpperCase() + value.slice(1);
}

function FilterControl({
  filter,
  value,
  onChange,
  selectedOptions,
  onSelect,
}: {
  filter: ReportFilter;
  value: string;
  onChange: (value: string) => void;
  selectedOptions: Record<string, ComboboxOption>;
  onSelect: (option: ComboboxOption) => void;
}) {
  const isLookup = Boolean(LOOKUPS[filter.key] || PERSON_FILTERS.has(filter.key));
  const label = isLookup ? (LOOKUP_LABELS[filter.key] ?? filter.label.replace(/ ID$/, '')) : filter.label;
  const options = filter.type === 'boolean' ? ['true', 'false'] : filter.options;
  const hint = filter.key === 'financialYear' ? 'The financial year runs from July to June.' : undefined;

  return (
    <Field label={label} required={filter.required} hint={hint}>
      {({ id, describedBy }) => {
        if (options) {
          const items = options.map((option) => ({ value: option, label: filter.type === 'boolean' ? (option === 'true' ? 'Yes' : 'No') : reportOptionLabel(option) }));
          return (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={value}
              onValueChange={(next) => onChange(next ?? '')}
              options={[{ value: '', label: filter.defaultValue ? `${reportOptionLabel(filter.defaultValue)} (default)` : 'Any' }, ...items]}
            />
          );
        }
        if (isLookup) return <LookupInput id={id} value={value} onChange={onChange} onSelect={onSelect} selectedOptions={selectedOptions} filterKey={filter.key} label={label} />;
        return (
          <Input
            id={id}
            aria-describedby={describedBy}
            type={filter.type === 'number' || filter.type === 'date' ? filter.type : 'text'}
            step={filter.type === 'number' ? 'any' : undefined}
            placeholder={filter.defaultValue ? `Default ${filter.defaultValue}` : undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        );
      }}
    </Field>
  );
}

export function ReportFiltersForm({
  report,
  applied,
  onApply,
  selectedOptions,
  onSelect,
}: {
  report: ReportDefinition;
  applied: ReportFilters;
  onApply: (filters: ReportFilters) => void;
  selectedOptions: Record<string, ComboboxOption>;
  onSelect: (option: ComboboxOption) => void;
}) {
  const [draft, setDraft] = useState(applied);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const primary = report.filters.slice(0, 8);
  const advanced = report.filters.slice(8);
  const activeAdvanced = advanced.filter((filter) => draft[filter.key]?.trim()).length;
  const fields = (filters: ReportFilter[]) =>
    filters.map((filter) => (
      <FilterControl
        key={filter.key}
        filter={filter}
        value={draft[filter.key] ?? ''}
        onChange={(value) => setDraft((current) => ({ ...current, [filter.key]: value }))}
        onSelect={onSelect}
        selectedOptions={selectedOptions}
      />
    ));

  return (
    <Card className="mb-5 p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const filters = Object.fromEntries(
            Object.entries(draft)
              .map(([key, value]) => [key, value.trim()])
              .filter(([, value]) => value),
          );
          const missing = report.filters.find((filter) => filter.required && !filters[filter.key] && !filter.defaultValue);
          if (missing) {
            setError(`Enter a value for ${missing.label.toLowerCase()}.`);
            return;
          }
          setError('');
          onApply(filters);
        }}
      >
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <ListFilter className="size-4 text-fg-muted" aria-hidden /> Filters
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{fields(primary)}</div>
        {advanced.length > 0 && (
          <div className="mt-3 border-t border-border pt-2">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              leftIcon={<ChevronDown className={`size-4 ${expanded ? 'rotate-180' : ''}`} aria-hidden />}
            >
              Advanced filters{activeAdvanced > 0 && ` (${activeAdvanced})`}
            </Button>
            {expanded && <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{fields(advanced)}</div>}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-danger-fg">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" type="submit">
            Apply filters
          </Button>
          <Button
            variant="ghost"
            disabled={!Object.values(draft).some(Boolean)}
            onClick={() => {
              setDraft({});
              setError('');
              onApply({});
            }}
          >
            Clear filters
          </Button>
        </div>
      </form>
    </Card>
  );
}
