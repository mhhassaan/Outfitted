import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The one source of "now". Services and AuditService call `clock.now()`, never `new Date()`, so the
 * seed and tests can run with an explicit clock (SRS FR-AUD-041, 5.2.1 "Time travel").
 *
 *   clock.runAt(new Date('2026-01-05T09:00:00Z'), () => service.doThing());   // scoped override
 *   clock.freeze(date) / clock.unfreeze()                                      // process-wide, tests only
 */
@Injectable()
export class ClockService {
  private readonly scoped = new AsyncLocalStorage<Date>();
  private frozen: Date | null = null;

  now(): Date {
    const d = this.scoped.getStore() ?? this.frozen;
    return d ? new Date(d.getTime()) : new Date();
  }

  /** Current time as ISO 8601 UTC with exactly 3 decimals, the form stored and hashed in audit rows. */
  nowIso(): string {
    return toAuditIso(this.now());
  }

  runAt<T>(at: Date, fn: () => T): T {
    return this.scoped.run(new Date(at.getTime()), fn);
  }

  freeze(at: Date): void {
    this.frozen = new Date(at.getTime());
  }

  unfreeze(): void {
    this.frozen = null;
  }
}

export function toAuditIso(d: Date): string {
  if (Number.isNaN(d.getTime())) throw new RangeError('invalid date');
  return d.toISOString(); // always UTC, always 3 decimals: 2026-12-17T09:30:15.123Z
}
