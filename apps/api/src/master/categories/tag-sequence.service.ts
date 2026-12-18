import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/api-error';
import { PrismaService } from '../../prisma/prisma.service';

export const TAG_PREFIX_RE = /^[A-Z0-9]{2,6}$/;

/**
 * Asset tag numbers (SRS 4.6.7, FR-MDS-016, FR-MDS-017). One `tag_sequences` row per category tag prefix, advanced
 * with a single `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`, never "highest plus one". The row lock is held
 * until the surrounding transaction ends, so a rolled back asset create also rolls the counter back (no gaps).
 *
 * Exported for the assets module: call it inside the asset create transaction (`prisma.runInTx`).
 *
 *   const [tag] = await tags.allocate('MON');          // 'OFT-MON-00123'
 *   const block = await tags.allocate('LAP', 40);       // 40 consecutive tags for a goods receipt
 */
@Injectable()
export class TagSequenceService {
  constructor(private readonly prisma: PrismaService) {}

  /** `OFT-<PREFIX>-<5 digits>`; numbers above 99,999 simply grow longer. */
  format(prefix: string, n: bigint | number): string {
    return `OFT-${prefix}-${n.toString().padStart(5, '0')}`;
  }

  assertPrefix(prefix: string): void {
    if (!TAG_PREFIX_RE.test(prefix)) throw ApiError.validation([{ field: 'tagPrefix', message: 'tag prefix is 2 to 6 uppercase letters or digits' }]);
  }

  /** Creates the counter row for a prefix when missing (category create or prefix change). Never lowers a counter. */
  async ensure(prefix: string): Promise<void> {
    this.assertPrefix(prefix);
    await this.prisma.client.$executeRaw`
      INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at) VALUES (${prefix}, 1, now(), now())
      ON CONFLICT (prefix) DO NOTHING`;
  }

  /** Issues `count` consecutive numbers and returns the first one. Must run inside a transaction of the caller. */
  async allocateNumbers(prefix: string, count = 1): Promise<bigint> {
    this.assertPrefix(prefix);
    if (!Number.isInteger(count) || count < 1 || count > 100_000) throw ApiError.validation([{ field: 'count', message: 'count must be between 1 and 100000' }]);
    const n = BigInt(count);
    const rows = await this.prisma.client.$queryRaw<{ first_issued: bigint }[]>`
      INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at) VALUES (${prefix}, ${n + 1n}, now(), now())
      ON CONFLICT (prefix) DO UPDATE SET next_value = tag_sequences.next_value + ${n}, updated_at = now()
      RETURNING next_value - ${n} AS first_issued`;
    return rows[0].first_issued;
  }

  /** Issues `count` formatted tags. Must run inside a transaction of the caller (assets create, goods receipt). */
  async allocate(prefix: string, count = 1): Promise<string[]> {
    const first = await this.allocateNumbers(prefix, count);
    return Array.from({ length: count }, (_, i) => this.format(prefix, first + BigInt(i)));
  }

  /** The tag prefix of a category, from its own row or the nearest ancestor that has one. Null when none. */
  async prefixOfCategory(categoryId: string): Promise<string | null> {
    let id: string | null = categoryId;
    for (let depth = 0; id && depth < 20; depth++) {
      const c: { tagPrefix: string | null; parentId: string | null } | null = await this.prisma.client.category.findUnique({ where: { id }, select: { tagPrefix: true, parentId: true } });
      if (!c) return null;
      if (c.tagPrefix) return c.tagPrefix;
      id = c.parentId;
    }
    return null;
  }
}
