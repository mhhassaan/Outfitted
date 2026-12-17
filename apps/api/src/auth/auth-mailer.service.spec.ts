import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config';
import { AuthMailer } from './auth-mailer.service';

const mailer = (nodeEnv: string, driver: 'log' | 'smtp' = 'log') => new AuthMailer({ nodeEnv, mail: { driver } } as unknown as AppConfig);

describe('AuthMailer (FR-AUTH-008)', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['development', 'test'])('writes the reset link to the log in %s', async (env) => {
    await mailer(env).sendResetLink({ email: 'a@x.test' }, 'http://web/reset-password?token=abc');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('token=abc'));
  });
  it.each(['production', 'demo'])('never logs the link in %s', async (env) => {
    await mailer(env).sendResetLink({ email: 'a@x.test' }, 'http://web/reset-password?token=abc');
    expect(log).not.toHaveBeenCalled();
  });
  it('reports that nothing is delivered until the mail module exists', () => {
    expect(mailer('test').delivers).toBe(false);
  });
});
