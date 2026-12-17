import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type AuthNotificationType = 'ACCOUNT_LOCKED' | 'ACCOUNT_UNLOCKED' | 'ACCOUNT_SECURITY' | 'PASSWORD_RESET_BY_ADMIN' | 'ADMIN_CHANGE_PENDING';

/**
 * Minimal in-app notification writer for the security events of 3.1. The notification module (later phase)
 * takes over delivery rules, email and preferences; until then this inserts the row in the caller's
 * transaction (`dedupeKey` keeps it idempotent). Critical types ignore opt-outs (FR-NTF-017).
 */
@Injectable()
export class AuthNotifier {
  constructor(private readonly prisma: PrismaService) {}

  async notify(userId: string, type: AuthNotificationType, title: string, message: string, dedupeKey: string, link?: string): Promise<void> {
    await this.prisma.client.notification.createMany({
      data: [{ userId, type, title: title.slice(0, 150), message: message.slice(0, 500), dedupeKey: `${type}:${dedupeKey}`.slice(0, 160), link: link ?? null, entityType: 'user', entityId: userId }],
      skipDuplicates: true,
    });
  }
}
