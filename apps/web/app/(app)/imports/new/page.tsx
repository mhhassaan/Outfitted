'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { CsvImportWizard, IMPORT_ENTITY_INFO } from '@/components/domain';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { IMPORT_ENTITIES, type ImportEntity } from '@/lib/api/master';
import { can, useSession } from '@/lib/session';

function Inner() {
  const sp = useSearchParams();
  const { me, isLoading } = useSession();
  const asked = sp.get('entity');
  const fixed = (IMPORT_ENTITIES as readonly string[]).includes(asked ?? '') ? (asked as ImportEntity) : undefined;
  const allowed = IMPORT_ENTITIES.filter((e) => can(me, IMPORT_ENTITY_INFO[e].perms));
  return (
    <>
      <PageHeader
        title={fixed ? `Import ${IMPORT_ENTITY_INFO[fixed].label.toLowerCase()}` : 'CSV import'}
        breadcrumbs={[{ label: 'Imports', href: '/imports' }, { label: 'New import' }]}
        description="Check the file first. Nothing is written until you apply a clean check."
      />
      {isLoading ? (
        <Skeleton className="h-64 w-full max-w-3xl" />
      ) : fixed && !allowed.includes(fixed) ? (
        <EmptyState title="You cannot import this" description="Your role does not include the permission for this record type." />
      ) : allowed.length === 0 ? (
        <EmptyState title="No imports available" description="Your role does not include an import permission." />
      ) : (
        <CsvImportWizard key={fixed ?? 'any'} entity={fixed} entities={allowed} />
      )}
    </>
  );
}

export default function NewImportPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full max-w-3xl" />}>
      <Inner />
    </Suspense>
  );
}
