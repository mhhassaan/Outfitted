import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';

/**
 * Outbound mail for the auth flows. The mail module comes later; until then nothing is delivered
 * (`MAIL_DRIVER=log`) and a configured SMTP driver is reported as unavailable, so callers keep showing a
 * temporary password on screen instead of losing it (FR-AUTH-027, 029).
 */
@Injectable()
export class AuthMailer {
  private readonly logger = new Logger(AuthMailer.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** True when a message really reaches the user (SMTP configured and the mail module present). */
  get delivers(): boolean {
    return false;
  }

  /**
   * Sends a password reset link. With MAIL_DRIVER=log the link is written to the server log ONLY when
   * NODE_ENV is development or test, never in production (FR-AUTH-008).
   */
  async sendResetLink(to: { email: string }, link: string): Promise<void> {
    if (this.config.mail.driver === 'log') {
      if (this.config.nodeEnv === 'development' || this.config.nodeEnv === 'test') {
        this.logger.log(`password reset link for ${to.email}: ${link}`);
      }
      return;
    }
    this.logger.warn('MAIL_DRIVER=smtp is configured but the mail module is not installed yet: reset link not sent');
  }
}
