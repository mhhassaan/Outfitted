import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ClockService } from '../common/clock.service';

export const MIN = 60_000;

/** Sliding window event counter keyed by string. */
class Windows {
  private readonly hits = new Map<string, number[]>();

  add(key: string, at: number): void {
    const list = this.hits.get(key);
    if (list) list.push(at);
    else this.hits.set(key, [at]);
  }

  /** Number of events in the last `windowMs`; also drops older ones. */
  count(key: string, windowMs: number, now: number): number {
    const list = this.hits.get(key);
    if (!list) return 0;
    const fresh = list.filter((t) => now - t < windowMs && t <= now + 1000);
    if (fresh.length === 0) this.hits.delete(key);
    else if (fresh.length !== list.length) this.hits.set(key, fresh);
    return fresh.length;
  }

  /** Seconds until the oldest event in the window falls out. */
  retryAfterSeconds(key: string, windowMs: number, now: number, limit: number): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs).sort((a, b) => a - b);
    if (list.length < limit) return 0;
    // The block lifts when enough old events expire to get below the limit.
    const pivot = list[list.length - limit];
    return Math.max(1, Math.ceil((pivot + windowMs - now) / 1000));
  }

  has(key: string): boolean {
    return this.hits.has(key);
  }

  delete(key: string): void {
    this.hits.delete(key);
  }

  deleteWhere(pred: (key: string) => boolean): void {
    for (const k of this.hits.keys()) if (pred(k)) this.hits.delete(k);
  }

  prune(windowMs: number, now: number): void {
    for (const k of [...this.hits.keys()]) this.count(k, windowMs, now);
  }

  clear(): void {
    this.hits.clear();
  }
}

export interface Limited {
  limited: boolean;
  retryAfterSeconds: number;
}

/**
 * Failure counters for login and reset throttling (FR-AUTH-004, NFR-SEC-06/07), in memory with sliding
 * windows on the application clock. The durable half of the lockout lives on the user row
 * (`failedLoginCount`, `lockedUntil`, `lockedAt`): the per account window is re-seeded from it after a
 * restart (`seedAccount`), so a restart cannot be used to reset a lockout in progress.
 */
@Injectable()
export class LoginThrottleService implements OnModuleDestroy {
  private readonly ipFails = new Windows();
  private readonly pairFails = new Windows();
  private readonly acctFails = new Windows();
  private readonly resetByEmail = new Windows();
  private readonly resetByIp = new Windows();
  private readonly changeFails = new Windows();
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly clock: ClockService) {
    this.timer = setInterval(() => this.prune(), 5 * MIN);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private pairKey(email: string, ip: string): string {
    return `${email}|${ip}`;
  }

  // ---- login: 15 minute windows per IP and per email+IP pair -----------------------------------------------

  checkLogin(email: string, ip: string, maxPerPair: number, maxPerIp: number): Limited {
    const now = this.now();
    const w = 15 * MIN;
    const pairKey = this.pairKey(email, ip);
    const pairLimited = this.pairFails.count(pairKey, w, now) >= maxPerPair;
    const ipLimited = this.ipFails.count(ip, w, now) >= maxPerIp;
    if (!pairLimited && !ipLimited) return { limited: false, retryAfterSeconds: 0 };
    return {
      limited: true,
      retryAfterSeconds: Math.max(
        pairLimited ? this.pairFails.retryAfterSeconds(pairKey, w, now, maxPerPair) : 0,
        ipLimited ? this.ipFails.retryAfterSeconds(ip, w, now, maxPerIp) : 0,
      ),
    };
  }

  /** Counts one failed login against the IP and the email+IP pair (only failures from the same IP count for the pair). */
  recordLoginFailure(email: string, ip: string): void {
    const now = this.now();
    this.ipFails.add(ip, now);
    this.pairFails.add(this.pairKey(email, ip), now);
  }

  clearPair(email: string, ip: string): void {
    this.pairFails.delete(this.pairKey(email, ip));
  }

  // ---- account window: failures in the last 30 minutes from any address -------------------------------------

  /** Failures in the window. When the process has nothing for this user yet, re-seeds from the persisted counter. */
  accountFailures(userId: string, windowMs: number, persisted?: { count: number; at: Date | null }): number {
    const now = this.now();
    if (!this.acctFails.has(userId) && persisted && persisted.count > 0 && persisted.at) {
      const at = persisted.at.getTime();
      if (now - at < windowMs) for (let i = 0; i < persisted.count; i++) this.acctFails.add(userId, at);
    }
    return this.acctFails.count(userId, windowMs, now);
  }

  recordAccountFailure(userId: string): void {
    this.acctFails.add(userId, this.now());
  }

  clearAccount(userId: string): void {
    this.acctFails.delete(userId);
  }

  /** Forgets every counter of one email (unlock by an admin). */
  clearEmail(email: string): void {
    this.pairFails.deleteWhere((k) => k.startsWith(`${email}|`));
  }

  // ---- password reset: 3 per hour per email, 10 per hour per IP; change-password current check ------------------

  /** Counts a reset request and says whether it is over the limit. */
  resetRequest(email: string, ip: string, maxPerEmail = 3, maxPerIp = 10): Limited {
    const now = this.now();
    const w = 60 * MIN;
    const e = this.resetByEmail.count(email, w, now);
    const i = this.resetByIp.count(ip, w, now);
    if (e >= maxPerEmail || i >= maxPerIp) {
      return {
        limited: true,
        retryAfterSeconds: Math.max(
          e >= maxPerEmail ? this.resetByEmail.retryAfterSeconds(email, w, now, maxPerEmail) : 0,
          i >= maxPerIp ? this.resetByIp.retryAfterSeconds(ip, w, now, maxPerIp) : 0,
        ),
      };
    }
    this.resetByEmail.add(email, now);
    this.resetByIp.add(ip, now);
    return { limited: false, retryAfterSeconds: 0 };
  }

  /** Wrong current password in change-password: 5 per 15 minutes per user. */
  checkChangeFailures(userId: string, max = 5): Limited {
    const now = this.now();
    const w = 15 * MIN;
    if (this.changeFails.count(userId, w, now) < max) return { limited: false, retryAfterSeconds: 0 };
    return { limited: true, retryAfterSeconds: this.changeFails.retryAfterSeconds(userId, w, now, max) };
  }

  recordChangeFailure(userId: string): void {
    this.changeFails.add(userId, this.now());
  }

  /** Test and ops helper: forget everything. */
  reset(): void {
    for (const w of [this.ipFails, this.pairFails, this.acctFails, this.resetByEmail, this.resetByIp, this.changeFails]) w.clear();
  }

  private prune(): void {
    const now = this.now();
    this.ipFails.prune(15 * MIN, now);
    this.pairFails.prune(15 * MIN, now);
    this.acctFails.prune(30 * MIN, now);
    this.resetByEmail.prune(60 * MIN, now);
    this.resetByIp.prune(60 * MIN, now);
    this.changeFails.prune(15 * MIN, now);
  }
}
