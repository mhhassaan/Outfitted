/**
 * Common-password list (FR-AUTH-002, NFR-SEC-02). Only entries of 10 or more characters matter because the
 * policy minimum is 10; shorter ones are kept out. Compared case-insensitively, also after stripping
 * separators and a trailing run of digits or `!`.
 */
const RAW = `
password12 password123 password1234 password12345 password123456 passw0rd123 p@ssword123 p@ssw0rd123
1234567890 12345678910 123456789012 1234567890123 0123456789 9876543210 0987654321 1111111111 0000000000
qwertyuiop qwertyuiop1 qwerty1234 qwerty12345 qwerty123456 qwertyuiopasdfgh asdfghjkl1 asdfghjklz zxcvbnm123
1q2w3e4r5t 1qaz2wsx3edc 1q2w3e4r5t6y q1w2e3r4t5 qazwsxedc123 zaq12wsxcde 1qazxsw23edc
iloveyou12 iloveyou123 iloveyou1234 iloveyou2 letmein123 letmein1234 welcome123 welcome1234 welcome12345
welcome@123 changeme123 changeme1234 change-me-now administrator admin123456 admin1234567 administrator1 adminadmin
superadmin1 sysadmin123 trustno1234 football123 baseball123 basketball1 superman123 batman12345 sunshine123
princess123 dragon12345 monkey12345 shadow12345 master12345 michael1234 jennifer123 hunter12345 charlie1234
abcdefghij abcdefghi1 abcd123456 abc1234567 abcdefg123 aaaaaaaaaa aaaaaaaaaaa 1234abcd12 12345qwert
pakistan123 pakistan1234 karachi1234 lahore12345 islamabad12 outfitted123 outfitted1234 outfitted12 outfitted@123
company1234 company12345 office12345 inventory123 inventory1234 temp1234567 temporary123 temppassword
password10 password11 password01 password99 password2023 password2024 password2025 password2026
welcome2024 welcome2025 welcome2026 summer2024 summer2025 summer2026 winter2025 winter2026 spring2026
january2026 february2026 december2026 qwerty2026 admin@12345 admin@123456 test123456 testing1234 test1234567
letmein2026 trustno1111 whatever123 starwars123 pokemon1234 liverpool123 manchester1 chelsea1234 arsenal1234
mustang1234 corvette123 harley12345 ferrari1234 cheese12345 computer123 internet123 michelle123 jessica1234
`;

export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  RAW.split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 8),
);

function squash(p: string): string {
  return p.toLowerCase().replace(/[\s._-]+/g, '');
}

/** True when the password is on the list, or is a list entry with a trailing digit run or `!` added or removed. */
export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  const sq = squash(password);
  const base = sq.replace(/[0-9!@#$%^&*]+$/, '');
  for (const c of [lower, sq]) if (COMMON_PASSWORDS.has(c)) return true;
  if (base.length >= 6) {
    for (const entry of COMMON_PASSWORDS) {
      if (entry.replace(/[0-9!@#$%^&*]+$/, '') === base) return true;
    }
  }
  // One character repeated, or a straight run of digits
  if (/^(.)\1+$/.test(password)) return true;
  return isSequence(sq);
}

/** Straight runs such as 12345678901234 or abcdefghijkl (digits wrap from 9 to 0). */
function isSequence(p: string): boolean {
  if (p.length < 8) return false;
  for (const step of [1, -1]) {
    let ok = true;
    for (let i = 1; i < p.length && ok; i++) {
      const a = p.charCodeAt(i - 1);
      const b = p.charCodeAt(i);
      const wrap = /\d/.test(p[i - 1]) && /\d/.test(p[i]) && (a - 48 + step + 10) % 10 === b - 48;
      ok = b - a === step || wrap;
    }
    if (ok) return true;
  }
  return false;
}
