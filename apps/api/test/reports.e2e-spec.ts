import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { AssetReportsProvider } from '../src/reports/asset-reports.provider';
import { ReportDefinition } from '../src/reports/report.types';
import { ADMIN_PASSWORD, makeUser } from './auth-helpers';
import { ownerClient } from './helpers';
import { createRbacApp, freshRbacWorld, Person, person } from './rbac-helpers';

const REPORTS = '/reports';

describe('reports catalogue, preview and downloads', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let manager: Person;
  let operator: Person;
  let hr: Person;
  let finance: Person;
  let executive: Person;
  let employee: Person;
  let directReportId: string;
  let directReportName: string;
  let directReportTag: string;
  let outsideName: string;
  let categoryId: string;
  let freshRoleIds: () => Promise<Record<string, string>>;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    const roleIds = await freshRbacWorld(app);
    freshRoleIds = async () => roleIds;
    manager = await person(app, owner, roleIds, ['MANAGER'], 'Report Manager');
    operator = await person(app, owner, roleIds, ['IT_ASSET_MANAGER'], 'Report Asset Operator');
    hr = await person(app, owner, roleIds, ['HR'], 'Report HR Operator');
    finance = await person(app, owner, roleIds, ['FINANCE'], 'Report Finance Operator');
    executive = await person(app, owner, roleIds, ['SUPER_ADMIN'], 'Report Executive');
    employee = await person(app, owner, roleIds, ['EMPLOYEE'], 'Report Employee');
    const suffix = randomUUID().slice(0, 8);
    const direct = await makeUser(owner, roleIds, { roles: ['EMPLOYEE'], name: `=Team Member ${suffix}`, managerId: manager.user.id, password: ADMIN_PASSWORD });
    directReportId = direct.id;
    directReportName = direct.name;
    const prefix = suffix.slice(0, 6).toUpperCase();
    const category = await owner.category.create({ data: { name: `Report assets ${suffix}`, kind: 'ASSET', tagPrefix: prefix, usefulLifeMonths: 36 } });
    categoryId = category.id;
    const model = await owner.itemModel.create({ data: { categoryId, name: `Report model ${suffix}` } });
    const floor = await owner.location.create({ data: { type: 'FLOOR', name: `Reports floor ${suffix}`, path: `/reports-${suffix}` } });
    directReportTag = `OFT-${prefix}-00001`;
    await owner.asset.createMany({
      data: [
        { tag: directReportTag, serial: '=1+1', itemModelId: model.id, locationId: floor.id, purchaseCost: 57800 },
        { tag: `OFT-${prefix}-00002`, itemModelId: model.id, locationId: floor.id, purchaseCost: 200 },
      ],
    });
    const [assigned, outside] = await owner.asset.findMany({ where: { itemModelId: model.id }, orderBy: { tag: 'asc' } });
    await operator.c.post(`/assets/${assigned.id}/assign`, { userId: directReportId, conditionOut: 'GOOD' }).expect(201);
    await operator.c.post(`/assets/${outside.id}/assign`, { userId: employee.user.id, conditionOut: 'GOOD' }).expect(201);
    outsideName = employee.user.name;
  });

  afterAll(async () => {
    if (app) {
      await app.get(AuditService).flushDenied();
      await app.get(PrismaService).$disconnect();
      await app.close();
    }
    await owner?.$disconnect();
  });

  it('opens R23, R24 and R36 to the roles the SRS report table names (owner decision 2026-12-22)', async () => {
    const admin = await person(app, owner, await freshRoleIds(), ['ADMIN_STORE'], 'Report Admin Store');
    const ids = async (p: Person) => ((await p.c.get(REPORTS).expect(200)).body.data as ReportDefinition[]).map(({ id }) => id);
    const watched = ['purchase-spend', 'disposals', 'purchase-exceptions'];
    const only = (all: string[]) => all.filter((id) => watched.includes(id)).sort();
    expect(only(await ids(finance))).toEqual(['disposals', 'purchase-exceptions', 'purchase-spend']);
    expect(only(await ids(executive))).toEqual(['disposals', 'purchase-exceptions', 'purchase-spend']);
    expect(only(await ids(operator))).toEqual(['disposals', 'purchase-spend']);
    expect(only(await ids(admin))).toEqual(['purchase-exceptions', 'purchase-spend']);
    expect(only(await ids(hr))).toEqual([]);
    await operator.c.get(`${REPORTS}/purchase-spend/rows`).expect(200);
    await operator.c.get(`${REPORTS}/disposals/rows`).expect(200);
    await operator.c.get(`${REPORTS}/purchase-exceptions/rows`).expect(403);
    await admin.c.get(`${REPORTS}/purchase-exceptions/rows`).expect(200);
    await admin.c.get(`${REPORTS}/disposals/rows`).expect(403);
    await hr.c.get(`${REPORTS}/purchase-spend/rows`).expect(403);
  });

  it('catalogues only reports viewers are allowed to open', async () => {
    await request(app.getHttpServer()).get(`/api/v1${REPORTS}`).expect(401);
    await employee.c.get(REPORTS).expect(403);
    const catalogue = (await manager.c.get(REPORTS).expect(200)).body.data as ReportDefinition[];
    expect(catalogue.map(({ id }) => id).sort()).toEqual(['assets-by-holder', 'loans-overdue', 'team-equipment']);
    const financeCatalogue = (await finance.c.get(REPORTS).expect(200)).body.data as ReportDefinition[];
    expect(financeCatalogue.map(({ id }) => id)).toEqual(expect.arrayContaining(['book-value', 'disposals', 'purchase-spend', 'year-end-snapshot']));
    await manager.c.get(`${REPORTS}/book-value/rows`).expect(403);
    await operator.c.post(`${REPORTS}/book-value/export`, {}).expect(403);
    await operator.c.get(`${REPORTS}/unknown/rows`).expect(404);
  });

  it('opens every catalogue report for a Super Admin', async () => {
    const catalogue = (await executive.c.get(REPORTS).expect(200)).body.data as ReportDefinition[];
    expect(new Set(catalogue.map(({ code }) => code)).size).toBe(36);
    for (const report of catalogue.filter(({ format }) => format !== 'pdf')) {
      const query = report.id === 'year-end-snapshot' ? '&financialYear=2025-26' : '';
      const response = await executive.c.get(`${REPORTS}/${report.id}/rows?pageSize=1${query}`);
      expect({ id: report.id, status: response.status }).toEqual({ id: report.id, status: 200 });
      expect(response.body).toMatchObject({ data: expect.any(Array), columns: expect.any(Array), meta: { total: expect.any(Number) } });
    }
  });

  it('applies the same team scope and filters to previews and audited CSV', async () => {
    const url = `${REPORTS}/assets-by-holder`;
    const { body } = await manager.c.get(`${url}/rows?filter[categoryId]=${categoryId}&pageSize=1`).expect(200);
    expect(body).toMatchObject({ data: [{ holder: directReportName, tag: directReportTag }], meta: { total: 1, page: 1, pageSize: 1 } });
    expect(body.data).toHaveLength(1);
    expect((await manager.c.get(`${url}/rows?filter[categoryId]=${categoryId}&pageSize=1&page=2`).expect(200)).body.data).toEqual([]);
    const csv = await manager.c
      .post(`${url}/export`, { filters: { categoryId } })
      .expect('Content-Type', /text\/csv/)
      .expect(200);
    expect(csv.text).toMatch(/^\uFEFF/);
    expect(csv.text).toContain(`'${directReportName}`);
    expect(csv.text).toContain(directReportTag);
    expect(csv.text).not.toContain(outsideName);
    expect(await owner.auditLog.findMany({ where: { action: 'export.csv', actorId: manager.user.id }, select: { after: true } })).toEqual([
      { after: { entity: 'assets-by-holder', fileName: 'assets-by-holder.csv', filters: { categoryId }, rowCount: 1 } },
    ]);
  });

  it('limits HR to holder names and requires a selected person for a PDF', async () => {
    const url = `${REPORTS}/assets-by-holder`;
    const names = await hr.c.get(`${url}/rows?holderId=${directReportId}`).expect(200);
    expect(names.body).toMatchObject({ data: [{ holder: directReportName }], columns: [{ key: 'holder' }] });
    expect(names.body.data).toEqual([{ holder: directReportName }]);
    await hr.c.get(`${url}/rows?categoryId=${categoryId}`).expect(400);
    await hr.c.get(`${REPORTS}/holdings-sheet`).expect(400);
    await manager.c.get(`${REPORTS}/holdings-sheet?userId=${directReportId}`).expect(403);
    const pdf = await hr.c
      .get(`${REPORTS}/holdings-sheet?userId=${directReportId}`)
      .expect('Content-Type', /application\/pdf/)
      .expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await owner.auditLog.findFirst({ where: { action: 'export.pdf', actorId: hr.user.id }, select: { after: true } })).toMatchObject({
      after: { report: 'holdings-sheet', filters: { userId: directReportId }, rowCount: 1 },
    });
  });

  it('rejects malformed filters and exports over the row limit without logging a download', async () => {
    const url = `${REPORTS}/asset-register`;
    await operator.c.get(`${url}/rows?categoryId=${categoryId}&filter[categoryId]=${categoryId}`).expect(400);
    await operator.c.get(`${url}/rows?purchaseDateFrom=2025-02-29`).expect(400);
    await operator.c.get(`${url}/rows?pageSize=101`).expect(400);
    await operator.c.post(`${url}/export`, { filters: { unknown: 'value' } }).expect(400);
    const provider = jest.spyOn(app.get(AssetReportsProvider), 'load').mockResolvedValueOnce({ rows: [], total: 50_001 });
    try {
      await operator.c.post(`${url}/export`, { filters: { categoryId } }).expect(400);
      expect(provider).toHaveBeenCalledWith('asset-register', { categoryId }, expect.objectContaining({ userId: operator.user.id }), 'ALL', 50_001, 0);
    } finally {
      provider.mockRestore();
    }
    expect(await owner.auditLog.count({ where: { action: 'export.csv', actorId: operator.user.id } })).toBe(0);
  });

  it('records sensitive report reads', async () => {
    await operator.c.get(`${REPORTS}/asset-register/rows?categoryId=${categoryId}`).expect(200);
    expect(await owner.auditLog.findFirst({ where: { action: 'report.view.sensitive', actorId: operator.user.id }, orderBy: { sequence: 'desc' }, select: { after: true } })).toMatchObject({
      after: { report: 'asset-register', filters: { categoryId } },
    });
  });
});
