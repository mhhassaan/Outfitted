import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireScope, scopeFor, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, parseSort, toPage } from '../common/pagination';
import { Principal } from '../common/permissions';
import { CsvExportService } from '../master/csv/csv-export.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BulkDepartmentBody, ContractsEndingQuery, ExportEmployeesBody, ListEmployeesQuery, TreeQuery } from './employees.dto';
import { HoldingsPort, Holdings } from './holdings.port';
import { OrgTreeResult, buildOrgTree } from './org-tree';
import { PeoplePerm, addDays, dateOnly, localDate, toDate } from './people-permissions';

const EXPORT_MAX_ROWS = 50_000;
const stripUndefined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const EMP_INCLUDE = {
  department: { select: { id: true, name: true } },
  manager: { select: { id: true, name: true } },
  floorLocation: { select: { id: true, name: true } },
  deskLocation: { select: { id: true, name: true } },
} satisfies Prisma.UserInclude;
type EmpRow = Prisma.UserGetPayload<{ include: typeof EMP_INCLUDE }>;

export interface EmployeeView {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  status: string;
  employmentType: string;
  contractEndsAt: string | null;
  jobTitle: string | null;
  joinedAt: string;
  leftAt: string | null;
  department: { id: string; name: string } | null;
  manager: { id: string; name: string } | null;
  floor: { id: string; name: string };
  desk: { id: string; name: string } | null;
  /** True when the desk sits on a different floor than the employee's floor field: a notice, never an error (BR-160). */
  deskOnOtherFloor: boolean;
}

/** Employee directory, detail with holdings, org tree, contracts ending, bulk department change, holdings sheet (SRS 3.1, 3.5). */
@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly holdings: HoldingsPort,
    private readonly csv: CsvExportService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private scopeFilter(principal: Principal): Prisma.UserWhereInput {
    const scope = requireScope(principal, PeoplePerm.EMPLOYEES_READ);
    return scopeWhere(scope, principal.userId, { ownerIdField: 'id' }) as Prisma.UserWhereInput;
  }

  /** The floor above each desk, for a whole page in one query (a list must not run one query per row). */
  private async deskFloors(rows: EmpRow[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.map((r) => r.deskLocationId).filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map();
    const found = await this.db.$queryRaw<{ origin: string; floor_id: string }[]>`
      WITH RECURSIVE up AS (
        SELECT id AS origin, id, parent_id, type FROM locations WHERE id = ANY(${ids}::uuid[])
        UNION ALL SELECT up.origin, l.id, l.parent_id, l.type FROM locations l JOIN up ON l.id = up.parent_id
      ) SELECT origin::text AS origin, id::text AS floor_id FROM up WHERE type = 'FLOOR'`;
    return new Map(found.map((f) => [f.origin, f.floor_id]));
  }

  private async view(r: EmpRow, floors?: Map<string, string>): Promise<EmployeeView> {
    const floorOfDesk = (floors ?? (await this.deskFloors([r]))).get(r.deskLocationId ?? '');
    const deskOnOtherFloor = !!floorOfDesk && floorOfDesk !== r.floorLocationId;
    return {
      id: r.id,
      employeeCode: r.employeeCode,
      name: r.name,
      email: r.email,
      status: r.status,
      employmentType: r.employmentType,
      contractEndsAt: dateOnly(r.contractEndsAt),
      jobTitle: r.jobTitle,
      joinedAt: dateOnly(r.joinedAt) as string,
      leftAt: dateOnly(r.leftAt),
      department: r.department,
      manager: r.manager,
      floor: r.floorLocation,
      desk: r.deskLocation,
      deskOnOtherFloor,
    };
  }

  async list(q: ListEmployeesQuery, principal: Principal): Promise<Page<EmployeeView & { flagged: boolean }>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, ['name', 'employeeCode', 'joinedAt', 'status'], [{ field: 'name', direction: 'asc' }]);
    const and: Prisma.UserWhereInput[] = [this.scopeFilter(principal)];
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { employeeCode: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] });
    if (q.departmentId) and.push({ departmentId: q.departmentId });
    if (q.floorLocationId) and.push({ floorLocationId: q.floorLocationId });
    if (q.managerId) and.push({ managerId: q.managerId });
    if (q.status) and.push({ status: q.status });
    if (q.employmentType) and.push({ employmentType: q.employmentType });
    const where: Prisma.UserWhereInput = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        include: EMP_INCLUDE,
        orderBy: sort.map((s) => ({ [s.field]: s.direction })) as Prisma.UserOrderByWithRelationInput[],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    const floors = await this.deskFloors(rows);
    const items = await Promise.all(rows.map(async (r) => ({ ...(await this.view(r, floors)), flagged: r.employmentType !== 'EMPLOYEE' })));
    return toPage(items, total, paging);
  }

  /** CSV of the directory with the same filters, inside the caller scope (UI-004). Audited as export.csv with the filters and the row count. */
  async exportCsv(body: ExportEmployeesBody, principal: Principal, res: Response): Promise<void> {
    const sort = parseSort(body.sort, ['name', 'employeeCode', 'joinedAt', 'status'], [{ field: 'name', direction: 'asc' }]);
    const and: Prisma.UserWhereInput[] = [this.scopeFilter(principal)];
    if (body.q)
      and.push({ OR: [{ name: { contains: body.q, mode: 'insensitive' } }, { employeeCode: { contains: body.q, mode: 'insensitive' } }, { email: { contains: body.q, mode: 'insensitive' } }] });
    if (body.departmentId) and.push({ departmentId: body.departmentId });
    if (body.floorLocationId) and.push({ floorLocationId: body.floorLocationId });
    if (body.managerId) and.push({ managerId: body.managerId });
    if (body.status) and.push({ status: body.status });
    if (body.employmentType) and.push({ employmentType: body.employmentType });
    const rows = await this.db.user.findMany({
      where: { AND: and },
      include: EMP_INCLUDE,
      orderBy: sort.map((s) => ({ [s.field]: s.direction })) as Prisma.UserOrderByWithRelationInput[],
      take: EXPORT_MAX_ROWS + 1,
    });
    if (rows.length > EXPORT_MAX_ROWS) throw ApiError.validation([{ field: 'filters', message: `Export is limited to ${EXPORT_MAX_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, {
      entity: 'employees',
      fileName: 'employees',
      filters: stripUndefined({ ...body }),
      rows,
      columns: [
        { header: 'Employee code', value: (r) => r.employeeCode },
        { header: 'Name', value: (r) => r.name },
        { header: 'Email', value: (r) => r.email },
        { header: 'Status', value: (r) => r.status },
        { header: 'Employment type', value: (r) => r.employmentType },
        { header: 'Job title', value: (r) => r.jobTitle },
        { header: 'Department', value: (r) => r.department?.name },
        { header: 'Manager', value: (r) => r.manager?.name },
        { header: 'Floor', value: (r) => r.floorLocation?.name },
        { header: 'Desk', value: (r) => r.deskLocation?.name },
        { header: 'Joined', value: (r) => dateOnly(r.joinedAt), type: 'date' },
        { header: 'Contract ends', value: (r) => dateOnly(r.contractEndsAt), type: 'date' },
        { header: 'Last day', value: (r) => dateOnly(r.leftAt), type: 'date' },
      ],
    });
  }

  /** CSV of the org tree (SCR-103), with the manager and what needs attention. */
  async exportTreeCsv(q: TreeQuery, principal: Principal, res: Response): Promise<void> {
    const tree = await this.tree(q, principal);
    const name = new Map(tree.nodes.map((n) => [n.userId, n.name]));
    const issue = new Map<string, string>();
    for (const o of tree.orphans) issue.set(o.userId, o.reason === 'NO_MANAGER' ? 'No manager' : o.reason === 'MANAGER_INACTIVE' ? 'Manager is inactive' : 'Manager is missing');
    for (const c of tree.cycles) for (const id of c) issue.set(id, 'In a reporting cycle');
    await this.csv.respond(res, {
      entity: 'org_tree',
      fileName: 'org-tree',
      filters: stripUndefined({ ...q }),
      rows: tree.nodes,
      columns: [
        { header: 'Employee code', value: (r) => r.employeeCode },
        { header: 'Name', value: (r) => r.name },
        { header: 'Status', value: (r) => r.status },
        { header: 'Manager', value: (r) => (r.managerId ? (name.get(r.managerId) ?? '') : '') },
        { header: 'Attention', value: (r) => issue.get(r.userId) ?? '' },
      ],
    });
  }

  private async inScope(id: string, principal: Principal): Promise<EmpRow> {
    const row = await this.db.user.findFirst({ where: { AND: [{ id }, this.scopeFilter(principal)] }, include: EMP_INCLUDE });
    if (!row) throw ApiError.notFound('Employee');
    return row;
  }

  /** Detail with holdings and the events timeline. A record outside the caller's scope is 404. Another person's data is a sensitive read (FR-AUD-018). */
  async detail(id: string, principal: Principal) {
    const row = await this.inScope(id, principal);
    const withCost = principal.permissions.has(PeoplePerm.ASSETS_COST_READ);
    const [holdings, events] = await Promise.all([
      this.holdings.openHoldings(id, { withCost }),
      this.db.employeeEvent.findMany({
        where: { userId: id },
        orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          type: true,
          status: true,
          effectiveDate: true,
          completedAt: true,
          createdAt: true,
          requestsByEmployeeEvent: { select: { id: true, number: true, kind: true, status: true }, orderBy: { number: 'asc' } },
        },
      }),
    ]);
    if (id !== principal.userId) {
      await this.prisma.runInTx(() => this.audit.record({ action: AuditAction.EMPLOYEE_VIEW_PERSONAL, entityType: 'user', entityId: id, after: { view: 'detail' } }));
    }
    return {
      ...(await this.view(row)),
      phone: row.phone,
      holdings,
      events: events.map(({ requestsByEmployeeEvent, ...e }) => ({
        ...e,
        requests: requestsByEmployeeEvent,
        effectiveDate: dateOnly(e.effectiveDate),
        completedAt: e.completedAt?.toISOString() ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async holdingsOf(id: string, principal: Principal): Promise<Holdings> {
    await this.inScope(id, principal);
    return this.holdings.openHoldings(id, { withCost: principal.permissions.has(PeoplePerm.ASSETS_COST_READ) });
  }

  // ---- org tree ------------------------------------------------------------------------------------------------------

  async tree(q: TreeQuery, principal: Principal): Promise<OrgTreeResult> {
    if (requireScope(principal, PeoplePerm.EMPLOYEES_READ) !== 'ALL') throw ApiError.forbidden('The organisation tree needs employees.read with scope ALL', { required: [PeoplePerm.EMPLOYEES_READ] });
    const rows = await this.db.user.findMany({ select: { id: true, name: true, employeeCode: true, status: true, departmentId: true, managerId: true } });
    return buildOrgTree(rows, { departmentId: q.departmentId, q: q.q });
  }

  // ---- contracts ending --------------------------------------------------------------------------------------------------

  async contractsEnding(q: ContractsEndingQuery) {
    const paging = parsePagination(q);
    const days = q.days ?? (await this.settings.get<number>('contract.alertDays'));
    const tz = await this.settings.get<string>('company.timeZone');
    const today = toDate(localDate(this.clock.now(), tz)) as Date;
    const until = addDays(today, days);
    const where: Prisma.UserWhereInput = {
      employmentType: q.employmentType ?? { not: 'EMPLOYEE' },
      status: { not: 'INACTIVE' },
      contractEndsAt: { not: null, lte: until },
    };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({ where, include: EMP_INCLUDE, orderBy: [{ contractEndsAt: 'asc' }, { name: 'asc' }], skip: paging.skip, take: paging.take }),
    ]);
    const floors = await this.deskFloors(rows);
    const items = await Promise.all(
      rows.map(async (r) => {
        const event = await this.db.employeeEvent.findFirst({ where: { userId: r.id, type: 'LEAVER', status: { in: ['PLANNED', 'IN_PROGRESS'] } }, select: { id: true, status: true } });
        return {
          ...(await this.view(r, floors)),
          daysLeft: Math.round(((r.contractEndsAt as Date).getTime() - today.getTime()) / 86_400_000),
          holdingsCount: await this.holdings.countOpenHoldings(r.id),
          leaverEvent: event,
        };
      }),
    );
    return toPage(items, total, paging);
  }

  // ---- bulk department change ----------------------------------------------------------------------------------------------

  /** All or nothing (FR-AUTH-035): any failure leaves everything unchanged and the failures are listed in details. */
  async bulkDepartment(body: BulkDepartmentBody): Promise<{ changed: number }> {
    const ids = [...new Set(body.userIds)];
    const dept = await this.db.department.findUnique({ where: { id: body.departmentId } });
    if (!dept) throw ApiError.validation([{ field: 'departmentId', message: 'department does not exist' }]);
    if (dept.archivedAt) throw ApiError.businessRule('BR-190', 'The department is archived', { field: 'departmentId' });
    return this.prisma.runInTx(async () => {
      const users = await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true, departmentId: true } });
      const byId = new Map(users.map((u) => [u.id, u]));
      const failures: { userId: string; message: string }[] = [];
      for (const id of ids) {
        const u = byId.get(id);
        if (!u) failures.push({ userId: id, message: 'user does not exist' });
        else if (u.status === 'INACTIVE') failures.push({ userId: id, message: 'user is inactive' });
        else if (u.departmentId === body.departmentId) failures.push({ userId: id, message: 'user is already in this department' });
      }
      if (failures.length) throw ApiError.businessRule('BR-190', 'Bulk department change refused: nothing was changed', { failures });
      for (const u of users) {
        await this.db.user.update({ where: { id: u.id }, data: { departmentId: body.departmentId } });
        await this.audit.record({
          action: AuditAction.USER_BULK_DEPARTMENT,
          entityType: 'user',
          entityId: u.id,
          reason: body.reason,
          before: { departmentId: u.departmentId },
          after: { departmentId: body.departmentId },
        });
      }
      return { changed: users.length };
    });
  }

  // ---- holdings sheet (SCR-109) ------------------------------------------------------------------------------------------

  async holdingsSheet(id: string, principal: Principal) {
    if (!principal.permissions.has(PeoplePerm.ASSETS_READ) || !principal.permissions.has(PeoplePerm.EMPLOYEES_READ)) {
      throw ApiError.forbidden('The holdings sheet needs employees.read and assets.read', { required: [PeoplePerm.EMPLOYEES_READ, PeoplePerm.ASSETS_READ] });
    }
    if (scopeFor(principal, PeoplePerm.ASSETS_READ) === 'OWN' && id !== principal.userId) throw ApiError.notFound('Employee');
    const row = await this.inScope(id, principal);
    const h = await this.holdings.openHoldings(id);
    return {
      generatedAt: this.clock.now().toISOString(),
      employee: { id: row.id, name: row.name, employeeCode: row.employeeCode, department: row.department?.name ?? null, status: row.status, leftAt: dateOnly(row.leftAt) },
      assets: h.assets.map((a) => ({ tag: a.tag, model: a.itemModel, serial: a.serial, assignedAt: a.assignedAt.slice(0, 10) })),
      seats: h.seats.map((s) => ({ product: s.product, assignedAt: s.assignedAt.slice(0, 10) })),
      loans: h.loans.map((l) => ({ tag: l.tag, model: l.itemModel, loanedAt: l.loanedAt.slice(0, 10), dueAt: l.dueAt })),
      signatures: ['HR', 'Employee'],
    };
  }

  /** The sheet as a PDF (pdfkit). Writes an export.pdf audit row. */
  async holdingsSheetPdf(id: string, principal: Principal): Promise<Buffer> {
    const s = await this.holdingsSheet(id, principal);
    await this.prisma.runInTx(() =>
      this.audit.record({ action: AuditAction.EXPORT_PDF, entityType: 'user', entityId: id, after: { report: 'holdings-sheet', rowCount: s.assets.length + s.seats.length + s.loans.length } }),
    );
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Holdings sheet ${s.employee.employeeCode}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(18).text('Holdings sheet');
      doc
        .moveDown(0.3)
        .fontSize(11)
        .text(`${s.employee.name} (${s.employee.employeeCode})${s.employee.department ? `, ${s.employee.department}` : ''}`);
      doc.text(`Status: ${s.employee.status}${s.employee.leftAt ? `, last working day ${s.employee.leftAt}` : ''}`);
      doc.text(`Printed: ${s.generatedAt}`);
      const section = (title: string, lines: string[]) => {
        doc.moveDown().fontSize(13).text(title);
        doc.fontSize(10);
        if (lines.length === 0) doc.text('None');
        for (const l of lines) doc.text(l);
      };
      section(
        'Assets',
        s.assets.map((a) => `${a.tag}   ${a.model}   serial ${a.serial ?? '-'}   since ${a.assignedAt}`),
      );
      section(
        'Software seats',
        s.seats.map((x) => `${x.product}   since ${x.assignedAt}`),
      );
      section(
        'Loans',
        s.loans.map((l) => `${l.tag}   ${l.model}   from ${l.loanedAt}${l.dueAt ? `   due ${l.dueAt}` : ''}`),
      );
      doc.moveDown(3);
      for (const who of s.signatures) {
        doc.text(`${who}: ______________________________   Date: ______________`);
        doc.moveDown(1.5);
      }
      doc.end();
    });
  }
}
