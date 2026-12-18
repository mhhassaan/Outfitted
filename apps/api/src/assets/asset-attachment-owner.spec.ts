import { AssetAttachmentOwner } from './asset-attachment-owner';

type Handler = { ownerType: string; canRead: (p: never, id: string) => Promise<boolean>; canWrite: (p: never, id: string) => Promise<boolean> };

function setup(found: boolean) {
  const registered: Handler[] = [];
  const findFirst = jest.fn().mockResolvedValue(found ? { id: 'a' } : null);
  const owner = new AssetAttachmentOwner({ register: (h: Handler) => registered.push(h) } as never, { client: { asset: { findFirst } } } as never);
  owner.onModuleInit();
  return { handler: registered[0], findFirst };
}
const principal = (perms: string[], scope: 'OWN' | 'TEAM' | 'ALL' = 'ALL') => ({ userId: 'u1', permissions: new Set(perms), scopes: new Map(perms.map((p) => [p, scope])) }) as never;

describe('asset attachment owner (SCR-16f)', () => {
  it('registers type ASSET', () => {
    expect(setup(true).handler.ownerType).toBe('ASSET');
  });
  it('reads only inside the assets.read scope and denies without the permission', async () => {
    const { handler, findFirst } = setup(true);
    expect(await handler.canRead(principal(['assets.read']), 'a')).toBe(true);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(await handler.canRead(principal([]), 'a')).toBe(false);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(await setup(false).handler.canRead(principal(['assets.read'], 'OWN'), 'a')).toBe(false);
  });
  it('writes only with assets.update', async () => {
    const { handler } = setup(true);
    expect(await handler.canWrite(principal(['assets.read']), 'a')).toBe(false);
    expect(await handler.canWrite(principal(['assets.read', 'assets.update']), 'a')).toBe(true);
  });
});
