import { Injectable, OnModuleInit } from '@nestjs/common';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportPlan, ImportRegistry, ImportRow, Importer, RowErrors } from '../master/imports/import.types';
import { AssetCsvImporter } from './asset-csv-importer';

/** CSV header (lower case, as the import service reads it) to the field name AssetCsvImporter expects. */
const HEADER_TO_FIELD: Record<string, string> = {
  item_model: 'itemModel',
  serial: 'serial',
  condition: 'condition',
  location: 'location',
  purchase_date: 'purchaseDate',
  purchase_cost: 'purchaseCost',
  currency: 'currency',
  vendor: 'vendor',
  invoice_ref: 'invoiceRef',
  warranty_end: 'warrantyEnd',
  in_service_date: 'inServiceDate',
};

/**
 * Registers the asset CSV (FR-AST-024) with the shared import service as entity `assets`. The asset rules live in
 * AssetCsvImporter; this class only maps the file's columns and the error shape.
 */
@Injectable()
export class AssetImportAdapter implements Importer, OnModuleInit {
  readonly entity = 'assets' as const;
  readonly allowExtraColumns = true;
  readonly columns: readonly ImportColumn[] = [
    { name: 'item_model', required: true, example: 'ThinkPad T14', description: 'Model name or model number of an active item model; must match exactly one' },
    { name: 'serial', required: false, example: 'PF3XYZ12', description: 'Unique per model' },
    { name: 'condition', required: false, example: 'new', description: 'new, good, fair or poor' },
    { name: 'location', required: true, example: 'HQ / Floor 2 / Room 204', description: 'Full path or a unique name' },
    { name: 'purchase_date', required: false, example: '2026-03-01' },
    { name: 'purchase_cost', required: false, example: '185000.00', description: 'In the currency below' },
    { name: 'currency', required: false, example: 'PKR' },
    { name: 'vendor', required: false, example: 'Tech Supplies Ltd' },
    { name: 'invoice_ref', required: false, example: 'INV-2041' },
    { name: 'warranty_end', required: false, example: '2029-03-01' },
    { name: 'in_service_date', required: false, example: '2026-03-05' },
  ];

  constructor(
    private readonly registry: ImportRegistry,
    private readonly importer: AssetCsvImporter,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private raw(values: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [header, value] of Object.entries(values)) {
      if (HEADER_TO_FIELD[header]) out[HEADER_TO_FIELD[header]] = value;
      else if (header.startsWith('cf:')) out[header] = value;
    }
    return out;
  }

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const result = await this.importer.validate(rows.map((r) => this.raw(r.values)));
    const errors = new RowErrors();
    for (const r of result.rows) {
      for (const e of r.errors) errors.add(rows[r.row - 1].number, e.field, 'INVALID', e.message);
    }
    return { toCreate: result.valid, toUpdate: 0, errors: errors.list, data: rows.map((r) => this.raw(r.values)) };
  }

  async apply(plan: ImportPlan, ctx: ImportApplyContext): Promise<ImportApplyResult> {
    const res = await this.importer.apply(plan.data as Record<string, string>[], { batchId: ctx.batchId, actorId: ctx.principal.userId });
    return { created: res.created, updated: 0 };
  }
}
