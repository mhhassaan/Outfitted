import {
  Activity,
  Archive,
  CalendarClock,
  ListChecks,
  BookUser,
  Boxes,
  Building2,
  ClipboardList,
  PackageOpen,
  FileText,
  Gauge,
  Hash,
  Landmark,
  MapPin,
  ShieldCheck,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface SettingsArea {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Any one of these codes shows the area. */
  perms: string[];
}

export const SETTINGS_AREAS: SettingsArea[] = [
  { href: '/settings/categories', label: 'Categories', description: 'Category tree, useful life, depreciation and tag prefix.', icon: Tags, perms: ['settings.manage', 'settings.read'] },
  { href: '/settings/custom-fields', label: 'Custom fields', description: 'Extra fields per category for assets, models and licenses.', icon: FileText, perms: ['settings.manage', 'settings.read'] },
  { href: '/settings/item-models', label: 'Item models', description: 'The catalogue: manufacturer, model, pack size and reorder point.', icon: Boxes, perms: ['catalogue.manage'] },
  { href: '/settings/vendors', label: 'Vendors', description: 'Suppliers and repair shops, with their documents.', icon: Landmark, perms: ['vendors.manage'] },
  { href: '/settings/locations', label: 'Locations', description: 'Sites, buildings, floors, rooms and desks.', icon: MapPin, perms: ['settings.manage', 'settings.read'] },
  { href: '/settings/stock-locations', label: 'Stock locations', description: 'Stores and floor pantries that hold consumables.', icon: Archive, perms: ['settings.manage'] },
  { href: '/settings/departments', label: 'Departments', description: 'Department heads and default kits.', icon: Building2, perms: ['settings.manage', 'settings.read'] },
  { href: '/settings/kits', label: 'Kits', description: 'What joiners receive, by department, role and employment type.', icon: PackageOpen, perms: ['settings.manage', 'settings.read'] },
  {
    href: '/settings/request-types',
    label: 'Request types',
    description: 'The forms people raise requests from, with extra questions.',
    icon: ClipboardList,
    perms: ['settings.manage', 'settings.read'],
  },
  { href: '/settings/roles', label: 'Roles and permissions', description: 'What each role may do and at which scope.', icon: ShieldCheck, perms: ['roles.manage', 'settings.read'] },
  { href: '/settings/users', label: 'Users', description: 'Accounts, lock state and temporary passwords.', icon: Users, perms: ['users.manage'] },
  { href: '/settings/tag-prefixes', label: 'Tag prefixes', description: 'Asset tag prefix per category and the next number.', icon: Hash, perms: ['settings.manage', 'settings.read'] },
  {
    href: '/settings/approval-rules',
    label: 'Approval rules',
    description: 'Who approves requests, purchases and disposals, by amount and department.',
    icon: ListChecks,
    perms: ['settings.manage', 'settings.read'],
  },
  { href: '/settings/limits', label: 'Limits and approvers', description: 'Thresholds, reminder days, loan rules and approver positions.', icon: Gauge, perms: ['settings.manage', 'settings.read'] },
  { href: '/settings/status', label: 'System status', description: 'Backups, storage, audit integrity and scheduler health.', icon: Activity, perms: ['settings.read'] },
  { href: '/settings/jobs', label: 'Jobs console', description: 'Run scheduled jobs and review their execution history.', icon: CalendarClock, perms: ['jobs.run'] },
  {
    href: '/imports/new',
    label: 'CSV import',
    description: 'Load users, vendors, locations and more in bulk.',
    icon: BookUser,
    perms: ['users.manage', 'employees.manage', 'vendors.manage', 'settings.manage', 'licenses.manage', 'stock.issue', 'assets.import'],
  },
];
