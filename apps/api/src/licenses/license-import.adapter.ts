import { Injectable, OnModuleInit } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApiError } from '../common/api-error';
import { flattenValidationErrors } from '../common/validation';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportPlan, ImportRegistry, ImportRow, Importer, RowErrors, parseBool, validIsoDate } from '../master/imports/import.types';
import { PrismaService } from '../prisma/prisma.service';
import { CreateLicenseBody, UpdateLicenseBody } from './licenses.dto';
import { LicensesService } from './licenses.service';

interface Op {
  row: number;
  existingId: string | null;
  body: Record<string, unknown>;
}

const FORMULA = /^[=+\-@\t\r]/;

/**
 * Licenses by unique active name (FR-MDS-023): vendor by name, category by name, owner by email. A name that already
 * exists is updated, and a row that would put seats bought below the seats assigned is rejected. Seats are never assigned by import.
 */
@Injectable()
export class LicenseImportAdapter implements Importer, OnModuleInit {
  readonly entity = 'licenses' as const;
  readonly columns: readonly ImportColumn[] = [
    { name: 'name', required: true, example: 'Jira', description: 'Unique among active licenses; matches an existing license case-insensitively' },
    { name: 'category', required: true, example: 'Subscription', description: 'Name of an active LICENSE category' },
    { name: 'vendor', required: false, example: 'Atlassian', description: 'Name of an active vendor' },
    { name: 'license_type', required: true, example: 'PER_SEAT', description: 'PER_SEAT, PER_ACCOUNT, USAGE_BASED or SERVER' },
    { name: 'seats_bought', required: true, example: '40' },
    { name: 'cost_per_seat', required: true, example: '1500.00' },
    { name: 'currency', required: true, example: 'PKR', description: 'PKR or USD' },
    { name: 'exchange_rate', required: false, example: '', description: 'USD to PKR; the Setting fx.usdToPkr is used when empty' },
    { name: 'billing_cycle', required: true, example: 'YEARLY', description: 'MONTHLY, YEARLY or ONE_TIME' },
    { name: 'start_date', required: true, example: '2026-01-01' },
    { name: 'renewal_date', required: false, example: '2027-01-01', description: 'Required unless the billing cycle is ONE_TIME' },
    { name: 'auto_renew', required: false, example: 'true' },
    { name: 'owner_email', required: false, example: 'it@outfitted.demo' },
    { name: 'admin_account', required: false, example: 'it-admin@company.com', description: 'A label, never a password or key' },
    { name: 'notes', required: false, example: '' },
  ];

  constructor(
    private readonly registry: ImportRegistry,
    private readonly prisma: PrismaService,
    private readonly licenses: LicensesService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const db = this.prisma.client;
    const errors = new RowErrors();
    const existing = await db.softwareLicense.findMany({ where: { archivedAt: null }, select: { id: true, name: true, seatsAssigned: true } });
    const byName = new Map(existing.map((l) => [l.name.toLowerCase(), l]));
    const seen = new Map<string, number>();
    const ops: Op[] = [];
    let toCreate = 0;
    let toUpdate = 0;
    for (const r of rows) {
      const v = r.values;
      const before = errors.list.length;
      const name = (v.name ?? '').trim().replace(/\s+/g, ' ');
      if (!name) errors.add(r.number, 'name', 'REQUIRED', 'name is required');
      const key = name.toLowerCase();
      if (name && seen.has(key)) errors.add(r.number, 'name', 'DUPLICATE_IN_FILE', `the license also appears on row ${seen.get(key)}`, name);
      else if (name) seen.set(key, r.number);
      for (const c of ['name', 'category', 'vendor', 'owner_email', 'admin_account', 'notes']) {
        if (FORMULA.test((v[c] ?? '').trim())) errors.add(r.number, c, 'FORMULA', 'cells that start with = + - @ are refused', v[c]);
      }

      const catName = (v.category ?? '').trim();
      const cat = catName ? await db.category.findFirst({ where: { name: { equals: catName, mode: 'insensitive' }, kind: 'LICENSE', archivedAt: null }, select: { id: true } }) : null;
      if (!cat) errors.add(r.number, 'category', 'NOT_FOUND', catName ? `no active license category named "${catName}"` : 'category is required', catName);
      let vendorId: string | undefined;
      if (v.vendor?.trim()) {
        const vendors = await db.vendor.findMany({ where: { name: { equals: v.vendor.trim(), mode: 'insensitive' }, archivedAt: null }, select: { id: true }, take: 2 });
        if (vendors.length !== 1) errors.add(r.number, 'vendor', 'NOT_FOUND', `vendor "${v.vendor.trim()}" ${vendors.length ? 'is ambiguous' : 'not found'}`, v.vendor);
        else vendorId = vendors[0].id;
      }
      let ownerId: string | undefined;
      if (v.owner_email?.trim()) {
        const owner = await db.user.findFirst({ where: { email: v.owner_email.trim() }, select: { id: true, status: true } });
        if (!owner || owner.status !== 'ACTIVE') errors.add(r.number, 'owner_email', 'NOT_FOUND', 'no active user has this email', v.owner_email);
        else ownerId = owner.id;
      }
      const autoRenew = (v.auto_renew ?? '').trim() === '' ? undefined : parseBool(v.auto_renew);
      if ((v.auto_renew ?? '').trim() !== '' && autoRenew === undefined) errors.add(r.number, 'auto_renew', 'INVALID', 'use true or false', v.auto_renew);
      for (const d of ['start_date', 'renewal_date']) {
        if ((v[d] ?? '').trim() && !validIsoDate(v[d].trim())) errors.add(r.number, d, 'INVALID', 'use the date format YYYY-MM-DD', v[d]);
      }
      const seats = (v.seats_bought ?? '').trim();
      if (!/^\d{1,6}$/.test(seats)) errors.add(r.number, 'seats_bought', 'INVALID', 'a whole number, 0 or more', v.seats_bought);

      const body: Record<string, unknown> = {
        name,
        categoryId: cat?.id,
        vendorId,
        licenseType: (v.license_type ?? '').trim().toUpperCase(),
        seatsBought: /^\d{1,6}$/.test(seats) ? Number(seats) : undefined,
        costPerSeat: (v.cost_per_seat ?? '').trim(),
        currency: (v.currency ?? '').trim().toUpperCase(),
        exchangeRateToPkr: v.exchange_rate?.trim() || undefined,
        billingCycle: (v.billing_cycle ?? '').trim().toUpperCase(),
        startDate: (v.start_date ?? '').trim(),
        renewalDate: v.renewal_date?.trim() || undefined,
        autoRenew,
        ownerId,
        adminAccount: v.admin_account?.trim() || undefined,
        notes: v.notes?.trim() || undefined,
      };
      const shape = validateSync(plainToInstance(CreateLicenseBody, body), { whitelist: true, forbidNonWhitelisted: true });
      for (const e of flattenValidationErrors(shape)) {
        if (e.field === 'seatsBought' && !/^\d{1,6}$/.test(seats)) continue;
        if (e.field === 'categoryId' && !cat) continue;
        if (e.field === 'ownerId' || e.field === 'vendorId') continue;
        errors.add(r.number, e.field, 'INVALID', e.message);
      }
      if (body.billingCycle !== 'ONE_TIME' && !body.renewalDate && errors.list.length === before) errors.add(r.number, 'renewal_date', 'REQUIRED', 'required unless the billing cycle is ONE_TIME');
      const current = byName.get(key);
      if (current && typeof body.seatsBought === 'number' && body.seatsBought < current.seatsAssigned) {
        errors.add(r.number, 'seats_bought', 'BELOW_ASSIGNED', `seats bought cannot go below the ${current.seatsAssigned} seats already assigned`, seats);
      }
      if (errors.list.length === before) {
        ops.push({ row: r.number, existingId: current?.id ?? null, body });
        if (current) toUpdate += 1;
        else toCreate += 1;
      }
    }
    return { toCreate, toUpdate, errors: errors.list, data: ops };
  }

  async apply(plan: ImportPlan, ctx: ImportApplyContext): Promise<ImportApplyResult> {
    let created = 0;
    let updated = 0;
    for (const op of plan.data as Op[]) {
      try {
        if (op.existingId) {
          const { name: _name, ...rest } = op.body;
          await this.licenses.update(op.existingId, plainToInstance(UpdateLicenseBody, rest), ctx.principal);
          updated += 1;
        } else {
          await this.licenses.create(plainToInstance(CreateLicenseBody, op.body), ctx.principal);
          created += 1;
        }
      } catch (e) {
        if (e instanceof ApiError) throw ApiError.validation([{ field: `row ${op.row}`, message: e.message }]);
        throw e;
      }
    }
    return { created, updated };
  }
}
