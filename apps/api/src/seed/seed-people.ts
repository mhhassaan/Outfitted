import { DEMO_DOMAIN, DEMO_USERS, DEPARTMENTS, FIRST_NAMES, GENERATED_HEAD_DEPTS, LAST_NAMES, SEED_FAKER_SEED, pick } from './seed.data';
import type { SeedMode } from './seed.options';

export interface PlannedUser {
  key: string;
  email: string;
  name: string;
  dept: string;
  roles: string[];
  jobTitle: string;
  /** Key of the line manager, or null for the top of the tree. */
  manager: string | null;
  joinedAt: string;
  employeeCode: string;
  phone: string;
  employmentType: 'EMPLOYEE' | 'INTERN' | 'CONTRACTOR';
  contractEndsAt: string | null;
  /** Floor where the desk should be (first choice), assigned by the runner. */
  floors: number[];
}

/** mulberry32: tiny deterministic PRNG, so two runs produce the same names, values and relationships (4.9). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);
const ROSTER_BASELINE = Date.UTC(2026, 11, 17);

/**
 * The whole user plan of a mode in creation order (managers before the people they manage): the 15 named demo
 * logins, a head for each department that has no demo head, team leads (1 per 8 people in the product teams),
 * and generated employees up to the department counts of 4.9.2, with one INTERN (Engineering) and one CONTRACTOR (Sales).
 */
export function planUsers(mode: SeedMode, runDate: Date): PlannedUser[] {
  if (mode === 'none') return [];
  const rand = rng(SEED_FAKER_SEED);
  const usedEmails = new Set(DEMO_USERS.map((u) => u.email));
  const deptName = (code: string) => DEPARTMENTS.find((x) => x.code === code)?.name ?? code;
  const floorsOf = (code: string) => DEPARTMENTS.find((x) => x.code === code)?.floors ?? [1];
  const plan: PlannedUser[] = [];
  const phone = () => `+92 3${String(Math.floor(rand() * 5)).padStart(1, '0')}${Math.floor(rand() * 10)} ${String(Math.floor(rand() * 9_000_000) + 1_000_000)}`;
  const fresh = (): { name: string; email: string } => {
    for (;;) {
      const first = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
      const last = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
      let email = `${first}.${last}`.toLowerCase() + `@${DEMO_DOMAIN}`;
      for (let n = 2; usedEmails.has(email); n++) email = `${first}.${last}${n}`.toLowerCase() + `@${DEMO_DOMAIN}`;
      usedEmails.add(email);
      return { name: `${first} ${last}`, email };
    }
  };
  const shiftJoinedDate = (date: number) => isoDate(new Date(runDate.getTime() + (date - ROSTER_BASELINE)));
  const joined = () => shiftJoinedDate(Date.UTC(2022, 5, 1) + Math.floor(rand() * 1580) * 86_400_000);
  const headKey = (dept: string) => {
    const demo = DEMO_USERS.find((u) => u.dept === dept && u.head);
    return demo ? demo.key : `head.${dept}`;
  };
  const add = (u: Omit<PlannedUser, 'employeeCode' | 'floors'>) => plan.push({ ...u, employeeCode: '', floors: floorsOf(u.dept) });

  const demo = (u: (typeof DEMO_USERS)[number]) =>
    add({
      key: u.key,
      email: u.email,
      name: u.name,
      dept: u.dept,
      roles: u.roles,
      jobTitle: u.jobTitle,
      joinedAt: shiftJoinedDate(Date.parse(u.joinedAt)),
      phone: phone(),
      manager: u.manager === null ? null : u.manager.startsWith('head:') ? headKey(u.manager.slice(5)) : u.manager,
      employmentType: 'EMPLOYEE',
      contractEndsAt: null,
    });
  // 1. Demo users that do not depend on a generated head, 2. generated heads, 3. the rest.
  DEMO_USERS.filter((u) => !u.manager?.startsWith('head:')).forEach(demo);
  for (const dept of GENERATED_HEAD_DEPTS) {
    const n = fresh();
    add({
      key: `head.${dept}`,
      email: n.email,
      name: n.name,
      dept,
      roles: ['MANAGER'],
      jobTitle: `Head of ${deptName(dept)}`,
      manager: 'ceo',
      joinedAt: joined(),
      phone: phone(),
      employmentType: 'EMPLOYEE',
      contractEndsAt: null,
    });
  }
  DEMO_USERS.filter((u) => u.manager?.startsWith('head:')).forEach(demo);

  // Fill the departments.
  for (const dept of DEPARTMENTS) {
    const target = pick(dept, mode);
    const have = plan.filter((p) => p.dept === dept.code).length;
    const missing = target - have;
    if (missing <= 0) continue;
    const head = headKey(dept.code);
    let leaders: string[] = [head];
    if (dept.isProductTeam) {
      leaders = dept.code === 'ENG' ? ['lead'] : [head];
      const wanted = Math.ceil(target / 8);
      for (let i = leaders.length; i < wanted; i++) {
        const n = fresh();
        const key = `lead.${dept.code}.${i}`;
        add({
          key,
          email: n.email,
          name: n.name,
          dept: dept.code,
          roles: ['MANAGER'],
          jobTitle: `${dept.name} Team Lead`,
          manager: head,
          joinedAt: joined(),
          phone: phone(),
          employmentType: 'EMPLOYEE',
          contractEndsAt: null,
        });
        leaders.push(key);
      }
    }
    const remaining = target - plan.filter((p) => p.dept === dept.code).length;
    for (let i = 0; i < remaining; i++) {
      const n = fresh();
      const special = dept.code === 'ENG' && i === 0 ? 'INTERN' : dept.code === 'SAL' && i === 0 ? 'CONTRACTOR' : 'EMPLOYEE';
      add({
        key: `gen.${dept.code}.${i}`,
        email: n.email,
        name: n.name,
        dept: dept.code,
        roles: ['EMPLOYEE'],
        jobTitle: special === 'INTERN' ? 'Engineering Intern' : special === 'CONTRACTOR' ? 'Sales Contractor' : `${dept.name} Specialist`,
        manager: leaders[i % leaders.length],
        joinedAt: special === 'EMPLOYEE' ? joined() : isoDate(addDays(runDate, -30)),
        phone: phone(),
        employmentType: special,
        contractEndsAt: special === 'INTERN' ? isoDate(addDays(runDate, 45)) : special === 'CONTRACTOR' ? isoDate(addDays(runDate, 10)) : null,
      });
    }
  }
  // Employee codes E0001 upward in creation order.
  plan.forEach((p, i) => (p.employeeCode = `E${String(i + 1).padStart(4, '0')}`));
  return plan;
}

/** Department head user key per department code. */
export function headKeyOf(dept: string): string {
  const demo = DEMO_USERS.find((u) => u.dept === dept && u.head);
  return demo ? demo.key : `head.${dept}`;
}

export interface ExistingUser {
  email: string;
  employeeCode: string;
}

/**
 * True when no user in the database clashes with the plan: a user either does not exist, or has the same
 * e-mail and the same employee code as in the plan. Different seed modes plan different people, so a clash
 * means the database was seeded with another SEED_MODE.
 */
export function planFits(plan: PlannedUser[], existing: ExistingUser[]): boolean {
  const byEmail = new Map(plan.map((p) => [p.email, p.employeeCode]));
  const byCode = new Map(plan.map((p) => [p.employeeCode, p.email]));
  return existing.every((u) => {
    const email = u.email.toLowerCase();
    const codeForEmail = byEmail.get(email);
    const emailForCode = byCode.get(u.employeeCode);
    if (codeForEmail !== undefined) return codeForEmail === u.employeeCode;
    return emailForCode === undefined;
  });
}
