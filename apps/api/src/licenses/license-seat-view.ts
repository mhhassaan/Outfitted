import type { Prisma } from '@prisma/client';
import { NoticeStatus, daysUnused, noticeStatus, usageDate } from './license-math';

export const SEAT_INCLUDE = {
  user: { select: { id: true, name: true, employeeCode: true, email: true, status: true, managerId: true, departmentId: true } },
  department: { select: { id: true, name: true, code: true } },
  assignedBy: { select: { id: true, name: true } },
  revokedBy: { select: { id: true, name: true } },
  request: { select: { id: true, number: true } },
  license: { select: { id: true, name: true, licenseType: true } },
} satisfies Prisma.LicenseSeatInclude;

export type SeatRow = Prisma.LicenseSeatGetPayload<{ include: typeof SEAT_INCLUDE }>;

export interface SeatView {
  id: string;
  licenseId: string;
  license: { id: string; name: string; licenseType: string };
  user: { id: string; name: string; employeeCode: string | null; status: string } | null;
  department: { id: string; name: string; code: string } | null;
  active: boolean;
  assignedAt: string;
  assignedBy: { id: string; name: string };
  request: { id: string; number: number } | null;
  accessGrantedAt: string | null;
  accessRemovedAt: string | null;
  revokedAt: string | null;
  revokedBy: { id: string; name: string } | null;
  lastUsedAt: string | null;
  lastUsedSource: string | null;
  usageDate: string;
  daysUnused: number;
  reclaim: { status: NoticeStatus; noticeAt: string | null; repliedAt: string | null; reply: string | null; taskAt: string | null };
  note: string | null;
}

export function toSeatView(s: SeatRow, now: Date): SeatView {
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    id: s.id,
    licenseId: s.licenseId,
    license: s.license,
    user: s.user ? { id: s.user.id, name: s.user.name, employeeCode: s.user.employeeCode, status: s.user.status } : null,
    department: s.department,
    active: s.revokedAt === null,
    assignedAt: s.assignedAt.toISOString(),
    assignedBy: s.assignedBy,
    request: s.request,
    accessGrantedAt: iso(s.accessGrantedAt),
    accessRemovedAt: iso(s.accessRemovedAt),
    revokedAt: iso(s.revokedAt),
    revokedBy: s.revokedBy,
    lastUsedAt: iso(s.lastUsedAt),
    lastUsedSource: s.lastUsedSource,
    usageDate: usageDate(s).toISOString(),
    daysUnused: s.revokedAt ? 0 : daysUnused(s, now),
    reclaim: { status: noticeStatus(s), noticeAt: iso(s.reclaimNoticeAt), repliedAt: iso(s.reclaimRepliedAt), reply: s.reclaimReply, taskAt: iso(s.reclaimTaskAt) },
    note: s.note,
  };
}
