import { PasswordService } from '../auth/password.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_DOMAIN, DEMO_PASSWORD } from './seed.data';

/**
 * Startup check for NODE_ENV=production (SRS 4.9 "Safety"): refuse to start when any seeded demo account still
 * accepts the shared demo password. Looks only at `@outfitted.demo` users, so it costs a handful of hash checks.
 */
export async function assertNoDemoPasswords(prisma: PrismaService, passwords: PasswordService): Promise<void> {
  const rows = await prisma.client.user.findMany({
    where: { email: { endsWith: `@${DEMO_DOMAIN}`, mode: 'insensitive' }, passwordHash: { not: null } },
    select: { email: true, passwordHash: true },
    take: 5,
  });
  for (const r of rows) {
    if (await passwords.verify(r.passwordHash, DEMO_PASSWORD)) {
      throw new Error(`Refusing to start in production: ${r.email} still has the shared demo password. Remove the demo accounts or reset their passwords.`);
    }
  }
}
