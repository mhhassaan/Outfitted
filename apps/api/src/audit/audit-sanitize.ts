/**
 * Keeps secrets and personal data out of `before` and `after` (FR-AUD-004, SRS 4.3 AuditLog).
 * - Passwords, hashes, tokens, secrets and attachment keys are removed.
 * - Phone and similar personal fields are dropped. Email is masked to `a***@domain`.
 * - Name fields are masked to initials on user snapshots (objects that carry an email or employeeCode)
 *   and for explicit person-name keys.
 * The result is plain JSON: bigint becomes a string, Date an ISO string, undefined and functions vanish.
 */
const SECRET_KEY = /(pass(word|wd|phrase)?|hash|token|secret|api[_-]?key|private[_-]?key|authorization|cookie|storage[_-]?key|attachment[_-]?key|otp|credential)/i;
// "rowHash"/"prevHash" style integrity fields of audit rows are not secrets, but nothing logs them.
const DROP_KEY = /^(phone|mobile|cell|telephone|cnic|national[_-]?id|date[_-]?of[_-]?birth|dob|home[_-]?address|address)$/i;
const PERSON_NAME_KEY = /^(full[_-]?name|first[_-]?name|last[_-]?name|display[_-]?name|employee[_-]?name|user[_-]?name)$/i;
// Integrity digests of files and emails are evidence (import.dryrun keeps a file hash), not credentials.
const ALLOW_KEY = /^(file|email|content|source)[_-]?hash$|^sha256$/i;
const MAX_DEPTH = 12;

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** Text that PostgreSQL text and jsonb accept: no NUL, no lone surrogates. */
export function cleanText(s: string): string {
  return s.replace(/\u0000/g, '').replace(LONE_SURROGATE, '\uFFFD');
}

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(' ');
}

export function sanitizeForAudit(value: unknown): unknown {
  return walk(value, 0, new WeakSet());
}

function walk(v: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (v === null || v === undefined) return null;
  switch (typeof v) {
    case 'string':
      return cleanText(v);
    case 'number':
      return Number.isFinite(v) ? v : null;
    case 'boolean':
      return v;
    case 'bigint':
      return v.toString();
    case 'function':
    case 'symbol':
      return null;
  }
  const obj = v as object;
  if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? null : obj.toISOString();
  if (depth >= MAX_DEPTH || seen.has(obj)) return '[truncated]';
  seen.add(obj);
  try {
    if (Array.isArray(obj)) return obj.map((x) => walk(x, depth + 1, seen));
    const withJson = obj as { toJSON?: () => unknown };
    if (typeof withJson.toJSON === 'function') return walk(withJson.toJSON(), depth + 1, seen); // Prisma Decimal
    const rec = obj as Record<string, unknown>;
    const looksLikeUser = 'email' in rec || 'employeeCode' in rec || 'employee_code' in rec;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(rec)) {
      if (val === undefined || typeof val === 'function') continue;
      if (SECRET_KEY.test(k) && !ALLOW_KEY.test(k)) continue;
      if (DROP_KEY.test(k)) continue;
      if (/^e[-_]?mail$/i.test(k) && typeof val === 'string') {
        out[k] = maskEmail(val);
      } else if ((PERSON_NAME_KEY.test(k) || (looksLikeUser && k === 'name')) && typeof val === 'string') {
        out[k] = maskName(val);
      } else {
        out[cleanText(k)] = walk(val, depth + 1, seen);
      }
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}
