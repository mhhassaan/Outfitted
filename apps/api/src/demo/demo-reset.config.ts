import type { AppConfig } from '../config';

/** The owner and application connections must point at the same public schema. */
export function sameResetDatabase(databaseUrl: string, ownerUrl: string): boolean {
  const target = (value: string) => {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) return null;
    if ((url.searchParams.get('schema') ?? 'public') !== 'public' || url.searchParams.has('host')) return null;
    const host = url.hostname.replace(/-pooler(?=\.[\w.-]+\.neon\.(?:tech|build)$)/, '');
    return JSON.stringify([host, url.port || '5432', decodeURIComponent(url.pathname)]);
  };
  try {
    const app = target(databaseUrl);
    return app !== null && app === target(ownerUrl);
  } catch {
    return false;
  }
}

export function isDemoResetEnabled(config: AppConfig): boolean {
  return (
    config.nodeEnv === 'demo' &&
    config.demoMode &&
    config.enableDbReset &&
    !!config.databaseOwnerUrl &&
    sameResetDatabase(config.databaseUrl, config.databaseOwnerUrl) &&
    process.env.SEED_MODE !== 'none'
  );
}
