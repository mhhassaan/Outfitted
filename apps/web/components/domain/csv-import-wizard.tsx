'use client';

import { CheckCircle2, Download, FileUp, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, DateText, Select, notify } from '@/components/ui';
import { importsApi, type ImportBatch, type ImportEntity } from '@/lib/api/master';
import { isApiError } from '@/lib/api/errors';
import { formatBytes, saveBlob } from '@/lib/save-blob';
import { cn, plural } from '@/lib/utils';

export const IMPORT_ENTITY_INFO: Record<ImportEntity, { label: string; perms: string[]; after: string }> = {
  users: { label: 'Users', perms: ['users.manage', 'employees.manage'], after: '/settings/users' },
  vendors: { label: 'Vendors', perms: ['vendors.manage'], after: '/settings/vendors' },
  locations: { label: 'Locations', perms: ['settings.manage'], after: '/settings/locations' },
  licenses: { label: 'Licenses', perms: ['licenses.manage'], after: '/licenses' },
  'opening-stock': { label: 'Opening stock balances', perms: ['stock.issue'], after: '/stock' },
  assets: { label: 'Assets', perms: ['assets.import'], after: '/assets' },
};

const MAX_BYTES = 5 * 1024 * 1024;
const FRESH_MS = 60 * 60 * 1000;

type Step = 1 | 2 | 3 | 4;

function Steps({ step }: { step: Step }) {
  const names = ['Template', 'File', 'Check', 'Apply'];
  return (
    <ol className="mb-4 flex flex-wrap gap-2" aria-label="Steps">
      {names.map((n, i) => (
        <li
          key={n}
          aria-current={step === i + 1 ? 'step' : undefined}
          className={cn(
            'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
            step === i + 1 ? 'border-accent bg-accent-soft font-medium' : step > i + 1 ? 'border-success-border bg-success-bg text-success-fg' : 'border-border text-fg-muted',
          )}
        >
          <span className="tnum">{i + 1}</span> {n}
        </li>
      ))}
    </ol>
  );
}

/**
 * CSV import wizard (SCR-92): 1 download the template, 2 pick the file (CSV, 5 MB), 3 dry run with counts and the first 200 errors
 * (error report as CSV), 4 apply the same file after a clean dry run (valid for 60 minutes). A users import ends with the one-time
 * credentials CSV. `entity` fixes the record type; leave it out and the user picks from `entities`.
 */
export function CsvImportWizard({ entity: fixed, entities, onDone }: { entity?: ImportEntity; entities?: ImportEntity[]; onDone?: (batch: ImportBatch) => void }) {
  const [entity, setEntity] = useState<ImportEntity | null>(fixed ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dry, setDry] = useState<{ batch: ImportBatch; at: number } | null>(null);
  const [applied, setApplied] = useState<ImportBatch | null>(null);
  const [busy, setBusy] = useState<'dry' | 'apply' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [credsGone, setCredsGone] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const step: Step = applied ? 4 : dry ? 3 : file ? 2 : 1;
  const info = entity ? IMPORT_ENTITY_INFO[entity] : null;
  const clean = !!dry && dry.batch.rejected === 0 && dry.batch.errorCount === 0 && dry.batch.totalRows > 0;
  const fresh = !!dry && Date.now() - dry.at < FRESH_MS;

  const reset = () => {
    setFile(null);
    setDry(null);
    setApplied(null);
    setFailure(null);
    setProblem(null);
    setCredsGone(false);
    if (input.current) input.current.value = '';
  };

  const template = async () => {
    if (!entity) return;
    try {
      saveBlob(await importsApi.template(entity), `${entity}-template.csv`);
    } catch (e) {
      notify.error(e, 'Could not download the template');
    }
  };

  const pick = (f: File | undefined) => {
    setProblem(null);
    setDry(null);
    setFailure(null);
    if (!f) return setFile(null);
    if (!/\.csv$/i.test(f.name) && !f.type.includes('csv') && f.type !== 'text/plain') return setProblem('Choose a .csv file.');
    if (f.size > MAX_BYTES) return setProblem(`${f.name} is ${formatBytes(f.size)}. The limit is 5 MB.`);
    if (f.size === 0) return setProblem('That file is empty.');
    setFile(f);
  };

  const run = async (dryRun: boolean) => {
    if (!entity || !file) return;
    setBusy(dryRun ? 'dry' : 'apply');
    setFailure(null);
    try {
      const batch = await importsApi.run(entity, file, dryRun);
      if (dryRun) setDry({ batch, at: Date.now() });
      else {
        setApplied(batch);
        notify.success(`${plural(batch.created ?? 0, 'row')} created, ${plural(batch.updated ?? 0, 'row')} updated`);
        onDone?.(batch);
      }
    } catch (e) {
      setFailure(isApiError(e) ? e.message : 'The import failed. Try again.');
      if (isApiError(e) && e.status >= 500) notify.error(e);
    } finally {
      setBusy(null);
    }
  };

  const errorsCsv = async (b: ImportBatch) => {
    try {
      saveBlob(await importsApi.errorsCsv(b.id), `${b.entity}-errors.csv`);
    } catch (e) {
      notify.error(e, 'Could not download the error report');
    }
  };
  const credentials = async (b: ImportBatch) => {
    try {
      saveBlob(await importsApi.credentialsCsv(b.id), `${b.entity}-credentials.csv`);
      setCredsGone(true);
    } catch (e) {
      if (isApiError(e) && e.status === 410) setCredsGone(true);
      notify.error(e, 'Could not download the credentials');
    }
  };

  const options = (entities ?? (Object.keys(IMPORT_ENTITY_INFO) as ImportEntity[])).map((e) => ({ value: e, label: IMPORT_ENTITY_INFO[e].label }));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Steps step={step} />
      <Card>
        <CardHeader>
          <CardTitle>1. Template</CardTitle>
        </CardHeader>
        <CardBody className="flex flex-col gap-3">
          {!fixed && (
            <div className="max-w-xs">
              <span className="mb-1 block text-[13px] font-medium">What are you importing?</span>
              <Select
                aria-label="Record type"
                value={entity}
                onValueChange={(v) => {
                  setEntity(v as ImportEntity | null);
                  reset();
                }}
                options={options}
                placeholder="Choose a record type"
                disabled={!!dry || !!applied}
              />
            </div>
          )}
          <p className="max-w-[65ch] text-[13px] text-fg-muted">Download the template, fill one row per record and save it as CSV (UTF-8). Up to 5,000 rows and 5 MB.</p>
          <div>
            <Button onClick={() => void template()} disabled={!entity} leftIcon={<Download className="size-3.5" aria-hidden />}>
              Download template
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. File</CardTitle>
        </CardHeader>
        <CardBody className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input ref={input} type="file" accept=".csv,text/csv" hidden data-testid="import-file" aria-label="CSV file" onChange={(e) => pick(e.target.files?.[0])} disabled={!!applied} />
            <Button onClick={() => input.current?.click()} disabled={!entity || !!applied} leftIcon={<FileUp className="size-3.5" aria-hidden />}>
              {file ? 'Choose another file' : 'Choose CSV file'}
            </Button>
            {file && (
              <span className="min-w-0 truncate text-[13px]" title={file.name}>
                {file.name} <span className="text-fg-subtle tnum">({formatBytes(file.size)})</span>
              </span>
            )}
          </div>
          {problem && (
            <p role="alert" className="text-[13px] text-danger-fg">
              {problem}
            </p>
          )}
          {file && !applied && (
            <div>
              <Button variant="primary" onClick={() => void run(true)} loading={busy === 'dry'} disabled={busy === 'apply'}>
                {dry ? 'Check again' : 'Check file (dry run)'}
              </Button>
              <p className="mt-1 text-xs text-fg-subtle">A dry run writes nothing.</p>
            </div>
          )}
        </CardBody>
      </Card>

      {failure && (
        <div role="alert" className="flex items-start gap-2 rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{failure}</span>
        </div>
      )}

      {dry && !applied && (
        <Card>
          <CardHeader>
            <CardTitle>3. Check result</CardTitle>
            <Badge tone={clean ? 'success' : 'danger'}>{clean ? 'No errors' : `${plural(dry.batch.errorCount, 'error')}`}</Badge>
          </CardHeader>
          <CardBody className="flex flex-col gap-3">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Dry run counts">
              {[
                ['Rows', dry.batch.totalRows],
                ['To create', dry.batch.toCreate],
                ['To update', dry.batch.toUpdate],
                ['Rejected', dry.batch.rejected],
              ].map(([l, n]) => (
                <div key={l as string} className="rounded-control border border-border p-2">
                  <dt className="text-xs text-fg-muted">{l}</dt>
                  <dd className="tnum text-lg font-semibold">{(n as number).toLocaleString('en-US')}</dd>
                </div>
              ))}
            </dl>
            {dry.batch.errors.length > 0 && (
              <>
                <div className="max-h-72 overflow-auto rounded-control border border-border">
                  <table className="w-full text-left text-[13px]">
                    <caption className="sr-only">Errors found in the file</caption>
                    <thead className="sticky top-0 bg-surface-2 text-xs text-fg-muted">
                      <tr>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          Row
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          Column
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          Value
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          Problem
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {dry.batch.errors.map((e, i) => (
                        <tr key={`${e.row}-${e.column}-${i}`}>
                          <td className="tnum px-2 py-1.5">{e.row}</td>
                          <td className="px-2 py-1.5 font-mono text-xs">{e.column ?? '—'}</td>
                          <td className="max-w-40 truncate px-2 py-1.5 font-mono text-xs" title={e.value ?? ''}>
                            {e.value ?? '—'}
                          </td>
                          <td className="px-2 py-1.5">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-fg-subtle">
                  {dry.batch.errorCount > dry.batch.errors.length ? `Showing the first ${dry.batch.errors.length} of ${dry.batch.errorCount.toLocaleString('en-US')}. ` : ''}
                  Fix the file and check it again.
                </p>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {dry.batch.errorCount > 0 && (
                <Button onClick={() => void errorsCsv(dry.batch)} leftIcon={<Download className="size-3.5" aria-hidden />}>
                  Download error report
                </Button>
              )}
              <Button variant="primary" disabled={!clean || !fresh || busy === 'dry'} loading={busy === 'apply'} onClick={() => void run(false)}>
                Apply import
              </Button>
            </div>
            {!clean && <p className="text-xs text-fg-subtle">Apply is available after a check with no errors. The import is all or nothing.</p>}
          </CardBody>
        </Card>
      )}

      {applied && (
        <Card>
          <CardHeader>
            <CardTitle>4. Done</CardTitle>
            <Badge tone="success" icon={<CheckCircle2 className="size-3" aria-hidden />}>
              Applied
            </Badge>
          </CardHeader>
          <CardBody className="flex flex-col gap-3">
            <p className="text-[13px]">
              <span className="tnum font-semibold">{(applied.created ?? 0).toLocaleString('en-US')}</span> created,{' '}
              <span className="tnum font-semibold">{(applied.updated ?? 0).toLocaleString('en-US')}</span> updated
              {applied.appliedAt && (
                <>
                  {' '}
                  on <DateText value={applied.appliedAt} withTime />
                </>
              )}
              .
            </p>
            {applied.entity === 'users' && (
              <div className="flex flex-col gap-1 rounded-control border border-warning-border bg-warning-bg p-3 text-[13px] text-warning-fg">
                <p>The temporary passwords are in a credentials file. It can be downloaded once. Hand each person their password in a secure way.</p>
                <div>
                  <Button disabled={credsGone || !applied.credentialsAvailable} onClick={() => void credentials(applied)} leftIcon={<Download className="size-3.5" aria-hidden />}>
                    {credsGone ? 'Credentials already downloaded' : 'Download credentials (one time)'}
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {info && (
                <Link href={info.after}>
                  <Button variant="primary">View {info.label.toLowerCase()}</Button>
                </Link>
              )}
              <Button onClick={reset}>Import another file</Button>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
