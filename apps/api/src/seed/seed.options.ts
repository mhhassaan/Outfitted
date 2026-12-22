export type SeedMode = 'none' | 'small' | 'full';

export interface SeedOptions {
  nodeEnv: 'development' | 'test' | 'production' | 'demo';
  mode: SeedMode;
  /** True when SEED_MODE was set by the caller. When false, the runner may follow the mode of an earlier partial run. */
  modeExplicit?: boolean;
  /** True when the shared demo password is set on the demo and generated users. */
  demoPasswords: boolean;
}

export class SeedConfigError extends Error {}

/**
 * Resolves SEED_MODE (SRS 4.9 "Modes", "Safety"): development and demo default to full, test to small, and
 * production has no default (unset fails). Demo passwords exist only in development, test and demo.
 */
export function resolveSeedOptions(env: NodeJS.ProcessEnv = process.env): SeedOptions {
  const nodeEnv = (env.NODE_ENV ?? 'development') as SeedOptions['nodeEnv'];
  if (!['development', 'test', 'production', 'demo'].includes(nodeEnv)) {
    throw new SeedConfigError(`NODE_ENV '${env.NODE_ENV}' is not development, test, demo or production`);
  }
  const raw = env.SEED_MODE?.trim().toLowerCase();
  if (raw && !['none', 'small', 'full'].includes(raw)) throw new SeedConfigError(`SEED_MODE must be none, small or full (got '${env.SEED_MODE}')`);
  let mode = raw as SeedMode | undefined;
  if (!mode) {
    if (nodeEnv === 'production') throw new SeedConfigError('SEED_MODE is required when NODE_ENV=production (use SEED_MODE=none)');
    mode = nodeEnv === 'test' ? 'small' : 'full';
  }
  if (nodeEnv === 'production' && mode !== 'none') {
    throw new SeedConfigError(`Refusing SEED_MODE=${mode} in production: demo users and the shared demo password are never created there (use SEED_MODE=none)`);
  }
  return { nodeEnv, mode, modeExplicit: !!raw, demoPasswords: mode !== 'none' && nodeEnv !== 'production' };
}

/** Last line of defence: no demo password is ever hashed into a production database. */
export function assertDemoPasswordAllowed(nodeEnv: string): void {
  if (nodeEnv === 'production') throw new SeedConfigError('The shared demo password cannot be used when NODE_ENV=production');
}
