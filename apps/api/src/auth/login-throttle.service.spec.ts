import { ClockService } from '../common/clock.service';
import { LoginThrottleService, MIN } from './login-throttle.service';

describe('LoginThrottleService', () => {
  let clock: ClockService;
  let t: LoginThrottleService;
  const t0 = new Date('2026-03-01T10:00:00Z');
  beforeEach(() => {
    clock = new ClockService();
    clock.freeze(t0);
    t = new LoginThrottleService(clock);
  });
  afterEach(() => t.onModuleDestroy());
  const advance = (ms: number) => clock.freeze(new Date(clock.now().getTime() + ms));

  it('blocks the email+IP pair after 5 failures, only for that IP', () => {
    for (let i = 0; i < 5; i++) {
      expect(t.checkLogin('a@x.test', '1.1.1.1', 5, 20).limited).toBe(false);
      t.recordLoginFailure('a@x.test', '1.1.1.1');
    }
    const blocked = t.checkLogin('a@x.test', '1.1.1.1', 5, 20);
    expect(blocked.limited).toBe(true);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(t.checkLogin('a@x.test', '2.2.2.2', 5, 20).limited).toBe(false);
    expect(t.checkLogin('b@x.test', '1.1.1.1', 5, 20).limited).toBe(false);
  });

  it('blocks an IP after 20 failures across emails; the window slides after 15 minutes', () => {
    for (let i = 0; i < 20; i++) t.recordLoginFailure(`u${i}@x.test`, '9.9.9.9');
    expect(t.checkLogin('new@x.test', '9.9.9.9', 5, 20).limited).toBe(true);
    advance(15 * MIN + 1000);
    expect(t.checkLogin('new@x.test', '9.9.9.9', 5, 20).limited).toBe(false);
  });

  it('clearPair releases a pair after a successful login but keeps the IP counter', () => {
    for (let i = 0; i < 5; i++) t.recordLoginFailure('a@x.test', '1.1.1.1');
    t.clearPair('a@x.test', '1.1.1.1');
    expect(t.checkLogin('a@x.test', '1.1.1.1', 5, 20).limited).toBe(false);
    for (let i = 0; i < 15; i++) t.recordLoginFailure(`o${i}@x.test`, '1.1.1.1');
    expect(t.checkLogin('a@x.test', '1.1.1.1', 5, 20).limited).toBe(true);
  });

  it('counts account failures from any address in a 30 minute window', () => {
    for (let i = 0; i < 4; i++) t.recordAccountFailure('u1');
    advance(20 * MIN);
    for (let i = 0; i < 3; i++) t.recordAccountFailure('u1');
    expect(t.accountFailures('u1', 30 * MIN)).toBe(7);
    advance(11 * MIN);
    expect(t.accountFailures('u1', 30 * MIN)).toBe(3);
    t.clearAccount('u1');
    expect(t.accountFailures('u1', 30 * MIN)).toBe(0);
  });

  it('re-seeds the account window from the persisted counter after a restart, once', () => {
    const at = new Date(t0.getTime() - 5 * MIN);
    expect(t.accountFailures('u2', 30 * MIN, { count: 6, at })).toBe(6);
    expect(t.accountFailures('u2', 30 * MIN, { count: 6, at })).toBe(6); // no double seeding
    expect(t.accountFailures('u3', 30 * MIN, { count: 6, at: new Date(t0.getTime() - 40 * MIN) })).toBe(0);
  });

  it('limits reset requests to 3 per hour per email and 10 per hour per IP', () => {
    for (let i = 0; i < 3; i++) expect(t.resetRequest('a@x.test', `ip${i}`).limited).toBe(false);
    expect(t.resetRequest('a@x.test', 'ip9').limited).toBe(true);
    for (let i = 0; i < 10; i++) expect(t.resetRequest(`e${i}@x.test`, 'same').limited).toBe(false);
    expect(t.resetRequest('e99@x.test', 'same').limited).toBe(true);
    advance(61 * MIN);
    expect(t.resetRequest('a@x.test', 'ip9').limited).toBe(false);
  });

  it('reset() forgets everything', () => {
    for (let i = 0; i < 5; i++) t.recordLoginFailure('a@x.test', '1.1.1.1');
    t.reset();
    expect(t.checkLogin('a@x.test', '1.1.1.1', 5, 20).limited).toBe(false);
  });
});
