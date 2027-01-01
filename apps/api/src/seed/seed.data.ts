/**
 * Static data of the seed (SRS 4.9), reduced to what Phase 1 can create through services: reference data,
 * locations, catalogue, kits and people. Assets, stock, licenses seats, requests, loans and tickets belong
 * to later phases (see the "Seed" section of README.md).
 */
import type { SeedMode } from './seed.options';

export const DEMO_PASSWORD = 'Demo#2026!';
export const DEMO_DOMAIN = 'outfitted.demo';
export const SEED_FAKER_SEED = 20261217;

export type Sized = { small: number; full: number };
export const pick = (s: Sized, mode: SeedMode): number => (mode === 'full' ? s.full : s.small);

// ------------------------------------------------------------------------------------------ departments (4.9.2)
export interface DeptDef extends Sized {
  code: string;
  name: string;
  isProductTeam: boolean;
  /** Floors to fill first (4.9.2: Engineering floors 2 and 3, Sales and Admin floor 1). */
  floors: number[];
}

export const DEPARTMENTS: readonly DeptDef[] = [
  { code: 'ENG', name: 'Engineering', isProductTeam: true, small: 8, full: 55, floors: [2, 3] },
  { code: 'PRD', name: 'Product', isProductTeam: true, small: 3, full: 14, floors: [2] },
  { code: 'DSN', name: 'Design', isProductTeam: true, small: 3, full: 12, floors: [3] },
  { code: 'QA', name: 'QA', isProductTeam: true, small: 4, full: 22, floors: [3, 2] },
  { code: 'IT', name: 'IT', isProductTeam: false, small: 2, full: 6, floors: [2] },
  { code: 'HR', name: 'HR', isProductTeam: false, small: 1, full: 5, floors: [1] },
  { code: 'FIN', name: 'Finance', isProductTeam: false, small: 2, full: 6, floors: [1] },
  { code: 'ADM', name: 'Admin', isProductTeam: false, small: 2, full: 8, floors: [1] },
  { code: 'SAL', name: 'Sales', isProductTeam: false, small: 4, full: 16, floors: [1] },
  { code: 'MGT', name: 'Management', isProductTeam: false, small: 1, full: 6, floors: [1] },
];

// ------------------------------------------------------------------------------------------ demo users (4.9.11)
export interface DemoUser {
  key: string;
  email: string;
  name: string;
  roles: string[];
  dept: string;
  jobTitle: string;
  /** Key of the line manager (another DemoUser) or a department head placeholder `head:<DEPT>`. */
  manager: string | null;
  /** Head of its department. */
  head?: boolean;
  joinedAt: string;
}

const d = (email: string) => `${email}@${DEMO_DOMAIN}`;

/** Creation order matters: managers come before the people they manage. */
const DEMO_USER_ROWS: readonly DemoUser[] = [
  { key: 'ceo', email: d('ceo'), name: 'Chief Executive', roles: ['SUPER_ADMIN', 'MANAGER'], dept: 'MGT', jobTitle: 'Chief Executive Officer', manager: null, head: true, joinedAt: '2022-01-03' },
  { key: 'cto', email: d('cto'), name: 'Chief Technology Officer', roles: ['MANAGER'], dept: 'ENG', jobTitle: 'Chief Technology Officer', manager: 'ceo', head: true, joinedAt: '2022-01-03' },
  { key: 'financeHead', email: d('finance.head'), name: 'Finance Head', roles: ['FINANCE', 'MANAGER'], dept: 'FIN', jobTitle: 'Head of Finance', manager: 'ceo', head: true, joinedAt: '2022-02-01' },
  { key: 'adminHead', email: d('admin.head'), name: 'Admin Head', roles: ['ADMIN_STORE', 'MANAGER'], dept: 'ADM', jobTitle: 'Head of Admin', manager: 'ceo', head: true, joinedAt: '2022-02-01' },
  { key: 'hr', email: d('hr'), name: 'HR Officer', roles: ['HR'], dept: 'HR', jobTitle: 'HR Officer', manager: 'ceo', head: true, joinedAt: '2022-03-01' },
  { key: 'it', email: d('it'), name: 'IT Support', roles: ['IT_ASSET_MANAGER'], dept: 'IT', jobTitle: 'IT Support Engineer', manager: 'ceo', head: true, joinedAt: '2022-03-01' },
  { key: 'sysadmin', email: d('sysadmin'), name: 'System Administrator', roles: ['SYSTEM_ADMIN'], dept: 'IT', jobTitle: 'System Administrator', manager: 'it', joinedAt: '2022-03-01' },
  { key: 'store', email: d('store'), name: 'Store Keeper', roles: ['ADMIN_STORE'], dept: 'ADM', jobTitle: 'Store Keeper', manager: 'adminHead', joinedAt: '2022-04-01' },
  { key: 'finance', email: d('finance'), name: 'Accounts Officer', roles: ['FINANCE'], dept: 'FIN', jobTitle: 'Accounts Officer', manager: 'financeHead', joinedAt: '2022-04-01' },
  { key: 'lead', email: d('lead'), name: 'Team Lead', roles: ['MANAGER'], dept: 'ENG', jobTitle: 'Engineering Team Lead', manager: 'cto', joinedAt: '2022-05-02' },
  { key: 'employee', email: d('employee'), name: 'Product Developer', roles: ['EMPLOYEE'], dept: 'ENG', jobTitle: 'Software Engineer', manager: 'lead', joinedAt: '2023-01-09' },
  { key: 'leaver', email: d('leaver'), name: 'Leaving Employee', roles: ['EMPLOYEE'], dept: 'ENG', jobTitle: 'Software Engineer', manager: 'lead', joinedAt: '2023-02-01' },
  { key: 'designer', email: d('designer'), name: 'Product Designer', roles: ['EMPLOYEE'], dept: 'DSN', jobTitle: 'Product Designer', manager: 'head:DSN', joinedAt: '2023-03-01' },
  { key: 'sales', email: d('sales'), name: 'Sales Executive', roles: ['EMPLOYEE'], dept: 'SAL', jobTitle: 'Sales Executive', manager: 'head:SAL', joinedAt: '2023-04-03' },
  { key: 'mover', email: d('mover'), name: 'Moving Employee', roles: ['EMPLOYEE'], dept: 'SAL', jobTitle: 'Sales Executive', manager: 'head:SAL', joinedAt: '2023-05-02' },
];

/** Every person holds EMPLOYEE besides their own roles: the SRS gives requests.create, My items and the like "through EMPLOYEE" (5.5). A new user gets it too. */
export const DEMO_USERS: readonly DemoUser[] = DEMO_USER_ROWS.map((u) => (u.roles.includes('EMPLOYEE') ? u : { ...u, roles: ['EMPLOYEE', ...u.roles] }));

/** Departments whose head is a generated user (no demo login in the roster). */
export const GENERATED_HEAD_DEPTS = ['PRD', 'DSN', 'QA', 'SAL'] as const;

// ------------------------------------------------------------------------------------------ names
export const FIRST_NAMES = [
  'Ahmed',
  'Ali',
  'Hassan',
  'Hussain',
  'Usman',
  'Bilal',
  'Hamza',
  'Zain',
  'Faisal',
  'Imran',
  'Kamran',
  'Saad',
  'Talha',
  'Waqar',
  'Yasir',
  'Omar',
  'Ayesha',
  'Fatima',
  'Hira',
  'Maryam',
  'Sana',
  'Zainab',
  'Nida',
  'Mahnoor',
  'Amna',
  'Rabia',
  'Sadia',
  'Iqra',
  'Komal',
  'Laiba',
  'Noor',
  'Areeba',
];
export const LAST_NAMES = [
  'Khan',
  'Malik',
  'Sheikh',
  'Qureshi',
  'Siddiqui',
  'Ansari',
  'Butt',
  'Chaudhry',
  'Raza',
  'Mirza',
  'Baig',
  'Farooqui',
  'Hashmi',
  'Javed',
  'Iqbal',
  'Rizvi',
  'Naqvi',
  'Abbasi',
  'Memon',
  'Lodhi',
  'Gill',
  'Cheema',
  'Bhatti',
  'Awan',
];
export const OFFICE_BOYS = ['Rashid Ali', 'Imtiaz Hussain', 'Shafiq Ahmed'];

// ------------------------------------------------------------------------------------------ locations (4.9.3)
export const ROOMS_SMALL = ['Open Office', 'Meeting Room', 'Pantry'];
export const ROOMS_FULL: Record<number, string[]> = {
  1: ['Open Office A', 'Open Office B', 'Meeting Room 1', 'Meeting Room 2', 'Meeting Room 3', 'Store', 'Pantry', 'Reception'],
  2: ['Open Office A', 'Open Office B', 'Meeting Room 1', 'Meeting Room 2', 'Huddle Room 1', 'Huddle Room 2', 'Pantry', 'Lounge'],
  3: ['Open Office A', 'Open Office B', 'Meeting Room 1', 'Meeting Room 2', 'Server Room', 'Huddle Room 1', 'Pantry', 'Lounge'],
};
/** Desks per floor: 36 and 150 in total. */
export const DESKS_PER_FLOOR: Sized = { small: 16, full: 64 };

// ------------------------------------------------------------------------------------------ categories (4.9.4)
export interface CategoryDef {
  path: string[]; // parent > ... > leaf
  kind: 'ASSET' | 'CONSUMABLE' | 'LICENSE';
  prefix?: string;
  lifeMonths?: number;
  wipe?: boolean;
  managedBy?: 'IT_ASSET_MANAGER' | 'ADMIN_STORE';
  pool?: boolean;
  deskBound?: boolean;
  salvage?: number;
}

/**
 * Group nodes (IT, Computers, ...) are categories too. The database requires an ASSET category to carry a tag
 * prefix and a useful life (ck_categories_asset), so ASSET groups get a prefix of their own that no asset uses.
 */
export const CATEGORY_GROUPS: readonly (Omit<CategoryDef, 'path'> & { path: string[] })[] = [
  { path: ['IT'], kind: 'ASSET', prefix: 'ITG', lifeMonths: 60, managedBy: 'IT_ASSET_MANAGER' },
  { path: ['IT', 'Computers'], kind: 'ASSET', prefix: 'CMP', lifeMonths: 36, managedBy: 'IT_ASSET_MANAGER' },
  { path: ['IT', 'Peripherals'], kind: 'ASSET', prefix: 'PER', lifeMonths: 60, managedBy: 'IT_ASSET_MANAGER' },
  { path: ['IT', 'Network'], kind: 'ASSET', prefix: 'NWG', lifeMonths: 60, managedBy: 'IT_ASSET_MANAGER' },
  { path: ['IT', 'Office equipment'], kind: 'ASSET', prefix: 'OFE', lifeMonths: 60, managedBy: 'ADMIN_STORE' },
  { path: ['Furniture'], kind: 'ASSET', prefix: 'FUR', lifeMonths: 84, managedBy: 'ADMIN_STORE' },
  { path: ['Facilities'], kind: 'ASSET', prefix: 'FAC', lifeMonths: 96, managedBy: 'ADMIN_STORE' },
  { path: ['Consumables'], kind: 'CONSUMABLE', managedBy: 'ADMIN_STORE' },
  { path: ['Software'], kind: 'LICENSE', managedBy: 'IT_ASSET_MANAGER' },
];

const L = 'IT_ASSET_MANAGER' as const;
const A = 'ADMIN_STORE' as const;
export const CATEGORY_LEAVES: readonly CategoryDef[] = [
  { path: ['IT', 'Computers', 'Laptop'], kind: 'ASSET', prefix: 'LAP', lifeMonths: 36, wipe: true, managedBy: L, pool: true, salvage: 5 },
  { path: ['IT', 'Computers', 'Mac'], kind: 'ASSET', prefix: 'MAC', lifeMonths: 36, wipe: true, managedBy: L, pool: true, salvage: 5 },
  { path: ['IT', 'Computers', 'Desktop tower'], kind: 'ASSET', prefix: 'PC', lifeMonths: 36, wipe: true, managedBy: L, deskBound: true },
  { path: ['IT', 'Peripherals', 'Monitor'], kind: 'ASSET', prefix: 'MON', lifeMonths: 60, managedBy: L, deskBound: true },
  { path: ['IT', 'Peripherals', 'Webcam'], kind: 'ASSET', prefix: 'CAM', lifeMonths: 60, managedBy: L },
  { path: ['IT', 'Peripherals', 'Headset'], kind: 'ASSET', prefix: 'HDS', lifeMonths: 60, managedBy: L },
  { path: ['IT', 'Peripherals', 'Docking station'], kind: 'ASSET', prefix: 'DOC', lifeMonths: 60, managedBy: L },
  { path: ['IT', 'Network', 'Router or switch'], kind: 'ASSET', prefix: 'NET', lifeMonths: 60, wipe: true, managedBy: L },
  { path: ['IT', 'Office equipment', 'Printer'], kind: 'ASSET', prefix: 'PRN', lifeMonths: 60, wipe: true, managedBy: A },
  { path: ['Furniture', 'Desk'], kind: 'ASSET', prefix: 'DSK', lifeMonths: 84, managedBy: A, deskBound: true },
  { path: ['Furniture', 'Chair'], kind: 'ASSET', prefix: 'CHR', lifeMonths: 84, managedBy: A, deskBound: true },
  { path: ['Facilities', 'Air conditioner'], kind: 'ASSET', prefix: 'AC', lifeMonths: 96, managedBy: A },
  { path: ['Facilities', 'Water dispenser'], kind: 'ASSET', prefix: 'WTR', lifeMonths: 96, managedBy: A },
  { path: ['Facilities', 'Meeting room equipment'], kind: 'ASSET', prefix: 'MTG', lifeMonths: 60, managedBy: A },
  { path: ['Consumables', 'Pantry'], kind: 'CONSUMABLE', managedBy: A },
  { path: ['Consumables', 'Stationery'], kind: 'CONSUMABLE', managedBy: A },
  { path: ['Consumables', 'Cleaning and IT supplies'], kind: 'CONSUMABLE', managedBy: A },
  { path: ['Software', 'Subscription'], kind: 'LICENSE', managedBy: L },
];

export interface CustomFieldDef {
  categoryPath: string[];
  target: 'ASSET' | 'LICENSE';
  key: string;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DROPDOWN' | 'BOOLEAN';
  options?: string[];
}
const computerFields = (p: string[]): CustomFieldDef[] => [
  { categoryPath: p, target: 'ASSET', key: 'ram_gb', label: 'RAM (GB)', type: 'NUMBER' },
  { categoryPath: p, target: 'ASSET', key: 'cpu', label: 'CPU', type: 'TEXT' },
  { categoryPath: p, target: 'ASSET', key: 'storage_gb', label: 'Storage (GB)', type: 'NUMBER' },
];
export const CUSTOM_FIELDS: readonly CustomFieldDef[] = [
  ...computerFields(['IT', 'Computers', 'Laptop']),
  { categoryPath: ['IT', 'Computers', 'Laptop'], target: 'ASSET', key: 'os', label: 'Operating system', type: 'DROPDOWN', options: ['Windows 11', 'Ubuntu', 'macOS'] },
  ...computerFields(['IT', 'Computers', 'Mac']),
  { categoryPath: ['IT', 'Computers', 'Mac'], target: 'ASSET', key: 'os', label: 'Operating system', type: 'DROPDOWN', options: ['macOS'] },
  ...computerFields(['IT', 'Computers', 'Desktop tower']),
  { categoryPath: ['IT', 'Peripherals', 'Monitor'], target: 'ASSET', key: 'size_inch', label: 'Size (inch)', type: 'NUMBER' },
  { categoryPath: ['IT', 'Peripherals', 'Monitor'], target: 'ASSET', key: 'resolution', label: 'Resolution', type: 'DROPDOWN', options: ['1920x1080', '2560x1440', '3840x2160'] },
  { categoryPath: ['Facilities', 'Air conditioner'], target: 'ASSET', key: 'tonnage', label: 'Tonnage', type: 'NUMBER' },
  { categoryPath: ['Facilities', 'Air conditioner'], target: 'ASSET', key: 'inverter', label: 'Inverter', type: 'BOOLEAN' },
  { categoryPath: ['Software', 'Subscription'], target: 'LICENSE', key: 'ip_address', label: 'IP address', type: 'TEXT' },
  { categoryPath: ['Software', 'Subscription'], target: 'LICENSE', key: 'region', label: 'Region', type: 'TEXT' },
  { categoryPath: ['Software', 'Subscription'], target: 'LICENSE', key: 'plan_tier', label: 'Plan tier', type: 'TEXT' },
];

// ------------------------------------------------------------------------------------------ item models (4.9.1, 4.9.5, 4.9.8)
export interface ModelDef {
  leaf: string; // last element of the category path
  manufacturer: string;
  name: string;
  modelNumber: string;
  cost: number;
  serialised: boolean;
  /** Included in small mode (20 asset models); full mode has all 30. */
  small: boolean;
}
const m = (leaf: string, manufacturer: string, name: string, modelNumber: string, cost: number, serialised: boolean, small = true): ModelDef => ({
  leaf,
  manufacturer,
  name,
  modelNumber,
  cost,
  serialised,
  small,
});
export const ASSET_MODELS: readonly ModelDef[] = [
  m('Laptop', 'Lenovo', 'ThinkPad T14 Gen 4', '21HD', 245000, true),
  m('Laptop', 'Dell', 'Latitude 5440', 'L5440', 210000, true),
  m('Laptop', 'HP', 'EliteBook 840 G10', '840G10', 265000, true, false),
  m('Mac', 'Apple', 'MacBook Air 13 M3', 'MRXN3', 310000, true),
  m('Mac', 'Apple', 'MacBook Pro 14 M3 Pro', 'MRX33', 520000, true, false),
  m('Desktop tower', 'Dell', 'OptiPlex 7010 Tower', 'OP7010', 140000, true),
  m('Desktop tower', 'HP', 'EliteDesk 800 G9', 'ED800G9', 150000, true),
  m('Monitor', 'Dell', 'P2423D 24 inch QHD', 'P2423D', 45000, true),
  m('Monitor', 'LG', '27UP550 27 inch 4K', '27UP550', 52000, true),
  m('Monitor', 'Samsung', 'S24 24 inch FHD', 'LS24C330', 28000, true, false),
  m('Webcam', 'Logitech', 'C920 HD Pro', 'C920', 14000, false),
  m('Webcam', 'Logitech', 'Brio 4K', 'BRIO', 32000, false, false),
  m('Headset', 'Jabra', 'Evolve2 40', 'E2-40', 28000, false),
  m('Headset', 'Logitech', 'H390 USB', 'H390', 9000, false, false),
  m('Docking station', 'Dell', 'WD19S USB-C Dock', 'WD19S', 38000, true),
  m('Docking station', 'Lenovo', 'ThinkPad USB-C Dock Gen 2', '40AS', 34000, true, false),
  m('Router or switch', 'Cisco', 'CBS350 24-port Switch', 'CBS350-24', 180000, true),
  m('Router or switch', 'Ubiquiti', 'UniFi U6 Pro Access Point', 'U6-Pro', 42000, true),
  m('Router or switch', 'APC', 'Back-UPS 1500VA', 'BX1500', 38000, true, false),
  m('Printer', 'HP', 'LaserJet Pro M404dn', 'M404dn', 95000, true),
  m('Printer', 'Canon', 'imageRUNNER 2425', 'iR2425', 310000, true, false),
  m('Desk', 'Local', 'Height-adjustable desk 140 cm', 'DSK-140', 42000, false),
  m('Desk', 'Local', 'Fixed desk 120 cm', 'DSK-120', 22000, false, false),
  m('Chair', 'Local', 'Ergonomic mesh chair', 'CHR-MESH', 32000, false),
  m('Air conditioner', 'Gree', '1.5 ton inverter split', 'GS-18', 165000, true),
  m('Air conditioner', 'Haier', '2 ton inverter split', 'HSU-24', 210000, true, false),
  m('Water dispenser', 'Orient', 'Water dispenser, hot and cold', 'OWD-100', 45000, true),
  m('Meeting room equipment', 'Samsung', '55 inch Smart TV', 'UA55', 120000, true),
  m('Meeting room equipment', 'Epson', 'EB-X49 projector', 'EB-X49', 95000, true),
  m('Meeting room equipment', 'Poly', 'Trio 8300 conference phone', 'TRIO8300', 85000, true),
];

export interface ConsumableDef {
  group: 'Pantry' | 'Stationery' | 'Cleaning and IT supplies';
  name: string;
  unit: string;
  reorder: number;
  cost: number;
}
const c = (group: ConsumableDef['group'], name: string, unit: string, reorder: number, cost: number): ConsumableDef => ({ group, name, unit, reorder, cost });
export const CONSUMABLES: readonly ConsumableDef[] = [
  c('Pantry', 'Tea bags, 100 pack', 'pack', 20, 450),
  c('Pantry', 'Sugar', 'kg', 10, 170),
  c('Pantry', 'Coffee, instant', 'jar', 8, 1250),
  c('Pantry', 'Milk powder', 'kg', 10, 1400),
  c('Pantry', 'Creamer sachets', 'box', 6, 650),
  c('Pantry', 'Drinking water bottle, 19 litre', 'bottle', 30, 180),
  c('Pantry', 'Paper cups', 'sleeve', 40, 120),
  c('Pantry', 'Stirrers', 'pack', 10, 90),
  c('Pantry', 'Biscuits', 'box', 15, 500),
  c('Pantry', 'Dish soap', 'bottle', 6, 320),
  c('Pantry', 'Tissue boxes', 'box', 30, 110),
  c('Pantry', 'Hand wash', 'bottle', 12, 280),
  c('Stationery', 'A4 paper ream', 'ream', 40, 1350),
  c('Stationery', 'Ball pens, blue', 'box', 10, 480),
  c('Stationery', 'Ball pens, black', 'box', 10, 480),
  c('Stationery', 'Markers', 'box', 6, 700),
  c('Stationery', 'Notebooks', 'pcs', 30, 150),
  c('Stationery', 'Sticky notes', 'pack', 20, 220),
  c('Stationery', 'Staple pins', 'box', 10, 60),
  c('Stationery', 'File folders', 'pcs', 50, 80),
  c('Stationery', 'Whiteboard markers', 'box', 8, 650),
  c('Stationery', 'Highlighters', 'box', 6, 520),
  c('Cleaning and IT supplies', 'Floor cleaner', 'bottle', 6, 450),
  c('Cleaning and IT supplies', 'Trash bags', 'roll', 20, 260),
  c('Cleaning and IT supplies', 'AA batteries', 'pack', 10, 380),
  c('Cleaning and IT supplies', 'AAA batteries', 'pack', 10, 380),
  c('Cleaning and IT supplies', 'Toner cartridge, black', 'pcs', 3, 14500),
  c('Cleaning and IT supplies', 'HDMI cable', 'pcs', 10, 900),
  c('Cleaning and IT supplies', 'USB cable', 'pcs', 15, 450),
  c('Cleaning and IT supplies', 'Mouse, wired', 'pcs', 10, 1100),
];

// ------------------------------------------------------------------------------------------ vendors (4.9.6)
export interface VendorDef {
  name: string;
  contact: string;
  notes: string;
  repair?: boolean;
  small: boolean;
}
export const VENDORS: readonly VendorDef[] = [
  { name: 'Techzone Computers', contact: 'Sales desk', notes: 'Computer hardware dealer', small: true },
  { name: 'Peripheral House', contact: 'Sales desk', notes: 'Monitor and peripheral distributor', small: true },
  { name: 'Karachi Furniture Works', contact: 'Showroom', notes: 'Office furniture maker', small: true },
  { name: 'CoolAir Services', contact: 'Service desk', notes: 'AC dealer and service shop', repair: true, small: true },
  { name: 'Paper Plus Stationers', contact: 'Accounts', notes: 'Stationery supplier', small: true },
  { name: 'Chai Ghar Grocers', contact: 'Accounts', notes: 'Tea and grocery supplier', small: true },
  { name: 'Pure Springs Water Co', contact: 'Dispatch', notes: 'Water supplier', small: true },
  { name: 'FixIt Repair Lab', contact: 'Service desk', notes: 'Laptop and printer repair shop', repair: true, small: true },
  { name: 'GreenCycle E-Waste', contact: 'Operations', notes: 'Local e-waste dealer', small: false },
  { name: 'CloudLicense Resellers', contact: 'Accounts', notes: 'Software reseller', small: false },
  { name: 'NetLink Systems', contact: 'Sales desk', notes: 'Networking equipment', small: false },
  { name: 'Metro Cleaning Supplies', contact: 'Accounts', notes: 'Cleaning supplies', small: false },
  { name: 'Lahore Toner House', contact: 'Sales desk', notes: 'Toner and printer supplies', small: false },
  { name: 'Islamabad IT Mart', contact: 'Sales desk', notes: 'Laptops and accessories', small: false },
  { name: 'Direct Software Vendors', contact: 'Accounts', notes: 'Direct SaaS billing', small: false },
];

// ------------------------------------------------------------------------------------------ request types, rules (4.9.10)
export interface SeedFormField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'boolean';
  options?: string[];
  required: boolean;
}
/** Type-specific questions (FR-REQ-001). All optional, so requests made through the API without them stay valid. */
export const REQUEST_TYPE_FORMS: Readonly<Record<string, readonly SeedFormField[]>> = {
  NEW_ITEM: [
    { key: 'neededBy', label: 'Needed by', type: 'date', required: false },
    { key: 'deskLocation', label: 'Desk or room where it will be used', type: 'text', required: false },
  ],
  SOFTWARE: [
    { key: 'seatCount', label: 'Number of seats', type: 'number', required: false },
    { key: 'neededBy', label: 'Needed by', type: 'date', required: false },
  ],
  LAPTOP_LOAN: [
    { key: 'purpose', label: 'What the laptop is for', type: 'select', options: ['Travel', 'Client visit', 'Training', 'Temporary replacement', 'Other'], required: false },
    { key: 'needsCharger', label: 'Needs a charger and bag', type: 'boolean', required: false },
  ],
  FAULT: [
    { key: 'whatHappened', label: 'What is wrong', type: 'textarea', required: false },
    { key: 'canStillWork', label: 'Can you still work with it', type: 'boolean', required: false },
  ],
  TRANSFER: [
    { key: 'handoverDate', label: 'Hand-over date', type: 'date', required: false },
    { key: 'note', label: 'Note for the receiver', type: 'text', required: false },
  ],
};

export const REQUEST_TYPES = [
  { code: 'NEW_ITEM', name: 'New item', kind: 'NEW_ITEM', requiresApproval: true },
  { code: 'REPLACEMENT', name: 'Replacement', kind: 'REPLACEMENT', requiresApproval: true },
  { code: 'RETURN', name: 'Return', kind: 'RETURN', requiresApproval: false },
  { code: 'FAULT', name: 'Report a fault', kind: 'FAULT', requiresApproval: false },
  { code: 'CONSUMABLE', name: 'Consumable', kind: 'CONSUMABLE', requiresApproval: true },
  { code: 'SOFTWARE', name: 'Software or license', kind: 'LICENSE', requiresApproval: true },
  { code: 'LAPTOP_LOAN', name: 'Laptop loan', kind: 'LOAN', requiresApproval: true },
  { code: 'TRANSFER', name: 'Transfer', kind: 'TRANSFER', requiresApproval: true },
  { code: 'JOINER_KIT', name: 'Joiner kit (pre-approved)', kind: 'NEW_ITEM', requiresApproval: false },
  { code: 'DESK_MOVE', name: 'Desk move', kind: 'TRANSFER', requiresApproval: false },
] as const;

export type StepDef = { type: 'LINE_MANAGER' } | { type: 'DEPT_HEAD' } | { type: 'POSITION'; position: 'FINANCE_HEAD' | 'CTO' | 'CEO' } | { type: 'ROLE'; role: string };

export interface RuleDef {
  name: string;
  subject: 'REQUEST' | 'PURCHASE' | 'DISPOSAL' | 'WRITE_OFF' | 'STOCK_ADJUSTMENT' | 'LICENSE_RENEWAL' | 'PO_SHORT_CLOSE';
  min?: number;
  max?: number;
  additive?: boolean;
  priority: number;
  /** Root category name the rule applies to (CTO rules). */
  category?: string;
  steps: StepDef[];
}
const P = (position: 'FINANCE_HEAD' | 'CTO' | 'CEO'): StepDef => ({ type: 'POSITION', position });
export const APPROVAL_RULES: readonly RuleDef[] = [
  { name: 'Item or seat request', subject: 'REQUEST', priority: 100, steps: [{ type: 'LINE_MANAGER' }] },
  { name: 'Purchase under 100,000', subject: 'PURCHASE', max: 100000, priority: 100, steps: [{ type: 'DEPT_HEAD' }] },
  { name: 'Purchase 100,000 to under 500,000', subject: 'PURCHASE', min: 100000, max: 500000, priority: 100, steps: [{ type: 'DEPT_HEAD' }, P('FINANCE_HEAD')] },
  { name: 'Purchase 500,000 and above', subject: 'PURCHASE', min: 500000, priority: 100, steps: [{ type: 'DEPT_HEAD' }, P('FINANCE_HEAD'), P('CEO')] },
  { name: 'CTO for IT hardware', subject: 'PURCHASE', additive: true, priority: 50, category: 'IT', steps: [P('CTO')] },
  { name: 'CTO for software and cloud', subject: 'PURCHASE', additive: true, priority: 50, category: 'Software', steps: [P('CTO')] },
  { name: 'Disposal (resale, donation, scrap)', subject: 'DISPOSAL', priority: 100, steps: [P('FINANCE_HEAD')] },
  { name: 'Write-off of lost asset', subject: 'WRITE_OFF', priority: 100, steps: [{ type: 'LINE_MANAGER' }, P('FINANCE_HEAD')] },
  { name: 'Stock adjustment', subject: 'STOCK_ADJUSTMENT', priority: 100, steps: [{ type: 'ROLE', role: 'ADMIN_STORE' }] },
  { name: 'License renewal', subject: 'LICENSE_RENEWAL', min: 500000, priority: 100, steps: [P('FINANCE_HEAD')] },
  { name: 'Close PO short', subject: 'PO_SHORT_CLOSE', min: 50000, priority: 100, steps: [P('FINANCE_HEAD')] },
];

// ------------------------------------------------------------------------------------------ licenses and kits (4.9.7, 4.9.9)
export interface LicenseProductDef {
  name: string;
  type: 'PER_SEAT' | 'SERVER';
  costPerSeat: number;
  seats: Sized;
}
/** Only the two products the product team kit names; the other eight subscriptions and all seats come with the licenses phase. */
export const KIT_LICENSES: readonly LicenseProductDef[] = [
  { name: 'Claude Code', type: 'PER_SEAT', costPerSeat: 100, seats: { small: 20, full: 105 } },
  { name: 'VPS', type: 'SERVER', costPerSeat: 12, seats: { small: 20, full: 105 } },
];

export interface KitDef {
  name: string;
  description: string;
  base?: string;
  /** Departments whose defaultKitId points at this kit. */
  departments: string[];
  items: { leaf?: string; license?: string; qty: number; deskBound?: boolean; pool?: boolean }[];
}
export const KITS: readonly KitDef[] = [
  {
    name: 'Standard workstation',
    description: 'Desk, chair, desktop, two monitors, webcam and headset.',
    departments: ['ADM', 'HR', 'FIN', 'SAL', 'MGT', 'IT'],
    items: [
      { leaf: 'Monitor', qty: 2, deskBound: true },
      { leaf: 'Desktop tower', qty: 1, deskBound: true },
      { leaf: 'Desk', qty: 1, deskBound: true },
      { leaf: 'Chair', qty: 1, deskBound: true },
      { leaf: 'Webcam', qty: 1 },
      { leaf: 'Headset', qty: 1 },
    ],
  },
  {
    name: 'Product team kit',
    description: 'Standard workstation plus a Claude Code seat and a VPS seat.',
    base: 'Standard workstation',
    departments: ['ENG', 'PRD', 'DSN', 'QA'],
    items: [
      { license: 'Claude Code', qty: 1 },
      { license: 'VPS', qty: 1 },
    ],
  },
  { name: 'Pool laptop access', description: 'One laptop from the loan pool.', departments: [], items: [{ leaf: 'Laptop', qty: 1, pool: true }] },
];

export const SEED_MODES = ['none', 'small', 'full'] as const;
export type { SeedMode };
