# Web conventions

For anyone building a screen in `apps/web`. Read `docs/ui-direction.md` first (binding). See every component at `/design` (development only, 404 in production).

## Layout of the code

| Path | What |
| --- | --- |
| `components/ui` | Design system (Base UI + cva): `import { Button, Dialog, StatusBadge, ... } from '@/components/ui'` |
| `components/data-table` | `DataTable`, `SearchFilter`, `MultiFilter`, `ClearFilters`, `useCsvExport`, `ExportButton` |
| `components/forms` | `Form`, `TextField`, `TextareaField`, `SelectField`, `ComboboxField`, `CheckboxField`, `SwitchField` (react-hook-form) |
| `components/shell` | Sidebar, top bar, command menu: do not edit per screen |
| `lib/api/*.ts` | One hand-written typed module per resource (no generator), on top of `api.get/post/patch/delete` |
| `lib/session` | `useSession()`, `useCan(code, minScope?)`, `<Can perm>`, `useSignOut()` |
| `lib/format.ts` | `formatDate` (`05 Mar 2026`), `formatDateTime`, `formatMoney` (`PKR 1,250,000.00`), Asia/Karachi |

Rules that bite: sentence case for every enum (`<StatusBadge value="IN_REPAIR" />` gives "In repair"); money and dates only through `<Money>` / `<DateText>` (an omitted money field renders "Restricted"); no `transition: all`; every icon button has a `label`; screens under `app/(app)/` get the shell and the session for free; `useCan` only hides things, the API decides.

## Resource module

```ts
// lib/api/locations.ts
import { api } from './client';
import type { Page } from './types';
export interface Location { id: string; name: string; status: string }
export const locationsApi = {
  list: (query: QueryParams) => api.get<Page<Location>>('/locations', query),
  create: (body: { name: string }) => api.post<Location>('/locations', body),
};
```

## List screen (copy and rename)

State lives in the URL (`?page&pageSize&sort=name:asc&q&filter[status]=A,B`), the same names go to the API.

```tsx
'use client';
import { useQuery } from '@tanstack/react-query';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { Button, PageHeader, StatusBadge } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import type { Location } from '@/lib/api/locations';

const columns: Column<Location>[] = [
  { key: 'name', header: 'Name', sortable: true, cell: (r) => r.name },
  { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
];

export default function LocationsPage() {
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const query = useQuery(listOptions<Location>(['locations'], '/locations', list.params));
  return (
    <>
      <PageHeader title="Locations" actions={<Can perm="locations.manage"><Button variant="primary">Add location</Button></Can>} />
      <DataTable
        caption="Locations"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [{ key: 'edit', label: 'Edit', href: `/locations/${r.id}` }]}
        empty={{ title: 'No locations yet', description: 'Add the first one.' }}
        toolbar={<><SearchFilter list={list} placeholder="Search locations" /><MultiFilter list={list} name="status" label="Status" options={[{ value: 'ACTIVE', label: 'Active' }]} /><ClearFilters list={list} /></>}
      />
    </>
  );
}
```

Add `selectionActions={(rows, clear) => <Button>...</Button>}` for checkboxes and the bottom action bar, `useCsvExport('/locations/export', list.params)` plus `<ExportButton>` for CSV. Wrap a screen that reads search params in `<Suspense>` at the page level if it is a server page.

## Form screen (copy and rename)

```tsx
'use client';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { Form, TextField, TextareaField, SelectField } from '@/components/forms/form';
import { Button, Card, CardBody, PageHeader } from '@/components/ui';
import { useApiForm } from '@/lib/forms';
import { locationsApi } from '@/lib/api/locations';

const schema = z.object({ name: z.string().min(1, 'Enter a name').max(120), note: z.string().max(500).optional() }); // mirror the API DTO

export default function NewLocationPage() {
  const router = useRouter();
  const form = useApiForm(schema, { defaultValues: { name: '', note: '' } });
  return (
    <>
      <PageHeader title="New location" breadcrumbs={[{ label: 'Locations', href: '/locations' }, { label: 'New' }]} />
      <Card className="max-w-lg"><CardBody>
        <Form form={form} successMessage="Location created" className="flex flex-col gap-3" onSubmit={async (v) => { await locationsApi.create(v); router.push('/locations'); }}>
          <TextField name="name" label="Name" required />
          <TextareaField name="note" label="Note" />
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>Save</Button>
        </Form>
      </CardBody></Card>
    </>
  );
}
```

`<Form>` maps `details.fields[{field,message}]` of a 400 onto the fields (the rest shows as a banner), toasts other errors with the request id, and asks before leaving a dirty form (`guardUnsaved`, default on). Destructive actions use `ConfirmDialog` (focus on Cancel) or `ReasonDialog` (reason of at least 10 characters with counter).

## Errors and auth

`ApiError` has `status`, `code`, `message`, `fields`, `requestId`. A 401 triggers one shared refresh and then a redirect to `/login?returnTo=`; `PASSWORD_CHANGE_REQUIRED` redirects to `/first-login/password`. Show load failures with `<ErrorState error onRetry>`; for 403 use `/403`.
