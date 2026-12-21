import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { api, download, type QueryParams } from './client';
import type { Page } from './types';

export type ReportFilters = Record<string, string>;
export type ReportValue = string | number | boolean | null;
export type ReportRow = Record<string, ReportValue>;

export interface ReportFilter {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'boolean' | 'select';
  options?: string[];
  defaultValue?: string;
  required?: boolean;
}

export interface ReportColumn {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'boolean';
}

export interface ReportDefinition {
  id: string;
  code: string;
  title: string;
  area: string;
  filters: ReportFilter[];
  columns: ReportColumn[];
  format?: 'pdf';
}

interface ReportResult {
  data: ReportRow[];
  meta: Omit<Page<ReportRow>, 'items'>;
  columns: ReportColumn[];
}

export const reportCatalogueOptions = (userId: string | undefined) =>
  queryOptions({
    queryKey: ['report-catalogue', userId],
    queryFn: async ({ signal }) => (await api.get<{ data: ReportDefinition[] }>('/reports', undefined, { signal })).data,
    enabled: Boolean(userId),
  });

export const reportRowsOptions = (userId: string, id: string, page: number, pageSize: number, filters: ReportFilters) => {
  const query: QueryParams = { page, pageSize };
  for (const [key, value] of Object.entries(filters)) query[`filter[${key}]`] = value;
  return queryOptions({
    queryKey: ['report-rows', userId, id, page, pageSize, filters],
    queryFn: async ({ signal }) => {
      const result = await api.get<ReportResult>(`/reports/${id}/rows`, query, { signal });
      return {
        ...result.meta,
        columns: result.columns,
        items: result.data.map((values, index) => ({ key: `${result.meta.page}-${index}`, values })),
      };
    },
    placeholderData: keepPreviousData,
  });
};

export const reportsApi = {
  csv: (id: string, filters: ReportFilters) => download(`/reports/${id}/export`, { method: 'POST', body: { filters } }),
  holdingsPdf: (userId: string) => download('/reports/holdings-sheet', { query: { userId } }),
};
