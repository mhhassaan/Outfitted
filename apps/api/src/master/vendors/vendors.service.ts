import { Injectable } from '@nestjs/common';
import type { Prisma, Vendor } from '@prisma/client';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { CsvExportService } from '../csv/csv-export.service';
import { archivedClause, boolFilter, changedKeys, checkedName, decStr, filtersOf, holdsAny, MAX_EXPORT_ROWS, MPerm, orderBy, pickKeys } from '../master.util';
import type { CreateVendorBody, ListVendorsQuery, UpdateVendorBody, VendorResponse } from './vendors.dto';

const FILTERS = ['archived', 'isRepairShop'] as const;
const SORTS = ['name', 'createdAt'] as const;
const SNAP = ['name', 'contactName', 'phone', 'email', 'address', 'taxNumber', 'strn', 'withholdingRate', 'paymentTerms', 'isRepairShop', 'notes', 'archivedAt'];

export const canSeeVendorContact = (p: Principal): boolean => holdsAny(p, MPerm.PURCHASES_READ, MPerm.VENDORS_MANAGE);

/** Vendors (FR-MDS-004). Name unique among active vendors (`uq_vendors_name`). Documents go through /attachments (ownerType VENDOR). */
@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
  ) {}

  view(r: Vendor, p: Principal): VendorResponse {
    const full = canSeeVendorContact(p);
    return {
      id: r.id,
      name: r.name,
      isRepairShop: r.isRepairShop,
      contactMasked: !full,
      ...(full
        ? {
            contactName: r.contactName,
            phone: r.phone,
            email: r.email,
            address: r.address,
            taxNumber: r.taxNumber,
            strn: r.strn,
            withholdingRate: decStr(r.withholdingRate) as string,
            paymentTerms: r.paymentTerms,
            notes: r.notes,
          }
        : {}),
      archivedAt: r.archivedAt?.toISOString() ?? null,
    };
  }

  private where(q: { q?: string; filter?: Record<string, unknown> }): Prisma.VendorWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.VendorWhereInput[] = [archivedClause(f)];
    const repair = boolFilter(f, 'isRepairShop');
    if (repair !== undefined) and.push({ isRepairShop: repair });
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { contactName: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] });
    return { AND: and };
  }

  async list(q: ListVendorsQuery, p: Principal): Promise<Page<VendorResponse>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.vendor.count({ where }), db.vendor.findMany({ where, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((r) => this.view(r, p)),
      total,
      paging,
    );
  }

  async get(id: string, p: Principal): Promise<VendorResponse> {
    const r = await this.prisma.client.vendor.findUnique({ where: { id } });
    if (!r) throw ApiError.notFound('Vendor');
    return this.view(r, p);
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: Response, p: Principal): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const rows = await this.prisma.client.vendor.findMany({ where: this.where(q), orderBy: orderBy(sort), take: MAX_EXPORT_ROWS + 1 });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    const full = canSeeVendorContact(p);
    await this.csv.respond(res, {
      entity: 'vendors',
      fileName: 'vendors',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Name', value: (r) => r.name },
        ...(full
          ? [
              { header: 'Contact', value: (r: Vendor) => r.contactName },
              { header: 'Phone', value: (r: Vendor) => r.phone },
              { header: 'Email', value: (r: Vendor) => r.email },
              { header: 'Address', value: (r: Vendor) => r.address },
              { header: 'NTN', value: (r: Vendor) => r.taxNumber },
              { header: 'STRN', value: (r: Vendor) => r.strn },
              { header: 'Withholding rate', value: (r: Vendor) => decStr(r.withholdingRate), type: 'number' as const },
              { header: 'Payment terms', value: (r: Vendor) => r.paymentTerms },
            ]
          : []),
        { header: 'Repair shop', value: (r) => r.isRepairShop },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' as const },
      ],
    });
  }

  private clean(body: CreateVendorBody | UpdateVendorBody): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (body.name !== undefined) out.name = checkedName(body.name, 'name', 150);
    for (const k of ['contactName', 'phone', 'address', 'taxNumber', 'strn', 'paymentTerms', 'notes'] as const) {
      if (body[k] !== undefined) out[k] = typeof body[k] === 'string' ? (body[k] as string).trim() || null : null;
    }
    if (body.email !== undefined) out.email = body.email ? body.email.trim().toLowerCase() : null;
    if (body.withholdingRate !== undefined) out.withholdingRate = body.withholdingRate;
    if (body.isRepairShop !== undefined) out.isRepairShop = body.isRepairShop;
    return out;
  }

  async create(body: CreateVendorBody, p: Principal): Promise<VendorResponse> {
    const data = this.clean(body);
    const id = await this.prisma.runInTx(async () => {
      const name = typeof data.name === 'string' ? data.name : null;
      if (name && (await this.prisma.client.vendor.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }))) {
        throw ApiError.conflict('A vendor with this name already exists', { field: 'name' });
      }
      const row = await this.prisma.client.vendor.create({ data: data as Prisma.VendorUncheckedCreateInput });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'vendor', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id, p);
  }

  async update(id: string, body: UpdateVendorBody, p: Principal): Promise<VendorResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.vendor.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Vendor');
      const next = this.clean(body);
      const keys = changedKeys({ ...cur, withholdingRate: decStr(cur.withholdingRate) } as unknown as Record<string, unknown>, next);
      if (keys.length === 0) return;
      const row = await db.vendor.update({ where: { id }, data: Object.fromEntries(keys.map((k) => [k, next[k]])) as Prisma.VendorUncheckedUpdateInput });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'vendor', entityId: id, before: pickKeys(cur, keys), after: pickKeys(row, keys) });
    });
    return this.get(id, p);
  }

  async archive(id: string, reason: string, p: Principal): Promise<VendorResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.vendor.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Vendor');
      if (cur.archivedAt) return;
      const row = await db.vendor.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.MASTER_ARCHIVE, entityType: 'vendor', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id, p);
  }

  async restore(id: string, p: Principal): Promise<VendorResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.vendor.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Vendor');
      if (!cur.archivedAt) return;
      await db.vendor.update({ where: { id }, data: { archivedAt: null } });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'vendor', entityId: id, before: { archivedAt: cur.archivedAt }, after: { archivedAt: null, restored: true } });
    });
    return this.get(id, p);
  }
}
