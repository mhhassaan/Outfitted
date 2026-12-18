import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { RequestContext } from '../src/common/request-context.service';
import { SettingsService } from '../src/settings/settings.service';
import { catalogue, floorAndDesks } from './people-fixtures';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';
import { ownerClient } from './helpers';

export interface World {
  app: INestApplication;
  owner: PrismaClient;
  roles: Record<string, string>;
  ceo: Person;
  fin: Person;
  cto: Person;
  lead: Person;
  emp: Person;
  it: Person;
  store: Person;
  sa: Person;
  hr: Person;
  other: Person;
  cat: Awaited<ReturnType<typeof catalogue>>;
  types: Record<string, string>;
  ruleId: string;
  deptId: string;
}

/** Runs `fn` as a system actor, outside any HTTP request (settings writes of the world setup). */
export async function asSystem<T>(app: INestApplication, fn: () => Promise<T>): Promise<T> {
  const cls = app.get(ClsService);
  const ctx = app.get(RequestContext);
  return cls.run(async () => {
    ctx.setActor({ type: 'IMPORT', id: null, name: 'test', jobName: 'test' });
    return fn();
  });
}

export async function setSetting(app: INestApplication, key: string, value: unknown): Promise<void> {
  await asSystem(app, () => app.get(SettingsService).set({ key, value, reason: 'Test setup of a setting', actorId: null }));
}

/**
 * The fixed cast of the request tests: an employee whose manager is the team lead, the Finance head (who is also the
 * fallback approver), the CEO (Super Admin), the CTO, IT, the store keeper, a System Admin and HR. Request types and the
 * default rule "Item or seat request" (one LINE_MANAGER step) exist; positions are set in the settings.
 */
export async function buildWorld(): Promise<World> {
  const { app } = await createRbacApp();
  const owner = ownerClient();
  const roles = await freshRbacWorld(app);
  const dept = await owner.department.create({ data: { code: 'ENG', name: 'Engineering' } });
  await floorAndDesks(owner, 'Floor R', 2);
  const cat = await catalogue(owner);
  const ceo = await person(app, owner, roles, ['SUPER_ADMIN', 'MANAGER', 'EMPLOYEE'], 'Chief Executive');
  const fin = await person(app, owner, roles, ['FINANCE', 'MANAGER'], 'Finance Head');
  const cto = await person(app, owner, roles, ['MANAGER', 'EMPLOYEE'], 'Chief Technology Officer');
  const lead = await person(app, owner, roles, ['MANAGER', 'EMPLOYEE'], 'Team Lead');
  const emp = await person(app, owner, roles, ['EMPLOYEE'], 'Product Developer');
  const it = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'IT Support');
  const store = await person(app, owner, roles, ['ADMIN_STORE'], 'Store Keeper');
  const sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'System Administrator');
  const hr = await person(app, owner, roles, ['HR'], 'HR Officer');
  const other = await person(app, owner, roles, ['EMPLOYEE'], 'Other Employee');
  await owner.user.update({ where: { id: emp.user.id }, data: { managerId: lead.user.id, departmentId: dept.id } });
  await owner.user.update({ where: { id: lead.user.id }, data: { managerId: cto.user.id, departmentId: dept.id } });
  await owner.user.update({ where: { id: cto.user.id }, data: { departmentId: dept.id } });
  await owner.department.update({ where: { id: dept.id }, data: { headId: cto.user.id } });
  await setSetting(app, 'approver.ceo', ceo.user.id);
  await setSetting(app, 'approver.cto', cto.user.id);
  await setSetting(app, 'approver.financeHead', fin.user.id);
  await setSetting(app, 'approver.fallback', fin.user.id);

  const mk = async (code: string, name: string, kind: Parameters<PrismaClient['requestType']['create']>[0]['data']['kind'], requiresApproval = true) =>
    (await owner.requestType.create({ data: { code, name, kind, requiresApproval } })).id;
  const types: Record<string, string> = {
    NEW_ITEM: await mk('NEW_ITEM', 'New item', 'NEW_ITEM'),
    REPLACEMENT: await mk('REPLACEMENT', 'Replacement', 'REPLACEMENT'),
    RETURN: await mk('RETURN', 'Return', 'RETURN', false),
    CONSUMABLE: await mk('CONSUMABLE', 'Consumable', 'CONSUMABLE'),
    SOFTWARE: await mk('SOFTWARE', 'Software or license', 'LICENSE'),
    TRANSFER: await mk('TRANSFER', 'Transfer', 'TRANSFER'),
  };
  const rule = await owner.approvalRule.create({
    data: { name: 'Item or seat request', subject: 'REQUEST', priority: 100, approvalRuleStepsByRule: { create: [{ stepOrder: 1, approverType: 'LINE_MANAGER' }] } },
  });
  return { app, owner, roles, ceo, fin, cto, lead, emp, it, store, sa, hr, other, cat, types, ruleId: rule.id, deptId: dept.id };
}
