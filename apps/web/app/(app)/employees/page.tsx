'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, GitFork, Plus, Upload, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { BulkDepartmentDialog } from '@/components/domain/people/bulk-department-dialog';
import { LinkButton, PersonLink, plainQuery, SelectFilter, useDepartments, useFloors, usePostExport } from '@/components/domain/people/shared';
import { Badge, Button, PageHeader, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api/client';
import { EMPLOYMENT_TYPES, type Employee } from '@/lib/api/people';
import type { Page } from '@/lib/api/types';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const FILTERS = ['departmentId', 'floorLocationId', 'managerId', 'status', 'employmentType'];
const DEFAULT_SORT = { field: 'name', direction: 'asc' } as const;

function EmployeesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const list = useListParams({ sort: DEFAULT_SORT });
  const depts = useDepartments();
  const floors = useFloors();
  const [bulk, setBulk] = useState<{ rows: Employee[]; clear: () => void } | null>(null);
  const params = list.params;
  const query = useQuery({
    queryKey: ['employees', 'list', params],
    queryFn: ({ signal }) => api.get<Page<Employee>>('/employees', plainQuery(params, FILTERS), { signal }),
    placeholderData: keepPreviousData,
  });
  const exp = usePostExport(
    '/employees/export',
    () => {
      const { page: _p, pageSize: _s, ...rest } = plainQuery(params, FILTERS);
      void _p;
      void _s;
      return rest;
    },
    'employees.csv',
  );

  const columns: Column<Employee>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Name',
        sortable: true,
        primary: true,
        cell: (r) => (
          <span className="flex min-w-0 flex-col">
            <PersonLink id={r.id} name={r.name} />
            <span className="max-w-64 truncate text-xs text-fg-muted" title={r.email}>
              {r.email}
            </span>
          </span>
        ),
      },
      { key: 'employeeCode', header: 'Code', sortable: true, cell: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
      { key: 'department', header: 'Department', cell: (r) => r.department?.name ?? <span className="text-fg-subtle">None</span> },
      { key: 'manager', header: 'Manager', cell: (r) => (r.manager ? <PersonLink id={r.manager.id} name={r.manager.name} /> : <span className="text-fg-subtle">None</span>) },
      {
        key: 'location',
        header: 'Floor and desk',
        cell: (r) => (
          <span>
            {r.floor.name}
            {r.desk && <span className="text-fg-muted">, {r.desk.name}</span>}
            {r.deskOnOtherFloor && (
              <Badge tone="info" className="ml-1.5" title="The desk is on another floor than the floor field">
                Desk elsewhere
              </Badge>
            )}
          </span>
        ),
      },
      {
        key: 'employmentType',
        header: 'Type',
        cell: (r) => (r.employmentType === 'EMPLOYEE' ? <span className="text-fg-muted">Employee</span> : <Badge tone="warning">{sentenceCase(r.employmentType)}</Badge>),
      },
      { key: 'status', header: 'Status', sortable: true, cell: (r) => <StatusBadge value={r.status} /> },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Employees"
        description="Everyone you may see, with the floor and desk they use."
        actions={
          <>
            <LinkButton href="/employees/tree" leftIcon={<GitFork className="size-3.5" aria-hidden />}>
              Org tree
            </LinkButton>
            <Can perm="employees.manage">
              <LinkButton href="/employees/contracts">Contracts ending</LinkButton>
              <LinkButton href="/settings/imports?kind=users" leftIcon={<Upload className="size-3.5" aria-hidden />}>
                Import CSV
              </LinkButton>
              <LinkButton href="/employees/new" variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />}>
                Add employee
              </LinkButton>
            </Can>
          </>
        }
      />
      <DataTable
        caption="Employees"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/employees/${r.id}`)}
        rowActions={(r) => [
          { key: 'open', label: 'Open', href: `/employees/${r.id}` },
          { key: 'edit', label: 'Edit', href: `/employees/${r.id}/edit` },
          ...(r.status === 'ACTIVE' ? [{ key: 'mover', label: 'Start mover', href: `/employees/${r.id}/mover` }] : []),
          ...(r.status === 'ACTIVE' ? [{ key: 'leaver', label: 'Start leaver', href: `/employees/${r.id}/leaver`, danger: true }] : []),
          { key: 'history', label: 'Record history', href: `/audit/entities/user/${r.id}` },
        ]}
        selectionActions={(rows, clear) => (
          <Can perm="employees.manage">
            <Button
              variant="primary"
              leftIcon={<Users className="size-3.5" aria-hidden />}
              onClick={() => setBulk({ rows, clear })}
            >
              Change department
            </Button>
          </Can>
        )}
        empty={{ title: 'No employees yet', description: 'Add the first person, or import a CSV file.', action: <LinkButton href="/employees/new" variant="primary">Add employee</LinkButton> }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search name, code or email" />
            <SelectFilter list={list} name="departmentId" label="Department" options={depts.options} />
            <SelectFilter list={list} name="floorLocationId" label="Floor" options={floors.options} />
            <SelectFilter
              list={list}
              name="status"
              label="Status"
              options={['ACTIVE', 'NOTICE', 'INACTIVE'].map((v) => ({ value: v, label: sentenceCase(v) }))}
            />
            <SelectFilter list={list} name="employmentType" label="Type" options={EMPLOYMENT_TYPES.map((v) => ({ value: v, label: sentenceCase(v) }))} />
            <ClearFilters list={list} />
            <Button className="ml-auto" onClick={() => void exp.run()} loading={exp.busy} leftIcon={<Download className="size-3.5" aria-hidden />}>
              Export CSV
            </Button>
          </>
        }
      />
      <BulkDepartmentDialog
        open={bulk !== null}
        onOpenChange={(o) => !o && setBulk(null)}
        people={bulk?.rows ?? []}
        onDone={() => {
          bulk?.clear();
          setBulk(null);
          void qc.invalidateQueries({ queryKey: ['employees'] });
        }}
      />
    </>
  );
}

export default function EmployeesPage() {
  return (
    <Suspense>
      <EmployeesScreen />
    </Suspense>
  );
}
