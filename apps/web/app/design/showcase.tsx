'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ClearFilters, DataTable, ExportButton, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Checkbox,
  Combobox,
  ConfirmDialog,
  DateText,
  Dialog,
  Drawer,
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Money,
  PageHeader,
  Pagination,
  Popover,
  Select,
  Skeleton,
  StatusBadge,
  Switch,
  Tabs,
  Textarea,
  Tooltip,
  notify,
  type ComboboxOption,
} from '@/components/ui';
import type { Page } from '@/lib/api/types';
import { useListParams } from '@/lib/hooks/use-url-state';

const STATUSES = ['IN_STOCK', 'ASSIGNED', 'IN_REPAIR', 'LOST', 'RETIRED', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ON_LOAN', 'OVERDUE'];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="flex flex-wrap items-start gap-2">{children}</div>
    </section>
  );
}

interface Demo {
  id: string;
  tag: string;
  name: string;
  status: string;
  cost?: string;
  date: string;
}
const DEMO: Demo[] = Array.from({ length: 7 }, (_, i) => ({
  id: String(i),
  tag: `OFT-LAP-${String(i + 120).padStart(5, '0')}`,
  name: ['Dell Latitude 7440', 'MacBook Pro 14', 'ThinkPad X1 Carbon', 'HP EliteDesk', 'Logitech MX Keys', 'Dell U2723QE monitor', 'Jabra Evolve2'][i],
  status: STATUSES[i],
  cost: i === 3 ? undefined : String(185000 + i * 41250.5),
  date: `2026-0${(i % 9) + 1}-1${i}`,
}));

function DemoTable() {
  const list = useListParams();
  const query = useQuery<Page<Demo>>({
    queryKey: ['design-demo', list.params.q, list.params.filters],
    queryFn: async () => {
      const q = (list.params.q ?? '').toLowerCase();
      const st = list.params.filters.status;
      const items = DEMO.filter((d) => (!q || `${d.tag} ${d.name}`.toLowerCase().includes(q)) && (!st?.length || st.includes(d.status)));
      return { items, total: items.length, page: 1, pageSize: 25 };
    },
  });
  const columns: Column<Demo>[] = [
    { key: 'tag', header: 'Tag', sortable: true, cell: (r) => <span className="font-mono text-xs">{r.tag}</span> },
    { key: 'name', header: 'Name', sortable: true, cell: (r) => r.name },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
    { key: 'cost', header: 'Cost', align: 'right', cell: (r) => <Money value={r.cost} /> },
    { key: 'date', header: 'Purchased', cell: (r) => <DateText value={r.date} /> },
  ];
  return (
    <div className="w-full">
      <DataTable
        caption="Demo assets"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [{ key: 'open', label: `Open ${r.tag}` }, 'separator', { key: 'del', label: 'Void', danger: true, icon: <Trash2 /> }]}
        selectionActions={(rows) => <Button size="sm">Assign {rows.length}</Button>}
        empty={{ title: 'No assets yet', description: 'Add the first asset to start.', action: <Button variant="primary">Add asset</Button> }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search assets" />
            <MultiFilter list={list} name="status" label="Status" options={STATUSES.slice(0, 5).map((s) => ({ value: s, label: s.replace('_', ' ').toLowerCase() }))} />
            <ClearFilters list={list} />
            <span className="ml-auto">
              <ExportButton busy={false} onClick={() => notify.info('Export runs against the API')} />
            </span>
          </>
        }
      />
    </div>
  );
}

const PEOPLE: ComboboxOption[] = ['Amina Khan', 'Bilal Ahmed', 'Sana Malik', 'Usman Raza'].map((n) => ({ value: n, label: n, description: 'Engineering' }));

export function Showcase({ interactive }: { interactive?: boolean }) {
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [person, setPerson] = useState<ComboboxOption | null>(null);
  const [sel, setSel] = useState<string | null>('b');
  const [pg, setPg] = useState(2);
  const [size, setSize] = useState(25);
  return (
    <div>
      <Section title="Buttons">
        <Button variant="primary" leftIcon={<Plus className="size-3.5" />}>
          Primary
        </Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="link">Link</Button>
        <Button loading>Saving</Button>
        <Button disabled>Disabled</Button>
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
        <Tooltip label="Download">
          <IconButton label="Download" variant="secondary">
            <Download className="size-4" />
          </IconButton>
        </Tooltip>
      </Section>
      <Section title="Status badges (icon and text, sentence case)">
        {STATUSES.map((s) => (
          <StatusBadge key={s} value={s} />
        ))}
        <Badge>Neutral tag</Badge>
      </Section>
      <Section title="Fields">
        <div className="grid w-full max-w-md gap-3">
          <Input placeholder="Input" aria-label="Input" />
          <Input defaultValue="Invalid value" aria-invalid aria-label="Invalid input" />
          <Textarea placeholder="Textarea" aria-label="Textarea" />
          <Select
            aria-label="Select"
            value={sel}
            onValueChange={setSel}
            options={[
              { value: 'a', label: 'Laptop' },
              { value: 'b', label: 'Monitor' },
              { value: 'c', label: 'Phone' },
            ]}
          />
          <Combobox aria-label="Combobox" value={person} onValueChange={setPerson} options={PEOPLE} placeholder="Search people" />
          <Checkbox label="Checkbox" checked />
          <Switch label="Switch" checked />
        </div>
      </Section>
      <Section title="Tabs">
        <div className="w-full">
          <Tabs
            items={[
              { value: 'a', label: 'Overview', content: <p className="text-[13px] text-fg-muted">Overview panel</p> },
              { value: 'b', label: 'History', content: <p className="text-[13px] text-fg-muted">History panel</p> },
            ]}
          />
        </div>
      </Section>
      <Section title="Values">
        <Money value="1250000" />
        <Money value={undefined} />
        <DateText value="2026-03-05T09:30:00Z" withTime />
        <span className="text-[13px] tnum text-fg-muted">1,234 rows</span>
      </Section>
      <Section title="Overlays">
        <Button disabled={!interactive} onClick={() => setDialog(true)}>
          Dialog
        </Button>
        <Button disabled={!interactive} onClick={() => setConfirm(true)}>
          Confirm with reason
        </Button>
        <Button disabled={!interactive} onClick={() => setDrawer(true)}>
          Drawer
        </Button>
        <Popover trigger={<Button disabled={!interactive}>Popover</Button>}>
          <p className="text-[13px]">Popover content</p>
        </Popover>
        <DropdownMenu trigger={<Button disabled={!interactive}>Menu</Button>} entries={[{ key: 'a', label: 'Edit' }, 'separator', { key: 'b', label: 'Void', danger: true }]} />
        <Button disabled={!interactive} onClick={() => notify.success('Saved')}>
          Success toast
        </Button>
        <Button disabled={!interactive} onClick={() => notify.error(new Error('Could not save'))}>
          Error toast
        </Button>
        {interactive && (
          <>
            <Dialog
              open={dialog}
              onOpenChange={setDialog}
              title="Edit location"
              description="Changes apply to new assignments."
              footer={
                <Button variant="primary" onClick={() => setDialog(false)}>
                  Save
                </Button>
              }
            >
              <Input aria-label="Name" defaultValue="Floor 2, Room 4" />
            </Dialog>
            <ConfirmDialog
              open={confirm}
              onOpenChange={setConfirm}
              title="Void assignment of OFT-LAP-00012?"
              description="The laptop returns to stock."
              confirmLabel="Void assignment"
              destructive
              reason
              onConfirm={() => setConfirm(false)}
            />
            <Drawer open={drawer} onOpenChange={setDrawer} title="Asset details" footer={<Button onClick={() => setDrawer(false)}>Close</Button>}>
              <p className="p-4 text-[13px] text-fg-muted">Drawer content. On phones use side="bottom".</p>
            </Drawer>
          </>
        )}
      </Section>
      <Section title="Cards, states, skeleton">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Card</CardTitle>
          </CardHeader>
          <CardBody className="space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </CardBody>
        </Card>
        <Card className="w-full max-w-sm">
          <EmptyState title="No requests" description="Requests you raise show up here." action={<Button variant="primary">New request</Button>} />
        </Card>
        <Card className="w-full max-w-sm">
          <ErrorState error={new Error('Server did not answer')} requestId="7f3c9a1e" onRetry={() => undefined} />
        </Card>
      </Section>
      <Section title="Pagination">
        <div className="w-full">
          <Pagination page={pg} pageSize={size} total={412} onPageChange={setPg} onPageSizeChange={setSize} />
        </div>
      </Section>
      <Section title="Page header">
        <div className="w-full">
          <PageHeader
            title="Assets"
            description="Everything the company owns."
            breadcrumbs={[{ label: 'Home', href: '/' }, { label: 'Assets' }]}
            actions={<Button variant="primary">Add asset</Button>}
          />
        </div>
      </Section>
      <Section title="Data table (URL state, selection, row actions)">
        <DemoTable />
      </Section>
    </div>
  );
}
