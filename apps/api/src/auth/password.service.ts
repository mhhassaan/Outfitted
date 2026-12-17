import { Inject, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes, randomInt } from 'node:crypto';
import { ApiError } from '../common/api-error';
import { APP_CONFIG, AppConfig } from '../config';
import { isCommonPassword } from './common-passwords';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Characters of a generated temporary password: no look-alikes (0/O, 1/l/I). */
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const TEMP_LENGTH = 16;

export interface PasswordContext {
  email?: string | null;
  name?: string | null;
}

/** argon2id hashing, the password policy (FR-AUTH-002, NFR-SEC-01/02) and temporary password generation (FR-AUTH-027). */
@Injectable()
export class PasswordService {
  private readonly options: argon2.HashOptions;
  private dummy: Promise<string> | null = null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    // OWASP minimum argon2id profile in production; a light profile in tests so the suites stay fast.
    this.options =
      config.nodeEnv === 'test'
        ? { type: argon2.argon2id, memoryCost: 4096, timeCost: 2, parallelism: 1 }
        : { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
  }

  hash(password: string): Promise<string> {
    return argon2.hash(password, { ...this.options, raw: false });
  }

  async verify(hash: string | null | undefined, password: string): Promise<boolean> {
    if (!hash) return false;
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /** Verifies against a throw-away hash of the same cost, so an unknown email costs the same time (FR-AUTH-003). */
  async dummyVerify(password: string): Promise<void> {
    this.dummy ??= this.hash(randomBytes(24).toString('base64url'));
    await argon2.verify(await this.dummy, password).catch(() => false);
  }

  /** Warms the dummy hash at startup so the first unknown-email login is not faster or slower. */
  warm(): Promise<string> {
    this.dummy ??= this.hash(randomBytes(24).toString('base64url'));
    return this.dummy;
  }

  /**
   * Checks a user chosen password: 10 to 128 characters, not common, not the email local part, the email
   * or the name. Returns the problems found (empty when acceptable).
   */
  policyProblems(password: string, ctx: PasswordContext = {}): string[] {
    const problems: string[] = [];
    if (password.length < PASSWORD_MIN) problems.push(`password must have at least ${PASSWORD_MIN} characters`);
    if (password.length > PASSWORD_MAX) problems.push(`password must have at most ${PASSWORD_MAX} characters`);
    if (password.length >= 1 && isCommonPassword(password)) problems.push('password is too common');
    const p = password.trim().toLowerCase();
    const email = ctx.email?.trim().toLowerCase();
    if (email) {
      const local = email.split('@')[0];
      if (p === local || p === email) problems.push('password must not be your email address');
    }
    if (ctx.name && p === ctx.name.trim().toLowerCase()) problems.push('password must not be your name');
    return problems;
  }

  /** Throws 400 VALIDATION_FAILED on `field` when the policy is not met. */
  assertPolicy(password: string, ctx: PasswordContext = {}, field = 'newPassword'): void {
    const problems = this.policyProblems(password, ctx);
    if (problems.length) throw ApiError.validation(problems.map((message) => ({ field, message })));
  }

  /** One-time temporary password of 16 characters from a look-alike free alphabet (at least 14, FR-AUTH-027). */
  generateTemporary(): string {
    for (;;) {
      let out = '';
      for (let i = 0; i < TEMP_LENGTH; i++) out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
      // Make sure each class is present so it also passes any composition check a user might add later.
      if (/[a-z]/.test(out) && /[A-Z]/.test(out) && /[0-9]/.test(out)) return out;
    }
  }

  /** Cryptographically random opaque token (refresh, reset): 32 bytes, base64url. */
  static randomToken(): string {
    return randomBytes(32).toString('base64url');
  }
}
