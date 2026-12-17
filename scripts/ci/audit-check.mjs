#!/usr/bin/env node
// Dependency audit gate (SRS 8.2.5, NFR-SEC-24): `npm audit --audit-level=high`, minus the documented exceptions
// in .audit-exceptions.json. Fails when a high or critical advisory has no exception, or an exception has expired.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const exceptions = JSON.parse(readFileSync(join(root, '.audit-exceptions.json'), 'utf8')).exceptions;
const today = new Date().toISOString().slice(0, 10);

let raw;
try {
  raw = execFileSync('npm', ['audit', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  raw = e.stdout; // npm audit exits 1 when it finds anything
}
const report = JSON.parse(raw);
if (report.error) {
  console.error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
  process.exit(2);
}
const rank = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
const found = new Map(); // advisory id -> { title, severity, packages }
for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of v.via) {
    if (typeof via === 'string' || rank[via.severity] < rank.high) continue;
    const id = (via.url ?? '').split('/').pop() || via.title;
    const cur = found.get(id) ?? { title: via.title, severity: via.severity, packages: new Set() };
    cur.packages.add(name);
    found.set(id, cur);
  }
}
let failed = false;
for (const [id, adv] of found) {
  const ex = exceptions.find((x) => x.id === id);
  const pk = [...adv.packages].join(', ');
  if (!ex) {
    failed = true;
    console.error(`FAIL  ${adv.severity.padEnd(8)} ${id}  ${adv.title} (${pk}): no documented exception`);
  } else if (ex.expires < today) {
    failed = true;
    console.error(`FAIL  ${id}: exception expired on ${ex.expires} (${ex.reason})`);
  } else {
    console.log(`ok    ${adv.severity.padEnd(8)} ${id}  excepted until ${ex.expires}: ${ex.reason}`);
  }
}
const stale = exceptions.filter((x) => !found.has(x.id));
for (const x of stale) console.log(`note  exception ${x.id} no longer matches a finding, remove it`);
console.log(failed ? 'audit-check: FAILED' : `audit-check: OK (${found.size} high or critical advisories, all with a documented exception)`);
process.exit(failed ? 1 : 0);
