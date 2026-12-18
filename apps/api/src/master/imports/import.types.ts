import type { ImportKind } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { Principal } from '../../common/permissions';
import { MPerm } from '../master.util';

export const IMPORT_ENTITIES = ['users', 'vendors', 'locations', 'licenses', 'opening-stock', 'assets'] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export const ENTITY_KIND: Record<ImportEntity, ImportKind> = {
  users: 'USERS',
  vendors: 'VENDORS',
  locations: 'LOCATIONS',
  licenses: 'LICENSES',
  'opening-stock': 'OPENING_STOCK',
  assets: 'ASSETS',
};

/** Permission per entity (SRS 5.2.2 CSV imports); any one code of the list is enough. No separate import code exists. */
export const ENTITY_PERMISSIONS: Record<ImportEntity, readonly string[]> = {
  users: [MPerm.USERS_MANAGE, MPerm.EMPLOYEES_MANAGE],
  vendors: [MPerm.VENDORS_MANAGE],
  locations: [MPerm.SETTINGS_MANAGE],
  licenses: [MPerm.LICENSES_MANAGE],
  'opening-stock': [MPerm.STOCK_ISSUE],
  assets: [MPerm.ASSETS_IMPORT],
};

export const mayImport = (p: Principal, entity: ImportEntity): boolean => ENTITY_PERMISSIONS[entity].some((c) => p.permissions.has(c));

export interface ImportColumn {
  name: string;
  required: boolean;
  example: string;
  description?: string;
}

export interface ImportRow {
  /** Row number in the file: the header is row 1, the first data row is row 2. */
  number: number;
  /** Header name (lower case) to trimmed cell text. */
  values: Record<string, string>;
}

export interface RowError {
  row: number;
  column?: string;
  code: string;
  message: string;
  value?: string;
}

export interface ImportPlan {
  toCreate: number;
  toUpdate: number;
  errors: RowError[];
  /** Importer private data carried from validate to apply. */
  data: unknown;
}

export interface ImportApplyContext {
  batchId: string;
  principal: Principal;
}

export interface ImportCredential {
  employeeCode: string;
  name: string;
  email: string;
  temporaryPassword: string;
}

export interface ImportApplyResult {
  created: number;
  updated: number;
  /** Users import only: returned once as a credentials CSV. */
  credentials?: ImportCredential[];
}

/**
 * One importer per entity (FR-MDS-020). `validate` reads and checks the whole file and writes nothing; `apply` runs
 * inside the one transaction of the real run (PrismaService.runInTx) and writes the audit row of every record it
 * creates or changes. Register it at start-up:
 *
 *   constructor(registry: ImportRegistry) {}
 *   onModuleInit() { this.registry.register(myAssetImporter); }   // the assets module registers entity 'assets'
 */
export interface Importer {
  readonly entity: ImportEntity;
  readonly columns: readonly ImportColumn[];
  /** Accept columns that are not listed (custom field columns of the asset import). */
  readonly allowExtraColumns?: boolean;
  validate(rows: ImportRow[], principal: Principal): Promise<ImportPlan>;
  /** Slow work that must not hold the transaction (password hashing). */
  prepare?(plan: ImportPlan): Promise<void>;
  apply(plan: ImportPlan, ctx: ImportApplyContext): Promise<ImportApplyResult>;
}

/** Registry of importers. Inject this class (the token) in another module to add an importer. */
@Injectable()
export class ImportRegistry {
  private readonly importers = new Map<string, Importer>();

  register(importer: Importer): void {
    this.importers.set(importer.entity, importer);
  }

  get(entity: string): Importer | undefined {
    return this.importers.get(entity);
  }

  entities(): ImportEntity[] {
    return [...this.importers.keys()] as ImportEntity[];
  }
}

export const IMPORT_REGISTRY = ImportRegistry;

/** Collects row errors; one place for the shape and the length limits of the `import_row_errors` columns. */
export class RowErrors {
  readonly list: RowError[] = [];

  add(row: number, column: string | undefined, code: string, message: string, value?: string): void {
    this.list.push({ row, column, code, message: message.slice(0, 300), value: value === undefined ? undefined : value.slice(0, 200) });
  }

  rows(): number {
    return new Set(this.list.map((e) => e.row)).size;
  }
}

const TRUE = new Set(['true', 'yes', 'y', '1']);
const FALSE = new Set(['false', 'no', 'n', '0', '']);
export function parseBool(s: string): boolean | undefined {
  const v = s.trim().toLowerCase();
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  return undefined;
}

export function validIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Location path as typed ("HQ / Floor 2 / Room 204") or stored ("/HQ/Floor 2/Room 204") to a comparison key. */
export function normPath(s: string): string {
  return s
    .split('/')
    .map((x) => x.trim().replace(/\s+/g, ' ').toLowerCase())
    .filter(Boolean)
    .join('/');
}

export const pathSegments = (s: string): string[] =>
  s
    .split('/')
    .map((x) => x.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
