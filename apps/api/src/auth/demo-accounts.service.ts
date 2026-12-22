import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_PASSWORD } from '../seed/seed.data';

export interface DemoAccountsResponse {
  password: string;
  accounts: { name: string; email: string; role: string }[];
}

/** Demo accounts for the quick login panel (SRS UI-023, R-31). Answers in every environment except production. The seed never creates demo users in production, so the list is empty there anyway. */
@Injectable()
export class DemoAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get enabled(): boolean {
    return !this.config.isProduction;
  }

  async list(): Promise<DemoAccountsResponse> {
    if (!this.enabled) throw ApiError.notFound('Resource');
    const users = await this.prisma.client.user.findMany({
      where: { status: 'ACTIVE', email: { endsWith: '@outfitted.demo', mode: 'insensitive' }, passwordHash: { not: null } },
      select: { name: true, email: true, userRolesByUser: { select: { role: { select: { name: true, archivedAt: true } } } } },
      orderBy: { name: 'asc' },
    });
    return {
      password: DEMO_PASSWORD,
      accounts: users.map((u) => ({
        name: u.name,
        email: u.email,
        role: u.userRolesByUser
          .filter((r) => !r.role.archivedAt)
          .map((r) => r.role.name)
          .sort()
          .join(', '),
      })),
    };
  }
}
