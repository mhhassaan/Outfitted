import { Boxes, ClipboardCheck, FileBarChart, HandCoins, KeyRound, Package, Users, Wrench } from 'lucide-react';

export const REPORT_DESCRIPTIONS: Record<string, string> = {
  'assets-by-status': 'See how many assets are in stock, assigned, on loan, or in repair.',
  'assets-by-holder': 'See who holds each asset and when it was assigned.',
  'assets-by-location': 'Compare asset counts by category and status across floors and rooms.',
  'asset-register': 'Review and export asset records, including custom fields.',
  'warranty-expiring': 'Find assets with warranties ending soon and review their open tickets.',
  'book-value': 'Review current book value and accumulated depreciation at a given date.',
  'depreciation-schedule': 'Review monthly depreciation by category and financial year.',
  'end-of-life': 'Plan replacements by comparing asset age, useful life, and repair history.',
  'loans-overdue': 'Review outstanding loans, due dates, and overdue escalation steps.',
  'joiners-leavers': 'Track onboarding and departure events, holdings, and clearance dates.',
  'clearance-status': 'Review outstanding leaver items, seat revocations, and sign-offs.',
  'stock-levels': 'Check stock balances and find items below their reorder point.',
  'stock-movements': 'Trace stock receipts, issues, returns, transfers, and adjustments.',
  shrinkage: 'Review stock lost by item, floor, and reason.',
  'stock-usage-by-floor': 'Compare pantry issues, returns, and net usage by floor.',
  'license-spend': 'Review recurring software costs and how they are allocated.',
  'license-unused-seats': 'Find unused software seats and see their share of purchased capacity.',
  'license-renewals': 'Review upcoming software renewal dates, costs, and owners.',
  'seat-history': 'Trace software seat assignments and revocations.',
  tickets: 'Review repair costs, downtime, vendors, and warranty claims.',
  'repeat-faults': 'Find assets with recurring faults during a given period.',
  'approvals-turnaround': 'Compare decision times and the share completed within two working days.',
  'urgent-requests': 'Review urgent reasons, early fulfilment, and approval outcomes.',
  'purchase-spend':
    'Review net, sales tax, gross, fulfilment, and exceptions for purchases with goods received. Draft, rejected and cancelled requests and orders not yet received are left out unless you pick a status or include open commitments. Approval limits use the gross amount.',
  purchases:
    'Review net, sales tax, gross, fulfilment, and exceptions for purchases with goods received. Draft, rejected and cancelled requests and orders not yet received are left out unless you pick a status or include open commitments. Approval limits use the gross amount.',
  disposals: 'Review completed or pending disposals, proceeds, and approvals.',
  'register-accuracy': 'Compare physical audit results for missing and misplaced assets.',
  'team-equipment': 'Review the hardware and software seats held by direct reports.',
  'executive-overrides': 'Review override reasons, skipped approvers, and outcomes.',
  'asset-ageing': 'Find older assets and those that have passed the end of their useful life.',
  'idle-assets': 'Find assets without a holder or recent movement.',
  'warranty-expired-in-use': 'Find assets still in use after their warranty ended.',
  'department-spend': 'Compare purchase, software, and repair costs by department and financial year. Purchases count posted goods receipts only, not open orders.',
  'holdings-sheet': 'Generate a printable PDF of one person’s assets, loans, and software seats, with signature lines.',
  'year-end-snapshot': 'Review the asset register, book value, and stock values recorded at 30 June.',
  'seat-reclaim-candidates': 'Find seats that have gone unused and check their reclaim notice status.',
  'contracts-ending': 'Find upcoming contract end dates and review holdings and leaver status.',
  'purchase-exceptions': 'Review short closures, reversed receipts, rejected goods, returns, and withholding tax.',
};

export function reportAreaIcon(area: string) {
  if (/stock|inventory|consumable/i.test(area)) return Package;
  if (/asset|loan|equipment/i.test(area)) return Boxes;
  if (/license|software/i.test(area)) return KeyRound;
  if (/people|employee|workforce|human/i.test(area)) return Users;
  if (/ticket|maintenance|repair/i.test(area)) return Wrench;
  if (/audit|approval|workflow|governance/i.test(area)) return ClipboardCheck;
  if (/finance|purchase|procurement/i.test(area)) return HandCoins;
  return FileBarChart;
}
