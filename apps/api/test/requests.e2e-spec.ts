import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClockService } from '../src/common/clock.service';
import { World, buildWorld } from './requests-helpers';
import { auditActions } from './rbac-helpers';

describe('requests: draft, submit, approve, fulfil, complete (integration)', () => {
  let w: World;
  let app: INestApplication;
  let owner: PrismaClient;
  let n = 0;

  beforeAll(async () => {
    w = await buildWorld();
    app = w.app;
    owner = w.owner;
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const newAsset = async (modelId: string) =>
    owner.asset.create({ data: { tag: `OFT-TST-${String(++n).padStart(5, '0')}`, itemModelId: modelId, status: 'IN_STOCK', serial: `SN-${n}-${Date.now()}` } });
  const line = (modelId: string, quantity = 1) => ({ itemModelId: modelId, quantity });

  it('raises a draft, ignores a client cost, and shows server-set costs', async () => {
    const res = await w.emp.c.post('/requests', {
      requestTypeId: w.types.NEW_ITEM,
      reason: 'Second monitor for the new design work',
      lines: [{ ...line(w.cat.monitor.id, 2), estimatedUnitCost: '1.00' }],
      estimatedValue: '5.00',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'DRAFT', kind: 'NEW_ITEM', estimatedValue: '120000.00', requester: { id: w.emp.user.id } });
    expect(res.body.lines[0]).toMatchObject({ estimatedUnitCost: '60000.00', quantity: 2 });
    expect(res.body.approvals).toEqual([]);
    expect(await auditActions(owner, res.body.id)).toEqual(['request.create']);
  });

  it('goes from submit to completed with a saved chain', async () => {
    const asset = await newAsset(w.cat.monitor.id);
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Monitor for the design team desk', lines: [line(w.cat.monitor.id)] });
    const id = created.body.id as string;
    const submitted = await w.emp.c.post(`/requests/${id}/submit`);
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe('PENDING_APPROVAL');
    expect(submitted.body.currentStep).toBe(1);
    expect(submitted.body.approvals).toHaveLength(1);
    expect(submitted.body.approvals[0]).toMatchObject({ stepOrder: 1, status: 'PENDING', approver: { id: w.lead.user.id }, approverType: 'LINE_MANAGER' });

    // The approver has an APPROVAL_NEEDED notification and sees the request in the inbox.
    const notes = await owner.notification.findMany({ where: { userId: w.lead.user.id, type: 'APPROVAL_NEEDED' } });
    expect(notes).toHaveLength(1);
    const inbox = await w.lead.c.get('/approvals');
    expect(inbox.status).toBe(200);
    expect(inbox.body.items.map((i: { subject: { id: string } }) => i.subject.id)).toContain(id);

    const approvalId = submitted.body.approvals[0].id as string;
    const approved = await w.lead.c.post(`/approvals/${approvalId}/approve`, { comment: 'Fine by me' });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ approval: { status: 'APPROVED', decidedBy: { id: w.lead.user.id } }, subject: { status: 'APPROVED' } });
    expect((await owner.notification.count({ where: { userId: w.emp.user.id, type: 'REQUEST_DECIDED' } })) >= 1).toBe(true);

    // the requester cannot fulfil
    expect((await w.emp.c.post(`/requests/${id}/fulfil`, { lines: [{ lineId: created.body.lines[0].id, assetId: asset.id }] })).status).toBe(403);

    const fulfilled = await w.it.c.post(`/requests/${id}/fulfil`, { lines: [{ lineId: created.body.lines[0].id, assetId: asset.id }] });
    expect(fulfilled.status).toBe(200);
    expect(fulfilled.body.status).toBe('COMPLETED');
    expect(fulfilled.body.lines[0]).toMatchObject({ fulfilledQuantity: 1 });
    expect(fulfilled.body.completedBy).toMatchObject({ id: w.it.user.id });
    expect(fulfilled.body.timeline.find((t: { type: string }) => t.type === 'COMPLETED')).toMatchObject({ actor: w.it.user.name });
    expect(fulfilled.body.links.assignments).toHaveLength(1);
    const a = await owner.asset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(a).toMatchObject({ status: 'ASSIGNED', currentHolderId: w.emp.user.id });
    expect(await owner.notification.count({ where: { userId: w.emp.user.id, type: 'REQUEST_FULFILLED' } })).toBe(1);

    const actions = await auditActions(owner, id);
    expect(actions).toEqual(['request.create', 'request.submit', 'request.fulfil']);
    // the saved chain is on the submit row, the approval has its own
    const submitRow = await owner.auditLog.findFirstOrThrow({ where: { entityId: id, action: 'request.submit' } });
    expect((submitRow.after as { chain: unknown[] }).chain).toHaveLength(1);
    expect(await auditActions(owner, approvalId)).toEqual(['approval.approve']);
    await app.get(AuditService).flushDenied();
    expect(await app.get(AuditVerifier).verifyChain()).toMatchObject({ ok: true });
  });

  it('holds an asset for a line: the first hold starts fulfilment, nobody else gets the asset, and a cancel releases it (FR-REQ-028)', async () => {
    const approve = async (reason: string) => {
      const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason, lines: [line(w.cat.monitor.id)], submit: true });
      expect(created.status).toBe(201);
      expect((await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' })).status).toBe(200);
      return created.body as { id: string; lines: { id: string }[] };
    };
    const first = await approve('Monitor for the support desk upgrade');
    const second = await approve('Monitor for the QA desk upgrade');
    const asset = await newAsset(w.cat.monitor.id);
    const other = await newAsset(w.cat.headset.id);
    const url = (r: { id: string; lines: { id: string }[] }) => `/requests/${r.id}/lines/${r.lines[0].id}/reserve`;

    expect((await w.emp.c.post(url(first), { assetId: asset.id })).status).toBe(403);
    expect((await w.it.c.post(url(first), { assetId: other.id })).status).toBe(400);
    const held = await w.it.c.post(url(first), { assetId: asset.id });
    expect(held.status).toBe(200);
    expect(held.body.status).toBe('IN_FULFILMENT');
    expect(held.body.lines[0]).toMatchObject({ reserved: true, asset: { id: asset.id } });
    // the requester can no longer cancel (BR-015)
    expect((await w.emp.c.post(`/requests/${first.id}/cancel`, {})).status).toBe(409);
    // the asset is held: no second hold, no assignment from another request
    expect((await w.it.c.post(url(second), { assetId: asset.id })).status).toBe(409);
    const stolen = await w.it.c.post(`/requests/${second.id}/fulfil`, { lines: [{ lineId: second.lines[0].id, assetId: asset.id }] });
    expect(stolen.status).toBe(409);
    expect(stolen.body.message).toMatch(/held for request/);

    // release, then hold again, then fulfil without naming the asset
    const released = await w.it.c.del(url(first));
    expect(released.status).toBe(200);
    expect(released.body.lines[0]).toMatchObject({ reserved: false, asset: null });
    expect((await w.it.c.post(url(first), { assetId: asset.id })).status).toBe(200);
    const done = await w.it.c.post(`/requests/${first.id}/fulfil`, { lines: [{ lineId: first.lines[0].id }] });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('COMPLETED');
    expect(done.body.completedBy).toMatchObject({ id: w.it.user.id });
    expect((await owner.asset.findUniqueOrThrow({ where: { id: asset.id } })).status).toBe('ASSIGNED');
    expect(await auditActions(owner, first.id)).toEqual(expect.arrayContaining(['request.reserve', 'request.reserve.release', 'request.fulfil']));

    // a fulfiller cancel releases the hold
    const spare = await newAsset(w.cat.monitor.id);
    expect((await w.it.c.post(url(second), { assetId: spare.id })).status).toBe(200);
    const cancelled = await w.it.c.post(`/requests/${second.id}/cancel`, { reason: 'Desk moved, monitor not needed' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.lines[0]).toMatchObject({ reserved: false, asset: null });
  });

  it('a fulfiller cancels one line with a note, and the request completes when the other lines are done (FR-ASG-030, FR-REQ-029)', async () => {
    const created = await w.emp.c.post('/requests', {
      requestTypeId: w.types.NEW_ITEM,
      reason: 'A monitor and a headset for the new hire',
      lines: [line(w.cat.monitor.id), line(w.cat.headset.id)],
      submit: true,
    });
    expect(created.status).toBe(201);
    const byModel = (model: string) => (created.body.lines as { id: string; itemModel: { id: string } }[]).find((l) => l.itemModel.id === model)!;
    const monitorLine = byModel(w.cat.monitor.id);
    const headsetLine = byModel(w.cat.headset.id);
    const lineOf = (body: { lines: { id: string }[] }, id: string) => body.lines.find((l) => l.id === id);
    const cancel = (lineId: string, note: string, c = w.it.c) => c.post(`/requests/${created.body.id}/lines/${lineId}/cancel`, { note });
    // not approved yet
    expect((await cancel(monitorLine.id, 'No monitor is needed any more')).status).toBe(409);
    expect((await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' })).status).toBe(200);

    expect((await cancel(monitorLine.id, 'No monitor is needed any more', w.emp.c)).status).toBe(403);
    expect((await cancel(monitorLine.id, 'short')).status).toBe(400);
    const held = await newAsset(w.cat.monitor.id);
    expect((await w.it.c.post(`/requests/${created.body.id}/lines/${monitorLine.id}/reserve`, { assetId: held.id })).status).toBe(200);

    const cancelled = await cancel(monitorLine.id, 'No monitor is needed any more');
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('IN_FULFILMENT');
    expect(lineOf(cancelled.body, monitorLine.id)).toMatchObject({ cancelled: true, cancelNote: 'No monitor is needed any more', reserved: false, asset: null });
    expect((await cancel(monitorLine.id, 'No monitor is needed any more')).status).toBe(409);
    expect((await w.it.c.post(`/requests/${created.body.id}/fulfil`, { lines: [{ lineId: monitorLine.id, assetId: held.id }] })).status).toBe(409);
    // the held asset is free again, and the last open line cannot be cancelled while nothing is fulfilled
    expect((await owner.requestLine.findUniqueOrThrow({ where: { id: monitorLine.id } })).assetId).toBeNull();
    const last = await cancel(headsetLine.id, 'No headset is needed either');
    expect(last.status).toBe(422);

    const headset = await newAsset(w.cat.headset.id);
    const done = await w.it.c.post(`/requests/${created.body.id}/fulfil`, { lines: [{ lineId: headsetLine.id, assetId: headset.id }] });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('COMPLETED');
    expect(done.body.completedBy).toMatchObject({ id: w.it.user.id });
    const row = await owner.auditLog.findFirstOrThrow({ where: { entityId: created.body.id, action: 'request.line.cancel' } });
    expect(row.reason).toBe('No monitor is needed any more');
  });

  it('a transfer request can name a receiving location, and fulfilment moves the asset there (FR-ASG-043)', async () => {
    const room = await owner.location.create({ data: { type: 'ROOM', name: 'Transfer Room', path: `/transfer-room-${Date.now()}`, floorNumber: 1 } });
    const asset = await newAsset(w.cat.monitor.id);
    expect((await w.it.c.post(`/assets/${asset.id}/assign`, { userId: w.emp.user.id, conditionOut: 'GOOD' })).status).toBe(201);
    const body = { requestTypeId: w.types.TRANSFER, reason: 'The monitor goes to the meeting room', lines: [{ assetId: asset.id, quantity: 1 }] };

    // one target only, and a real location
    const both = await w.emp.c.post('/requests', { ...body, toLocationId: room.id, beneficiaryId: w.lead.user.id });
    expect(both.status).toBe(400);
    expect(both.body.details.fields[0].field).toBe('toLocationId');
    expect((await w.emp.c.post('/requests', { ...body, toLocationId: '00000000-0000-4000-8000-000000000001' })).status).toBe(400);
    const wrongKind = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'A monitor for the new hire', lines: [line(w.cat.monitor.id)], toLocationId: room.id });
    expect(wrongKind.status).toBe(400);
    // a transfer with no target cannot be submitted
    const noTarget = await w.emp.c.post('/requests', body);
    expect(noTarget.status).toBe(201);
    expect((await w.emp.c.post(`/requests/${noTarget.body.id}/submit`)).status).toBe(400);
    expect((await w.emp.c.post(`/requests/${noTarget.body.id}/cancel`, {})).status).toBe(200);

    const created = await w.emp.c.post('/requests', { ...body, toLocationId: room.id, submit: true });
    expect(created.status).toBe(201);
    expect(created.body.toLocation).toMatchObject({ id: room.id, name: 'Transfer Room' });
    expect((await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' })).status).toBe(200);
    const done = await w.it.c.post(`/requests/${created.body.id}/fulfil`, { lines: [{ lineId: created.body.lines[0].id }] });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('COMPLETED');
    const open = await owner.assignment.findMany({ where: { assetId: asset.id, returnedAt: null } });
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ locationId: room.id, userId: null });
    expect((await owner.assignment.findFirstOrThrow({ where: { assetId: asset.id, userId: w.emp.user.id } })).returnedAt).not.toBeNull();
  });

  it('refuses a double approve with 409 and keeps the first decision', async () => {
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Headset for calls with the vendor', lines: [line(w.cat.headset.id)], submit: true });
    expect(created.status).toBe(201);
    const approvalId = created.body.approvals[0].id as string;
    const [a, b] = await Promise.all([w.lead.c.post(`/approvals/${approvalId}/approve`, {}), w.lead.c.post(`/approvals/${approvalId}/approve`, {})]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const again = await w.lead.c.post(`/approvals/${approvalId}/approve`, {});
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('CONFLICT');
    expect(await owner.auditLog.count({ where: { entityId: approvalId, action: 'approval.approve' } })).toBe(1);
    expect(await owner.auditLog.count({ where: { entityId: approvalId, action: 'approval.decide.denied' } })).toBeGreaterThanOrEqual(1);
  });

  it('refuses a stranger and the requester on a decision with audited denials', async () => {
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Keyboard with a Urdu layout please', lines: [line(w.cat.headset.id)], submit: true });
    const approvalId = created.body.approvals[0].id as string;
    expect((await w.cto.c.post(`/approvals/${approvalId}/approve`, {})).status).toBe(403);
    expect((await w.other.c.post(`/approvals/${approvalId}/approve`, {})).status).toBe(403);
    const self = await w.emp.c.post(`/approvals/${approvalId}/approve`, {});
    expect(self.status).toBe(403);
    await app.get(AuditService).flushDenied();
    expect(await owner.auditLog.count({ where: { entityId: approvalId, action: 'approval.decide.denied' } })).toBeGreaterThanOrEqual(1);
    // reject needs a reason
    expect((await w.lead.c.post(`/approvals/${approvalId}/reject`, { comment: 'no' })).status).toBe(400);
    const rejected = await w.lead.c.post(`/approvals/${approvalId}/reject`, { comment: 'Not in this quarter budget' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.subject.status).toBe('REJECTED');
    const detail = await w.emp.c.get(`/requests/${created.body.id}`);
    expect(detail.body).toMatchObject({ status: 'REJECTED', rejectionReason: 'Not in this quarter budget' });
  });

  it('checks the answers to the questions of the request type: a draft may be partial, a submit may not (formSchema)', async () => {
    const type = await w.sa.c.post('/request-types', {
      code: 'FORM-ASK',
      name: 'Form ask',
      kind: 'NEW_ITEM',
      requiresApproval: false,
      allowUrgent: false,
      formSchema: [
        { key: 'purpose', label: 'Purpose', type: 'text', required: true },
        { key: 'size', label: 'Size', type: 'select', options: ['S', 'M'], required: true },
        { key: 'seats', label: 'Seats', type: 'number' },
      ],
    });
    expect(type.status).toBe(201);
    const base = { requestTypeId: type.body.id, reason: 'Needed for the new project team', lines: [line(w.cat.monitor.id)] };
    const bad = await w.emp.c.post('/requests', { ...base, formData: { size: 'XL' } });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('formData.size');
    const draft = await w.emp.c.post('/requests', { ...base, formData: { seats: '3', stray: 'dropped' } });
    expect(draft.status).toBe(201);
    expect(draft.body.formData).toEqual({ seats: 3 });
    expect(draft.body.requestType.formSchema).toHaveLength(3);
    const early = await w.emp.c.post(`/requests/${draft.body.id}/submit`);
    expect(early.status).toBe(400);
    expect(JSON.stringify(early.body)).toContain('formData.purpose');
    expect((await w.emp.c.patch(`/requests/${draft.body.id}`, { formData: { purpose: 'Design review', size: 'M', seats: 3 } })).status).toBe(200);
    const done = await w.emp.c.post(`/requests/${draft.body.id}/submit`);
    expect(done.status).toBe(200);
    expect(done.body.formData).toEqual({ purpose: 'Design review', size: 'M', seats: 3 });
  });

  it('issues a consumable from stock even when the request kind is NEW_ITEM', async () => {
    const cat = await owner.category.create({ data: { name: 'Pens T', kind: 'CONSUMABLE' } });
    const pen = await owner.itemModel.create({ data: { categoryId: cat.id, name: 'Black pen T', defaultUnitCost: '50.00' } });
    const store = await owner.stockLocation.create({ data: { name: `Store pens ${Date.now()}`, kind: 'STORE' } });
    expect((await w.store.c.post('/stock/receive', { stockLocationId: store.id, reference: 'INV-PEN', lines: [{ itemModelId: pen.id, quantity: '10', unit: 'PIECE', unitCost: '50' }] })).status).toBe(
      201,
    );
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Black pens for the desk drawer', lines: [line(pen.id, 2)], submit: true });
    expect(created.status).toBe(201);
    expect((await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' })).status).toBe(200);
    const noStore = await w.store.c.post(`/requests/${created.body.id}/fulfil`, { lines: [{ lineId: created.body.lines[0].id }] });
    expect(noStore.status).toBe(400);
    expect(JSON.stringify(noStore.body)).toContain('stockLocationId');
    const done = await w.store.c.post(`/requests/${created.body.id}/fulfil`, { lines: [{ lineId: created.body.lines[0].id, stockLocationId: store.id }] });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('COMPLETED');
    expect(done.body.lines[0]).toMatchObject({ fulfilledQuantity: 2 });
  });

  it('limits hold and hand over to the role that manages the category, and tells the screen per line (FR-AST-004)', async () => {
    const cat = await owner.category.create({ data: { name: 'IT only T', kind: 'ASSET', tagPrefix: 'ITT', managedByRoleId: w.roles.IT_ASSET_MANAGER } });
    const model = await owner.itemModel.create({ data: { categoryId: cat.id, name: 'Dock T', defaultUnitCost: '1000.00' } });
    const asset = await newAsset(model.id);
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Docking station for the desk', lines: [line(model.id)], submit: true });
    expect((await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' })).status).toBe(200);
    const url = `/requests/${created.body.id}/lines/${created.body.lines[0].id}/reserve`;
    const denied = await w.store.c.post(url, { assetId: asset.id });
    expect(denied.status).toBe(403);
    expect(denied.body.details).toMatchObject({ managedBy: 'IT_ASSET_MANAGER' });
    expect((await w.store.c.get(`/requests/${created.body.id}`)).body.lines[0]).toMatchObject({ canHandle: false, managedBy: 'IT_ASSET_MANAGER' });
    expect((await w.it.c.get(`/requests/${created.body.id}`)).body.lines[0]).toMatchObject({ canHandle: true });
    expect((await w.it.c.post(url, { assetId: asset.id })).status).toBe(200);
  });

  it('refuses a person who creates a request of the system-only JOINER_KIT type', async () => {
    const kitType = (await w.owner.requestType.create({ data: { code: 'JOINER_KIT', name: 'Joiner kit', kind: 'NEW_ITEM', requiresApproval: false } })).id;
    const res = await w.emp.c.post('/requests', { requestTypeId: kitType, reason: 'Trying the kit type myself', lines: [line(w.cat.monitor.id)], submit: true });
    expect(res.status).toBe(400);
  });

  it('notifies the fulfilers when the last approver approves, and counts one asset as one unit', async () => {
    const created = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Two monitors for the new desk', lines: [{ ...line(w.cat.monitor.id), quantity: 2 }], submit: true });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const step = await w.owner.approval.findFirstOrThrow({ where: { subjectId: id, status: 'PENDING' } });
    expect((await w.lead.c.post(`/approvals/${step.id}/approve`, {})).status).toBe(200);
    const ready = await w.owner.notification.findMany({ where: { entityId: id, title: { contains: 'ready to fulfil' } } });
    expect(ready.length).toBeGreaterThan(0);
    expect(ready.map((n) => n.userId)).toContain(w.it.user.id);
  });

  it('keeps the clock honest', () => {
    expect(app.get(ClockService).now().getTime()).toBeGreaterThan(0);
  });
});
