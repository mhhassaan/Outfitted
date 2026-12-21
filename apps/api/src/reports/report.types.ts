import type { Principal, Scope } from '../common/permissions';

export interface ReportFilter {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'boolean' | 'select';
  options?: string[];
  defaultValue?: string;
  required?: boolean;
  cost?: boolean;
}

export interface ReportColumn {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'boolean';
  cost?: boolean;
  finance?: boolean;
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

export type ReportRow = Record<string, string | number | boolean | null>;

export interface ReportData {
  rows: ReportRow[];
  total: number;
  /** Additional columns discovered from the filtered register, for example asset custom fields. */
  columns?: ReportColumn[];
}

export interface ReportProvider {
  /** Apply scope and filters before counting and selecting a stable slice of the result. */
  load(id: string, filters: Readonly<Record<string, string>>, principal: Principal, scope: Scope, limit: number, offset: number): Promise<ReportData>;
}
