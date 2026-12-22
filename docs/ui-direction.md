# UI direction

Decided at the start of Phase 2, using Emil Kowalski's skills (`/ask-emil` as the router, then `/pick-ui-library` and `/emil-design-eng`). The SRS UI rules (section 5.1.1, UI-001 to UI-027) still apply; this page says how the interface should look and feel.

## What kind of product this is

Outfitted is a daily work tool for IT, Admin, HR, managers and Finance, and an occasional tool for employees (my items, new request, scan a label). Most screens are tables, filters, forms and detail pages used many times a day. `/ask-emil` sends a build like this to `/pick-ui-library` first (do not hand-roll dropdowns, dialogs, toasts, drawers or a command menu) and then to `/emil-design-eng` for polish. `/break-ui` is the check before a screen is called done.

## Direction

1. **Quiet, dense, fast.** A neutral interface that gets out of the way: small type (13 to 14 px body), tight rows, one accent colour, hairline borders instead of shadows. Status colour only on badges, always with an icon and text (UI-012).
2. **Motion follows frequency.** Things used hundreds of times a day have no animation: sidebar navigation, row selection, table sort and filter, the command menu opening, keyboard shortcuts. Occasional surfaces get short, subtle motion: dialogs and drawers (200 ms), popovers and menus (150 ms, scale from 0.95 with opacity, origin at the trigger), toasts (Sonner defaults). Nothing animates from `scale(0)`. Never `ease-in`. Respect `prefers-reduced-motion` by removing movement and keeping opacity.
3. **Curves and presses.** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for entering and exiting, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` for movement on screen. Buttons and other pressable elements scale to 0.97 on `:active` (160 ms). Use CSS transitions, not keyframes, for anything that can be interrupted. Never `transition: all`; list the properties.
4. **Details that compound.** `font-variant-numeric: tabular-nums` on every number, money value, tag and date in tables. Tight tracking (`-0.01em`) on headings. Prose capped near 65 characters. Avatars `flex-shrink: 0`. Tooltips delay once, then open instantly for neighbours. Absolute dates after a week (UI-016). Pluralise with `Intl.PluralRules`. No layout shift when data arrives: skeletons keep the final size (UI-008).
5. **Keyboard first.** `/` focuses search, a command menu on Cmd/Ctrl+K jumps to any screen or asset tag (no open animation), visible focus rings, dialogs trap focus and start on Cancel for destructive actions (UI-010, UI-013).
6. **Tables are the product.** One shared data table: URL-synced filters, sort and page (UI-003), sticky header, row actions reachable by Tab, selection with a bottom action bar, cards below 640 px (UI-015). Server pagination, so no virtualisation is needed at 2,000 assets.
7. **Light and dark.** Both themes from day one, no flash on load, WCAG AA contrast in both.
8. **Phone first for two screens.** My items and the QR scan page are designed for a phone in one hand (UI-015); drawers become bottom sheets there.

## Libraries (from the curated list)

| Need | Library |
| --- | --- |
| Dialogs, popovers, menus, select, tabs, tooltip, checkbox, switch, drawer | Base UI (`@base-ui-components/react`) |
| Command menu | cmdk |
| Toasts | Sonner (5 s success, error stays until dismissed, UI-011) |
| Variants and class names | cva and clsx |
| Dark mode | next-themes |
| Animated stat numbers on dashboards only | NumberFlow |
| Charts (dashboards and reports) | recharts |
| Motion beyond CSS (only if a real need appears) | motion |
| Forms and validation | react-hook-form with zod (the rules mirror the API DTOs) |
| Server state | TanStack Query |
| QR code scan and render | `qrcode` and a camera scanner (`@yudiel/react-qr-scanner` or `jsr` equivalent) |

zustand, Virtuoso, dnd kit and Leva are not needed in Phase 2.

## Look

- Typeface: Geist Sans and Geist Mono (mono for tags such as `OFT-MON-00123`, serials and ids).
- Neutral grey scale with a slightly cool tint, one indigo accent, semantic colours for success, warning, danger and info used only for badges, banners and charts.
- Radius 6 px on controls, 10 px on cards and dialogs. Borders 1 px. Shadows on floating layers (popovers, dialogs) and on pressable controls, which are embossed (see `.emboss` and `.deboss` in globals.css).
- Layout: left sidebar (240 px, icons only on tablet, drawer on phone), top bar with search, bell and user menu (UI-001, UI-002).

## Checks before a screen is done

Run `/break-ui` style data through it (long names, empty list, 2,000 rows, emoji and Urdu text), check the 360 px width, check `prefers-reduced-motion`, and open and close every overlay quickly to confirm it can be interrupted.
