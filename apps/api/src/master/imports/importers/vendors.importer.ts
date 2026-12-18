import { Injectable } from '@nestjs/common';
import type { Prisma, Vendor } from '@prisma/client';
import { AuditAction } from '../../../audit/audit-actions';
import { AuditService } from '../../../audit/audit.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { changedKeys, decStr, normName, pickKeys } from '../../master.util';
import { VENDOR_PHONE_RE } from '../../vendors/vendors.dto';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportPlan, ImportRow, Importer, RowErrors, parseBool } from '../import.types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_RE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const SNAP = ['name', 'contactName', 'phone', 'email', 'address', 'taxNumber', 'strn', 'withholdingRate', 'paymentTerms', 'isRepairShop', 'notes'];

interface VendorOp {
  row: number;
  existing: Vendor | null;
  data: Record<string, unknown>;
}

/** Vendors by unique active name; an existing vendor is updated (FR-MDS-023). */
@Injectable()
export class VendorsImporter implements Importer {
  readonly entity = 'vendors' as const;
  readonly columns: readonly ImportColumn[] = [
    { name: 'name', required: true, example: 'Tech Supplies Ltd', description: 'Unique among active vendors; matches an existing vendor case-insensitively' },
    { name: 'contact_name', required: false, example: 'Ayesha Khan' },
    { name: 'phone', required: false, example: '+92 300 1234567' },
    { name: 'email', required: false, example: 'sales@techsupplies.example' },
    { name: 'address', required: false, example: 'Plot 12, Industrial Area, Karachi' },
    { name: 'tax_number', required: false, example: '1234567-8', description: 'NTN' },
    { name: 'strn', required: false, example: '' },
    { name: 'withholding_rate', required: false, example: '4.50', description: 'Percent, 0 to 100' },
    { name: 'payment_terms', required: false, example: 'Net 30' },
    { name: 'is_repair_shop', required: false, example: 'false' },
    { name: 'notes', required: false, example: '' },
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const errors = new RowErrors();
    const existing = await this.prisma.client.vendor.findMany({ where: { archivedAt: null } });
    const byName = new Map(existing.map((v) => [v.name.toLowerCase(), v]));
    const seen = new Map<string, number>();
    const ops: VendorOp[] = [];
    let toCreate = 0;
    let toUpdate = 0;
    for (const r of rows) {
      const v = r.values;
      const before = errors.list.length;
      const name = normName(v.name ?? '');
      if (name.length < 2 || name.length > 150) errors.add(r.number, 'name', 'INVALID', 'name must be 2 to 150 characters', v.name);
      const key = name.toLowerCase();
      if (seen.has(key)) errors.add(r.number, 'name', 'DUPLICATE_IN_FILE', `the vendor also appears on row ${seen.get(key)}`, name);
      else seen.set(key, r.number);
      const email = (v.email ?? '').trim();
      if (email && (!EMAIL_RE.test(email) || email.length > 150)) errors.add(r.number, 'email', 'INVALID', 'not a valid email address', email);
      const phone = (v.phone ?? '').trim();
      if (phone && !VENDOR_PHONE_RE.test(phone)) errors.add(r.number, 'phone', 'INVALID', 'phone is digits, spaces, plus and hyphen, 7 to 20 characters', phone);
      const rate = (v.withholding_rate ?? '').trim();
      if (rate && !RATE_RE.test(rate)) errors.add(r.number, 'withholding_rate', 'INVALID', 'a percent from 0 to 100 with at most two decimals', rate);
      const repair = parseBool(v.is_repair_shop ?? '');
      if (repair === undefined) errors.add(r.number, 'is_repair_shop', 'INVALID', 'true or false', v.is_repair_shop);
      for (const [col, max] of [
        ['contact_name', 100],
        ['tax_number', 30],
        ['strn', 30],
        ['payment_terms', 100],
      ] as const) {
        if ((v[col] ?? '').length > max) errors.add(r.number, col, 'TOO_LONG', `at most ${max} characters`, v[col]);
      }
      if ((v.address ?? '').length > 1000) errors.add(r.number, 'address', 'TOO_LONG', 'at most 1000 characters');
      if ((v.notes ?? '').length > 2000) errors.add(r.number, 'notes', 'TOO_LONG', 'at most 2000 characters');
      if (errors.list.length > before) continue;
      const blank = (s: string | undefined) => (s && s.trim() ? s.trim() : null);
      const data: Record<string, unknown> = {
        name,
        contactName: blank(v.contact_name),
        phone: phone || null,
        email: email ? email.toLowerCase() : null,
        address: blank(v.address),
        taxNumber: blank(v.tax_number),
        strn: blank(v.strn),
        withholdingRate: rate || '0.00',
        paymentTerms: blank(v.payment_terms),
        isRepairShop: repair ?? false,
        notes: blank(v.notes),
      };
      const ex = byName.get(key) ?? null;
      if (ex) {
        if (changedKeys({ ...ex, withholdingRate: decStr(ex.withholdingRate) } as unknown as Record<string, unknown>, data).length) toUpdate += 1;
        else continue; // unchanged: neither created nor updated
      } else toCreate += 1;
      ops.push({ row: r.number, existing: ex, data });
    }
    return { toCreate, toUpdate, errors: errors.list, data: ops };
  }

  async apply(plan: ImportPlan, _ctx: ImportApplyContext): Promise<ImportApplyResult> {
    const db = this.prisma.client;
    let created = 0;
    let updated = 0;
    for (const op of plan.data as VendorOp[]) {
      if (op.existing) {
        const ex = op.existing;
        const keys = changedKeys({ ...ex, withholdingRate: decStr(ex.withholdingRate) } as unknown as Record<string, unknown>, op.data);
        const row = await db.vendor.update({ where: { id: ex.id }, data: Object.fromEntries(keys.map((k) => [k, op.data[k]])) as Prisma.VendorUncheckedUpdateInput });
        await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'vendor', entityId: ex.id, before: pickKeys(ex, keys), after: pickKeys(row, keys) });
        updated += 1;
      } else {
        const row = await db.vendor.create({ data: op.data as Prisma.VendorUncheckedCreateInput });
        await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'vendor', entityId: row.id, after: pickKeys(row, SNAP) });
        created += 1;
      }
    }
    return { created, updated };
  }
}
