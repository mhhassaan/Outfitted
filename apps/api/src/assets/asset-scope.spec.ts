import { assetScopeWhere, canManageCategory } from './asset-scope';
import { AssetPerm, canReadCost } from './asset-permissions';

describe('asset scope (FR-AST-014)', () => {
  it('ALL adds no condition', () => {
    expect(assetScopeWhere('ALL', 'u1')).toEqual({});
  });
  it('OWN is the caller as holder or as the open assignee, nothing else', () => {
    const w = assetScopeWhere('OWN', 'u1');
    expect(JSON.stringify(w)).toContain('"currentHolderId":"u1"');
    expect(JSON.stringify(w)).not.toContain('managerId');
  });
  it('TEAM adds the direct reports', () => {
    const w = JSON.stringify(assetScopeWhere('TEAM', 'm1'));
    expect(w).toContain('"currentHolderId":"m1"');
    expect(w).toContain('"managerId":"m1"');
  });
});

describe('category domain limit (FR-AST-004)', () => {
  it('opens a category with no managing role to every holder', () => {
    expect(canManageCategory({ roleCodes: ['ADMIN_STORE'] }, null)).toBe(true);
    expect(canManageCategory({}, null)).toBe(true);
  });
  it('limits a managed category to the role and to system administrators', () => {
    expect(canManageCategory({ roleCodes: ['IT_ASSET_MANAGER'] }, 'IT_ASSET_MANAGER')).toBe(true);
    expect(canManageCategory({ roleCodes: ['ADMIN_STORE'] }, 'IT_ASSET_MANAGER')).toBe(false);
    expect(canManageCategory({ roleCodes: ['SYSTEM_ADMIN'] }, 'IT_ASSET_MANAGER')).toBe(true);
    expect(canManageCategory({}, 'IT_ASSET_MANAGER')).toBe(false);
  });
});

describe('cost visibility (FR-AST-011)', () => {
  it('needs assets.cost.read or reports.finance', () => {
    expect(canReadCost(new Set([AssetPerm.READ]))).toBe(false);
    expect(canReadCost(new Set([AssetPerm.COST_READ]))).toBe(true);
    expect(canReadCost(new Set([AssetPerm.REPORTS_FINANCE]))).toBe(true);
  });
});
