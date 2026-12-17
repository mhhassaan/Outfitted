import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers';

/**
 * T-62 (role script part): on a fresh database the role script creates ims_owner, ims_app and ims_retention;
 * ims_app is refused UPDATE and DELETE on the audit tables and UPDATE on audit_chain_head; ims_retention purges
 * only after an anchor; the reset as owner empties the audit log and restarts the chain; the reset and the demo
 * seed are refused in production. All of it is checked by scripts/db/verify-integrity.sh (227 assertions) on a
 * throwaway database `ims_verify`, so this wraps that script. It needs a superuser connection
 * (VERIFY_ADMIN_URL, default postgresql://postgres@localhost:5432/postgres) and skips when there is none.
 */
const ADMIN = process.env.VERIFY_ADMIN_URL ?? 'postgresql://postgres@localhost:5432/postgres';

function adminReachable(): boolean {
  const r = spawnSync('psql', [ADMIN, '-X', '-qtAc', 'SELECT 1'], { encoding: 'utf8' });
  return r.status === 0;
}

const maybe = adminReachable() ? describe : describe.skip;

maybe('role script and integrity layer (scripts/db/verify-integrity.sh)', () => {
  afterAll(() => {
    // The script re-syncs the passwords of the three roles to throwaway values: put those of the environment back.
    try {
      execFileSync('bash', [join(REPO_ROOT, 'scripts/db/bootstrap-roles.sh')], { env: { ...process.env, NODE_ENV: 'development' }, stdio: 'pipe' });
    } catch (e) {
      console.warn(`could not restore role passwords: ${String(e)}`);
    }
  });

  it('passes every check (roles, grants, append-only audit tables, chain guard, retention, reset)', () => {
    const r = spawnSync('bash', [join(REPO_ROOT, 'scripts/db/verify-integrity.sh')], { cwd: REPO_ROOT, encoding: 'utf8', env: { ...process.env, VERIFY_ADMIN_URL: ADMIN } });
    const out = `${r.stdout}\n${r.stderr}`;
    expect(out).toMatch(/passed: \d+\s+failed: 0/);
    expect(out).toContain('ims_app owns no table');
    expect(out).toMatch(/ok\s+reset refuses ims\.environment=production/);
    expect(r.status).toBe(0);
  }, 120_000);
});
