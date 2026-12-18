import { Injectable } from '@nestjs/common';
import type { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface LicenseNotice {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Full dedupe key, for example `SEAT_RECLAIM_NOTICE:<seatId>:<noticeAt>` (SRS 5.3). */
  dedupeKey: string;
  link: string;
  entityType: string;
  entityId: string;
}

/** Notification rows of the license module, written in the caller's transaction. Duplicate dedupe keys are ignored. */
@Injectable()
export class LicenseNotifier {
  constructor(private readonly prisma: PrismaService) {}

  async send(notices: LicenseNotice[]): Promise<number> {
    if (notices.length === 0) return 0;
    const res = await this.prisma.client.notification.createMany({
      data: notices.map((n) => ({ ...n, title: n.title.slice(0, 150), message: n.message.slice(0, 500), dedupeKey: n.dedupeKey.slice(0, 160) })),
      skipDuplicates: true,
    });
    return res.count;
  }
}
