import { PrismaClient } from '@prisma/client';

let n = 0;
const uniq = () => `${Date.now().toString(36)}${(++n).toString(36)}`;

export async function floorAndDesks(owner: PrismaClient, name: string, desks: number) {
  const floor = await owner.location.create({ data: { type: 'FLOOR', name, path: `/${name}-${uniq()}` } });
  const out: string[] = [];
  for (let i = 1; i <= desks; i++) {
    const d = await owner.location.create({ data: { type: 'DESK', name: `${name} desk ${i}`, parentId: floor.id, path: `${floor.path}/d${i}` } });
    out.push(d.id);
  }
  return { floorId: floor.id, deskIds: out };
}

export async function requestTypes(owner: PrismaClient) {
  await owner.requestType.createMany({
    data: [
      { code: 'RETURN', name: 'Return', kind: 'RETURN', requiresApproval: false },
      { code: 'JOINER_KIT', name: 'Joiner kit', kind: 'NEW_ITEM', requiresApproval: false },
      { code: 'NEW_ITEM', name: 'New item', kind: 'NEW_ITEM', requiresApproval: true },
    ],
  });
}

export async function catalogue(owner: PrismaClient) {
  const laptopCat = await owner.category.create({ data: { name: 'Laptop', kind: 'ASSET', tagPrefix: 'LAP' } });
  const deskCat = await owner.category.create({ data: { name: 'Monitor', kind: 'ASSET', tagPrefix: 'MON', isDeskBound: true } });
  const licCat = await owner.category.create({ data: { name: 'Software', kind: 'LICENSE' } });
  const laptop = await owner.itemModel.create({ data: { categoryId: laptopCat.id, name: 'ThinkPad T14', manufacturer: 'Lenovo', defaultUnitCost: '250000.00' } });
  const monitor = await owner.itemModel.create({ data: { categoryId: deskCat.id, name: 'U2723', manufacturer: 'Dell', defaultUnitCost: '60000.00' } });
  const headset = await owner.itemModel.create({ data: { categoryId: laptopCat.id, name: 'Headset H390', manufacturer: 'Logitech', defaultUnitCost: '9000.00' } });
  const claude = await owner.softwareLicense.create({
    data: { name: 'Claude Code', categoryId: licCat.id, seatsBought: 20, costPerSeat: '5000.00', startDate: new Date('2026-01-01') },
  });
  return { laptop, monitor, headset, claude, licCat };
}

export async function giveAsset(owner: PrismaClient, o: { tag: string; modelId: string; userId: string; byId: string; status?: 'ASSIGNED' | 'IN_REPAIR' }) {
  const asset = await owner.asset.create({ data: { tag: o.tag, itemModelId: o.modelId, status: o.status ?? 'ASSIGNED', currentHolderId: o.userId, serial: `SN-${o.tag}` } });
  const a = await owner.assignment.create({ data: { assetId: asset.id, userId: o.userId, assignedById: o.byId, conditionOut: 'GOOD' } });
  return { asset, assignment: a };
}

export async function giveSeat(owner: PrismaClient, licenseId: string, userId: string, byId: string) {
  const seat = await owner.licenseSeat.create({ data: { licenseId, userId, assignedById: byId, accessGrantedAt: new Date() } });
  await owner.softwareLicense.update({ where: { id: licenseId }, data: { seatsAssigned: { increment: 1 } } });
  return seat;
}
