# Outfitted UI/UX audit (frontend, `apps/web`)

Method note: the Emil Kowalski skills (`ask-emil`, `emil-design-eng`, `pick-ui-library`, `break-ui`) are **not installed** in this environment (`Skill` returned "Unknown skill"). I applied his published principles from the repo's own `docs/ui-direction.md`, which already encodes them (motion follows frequency, ease-out curves, press scale 0.97, no `transition: all`, tabular-nums, interruptible CSS transitions, no `scale(0)`). The app could not be run quickly (no `node_modules`, no `.env`, Postgres cluster down), so **this is a code audit; no screenshots were taken** (`screens/` is empty). Contrast numbers were computed from the oklch tokens in `globals.css`. Button/input shadow styling is out of scope (another worker is embossing it).

## Verdict

1. The foundation is strong: tokens, ease curves, Base UI overlays with `data-starting-style` transitions, no `transition: all` anywhere, skeletons, labelled fields, sr-only "(required)", `aria-sort`, skip link, Esc/focus trap, cancel-first confirms. It follows `ui-direction.md` closely.
2. **Hassaan's rule is broken in about 12 places.** Denied screens say "You do not have permission to ..." / "Your current permissions don't grant ..." / "Access restricted" instead of the plain "You don't have access. Ask your admin." My account also lists role badges to every user.
3. **Contrast fails WCAG AA in two systematic places:** `--fg-subtle` text on `surface-2`/`bg` in light mode (3.6 to 4.1:1), and white text on the danger button in dark mode (3.56:1). Control borders and the switch track are 1.6:1 (needs 3:1).
4. **Touch and phone gaps:** buttons are 28 and 32 px high, checkboxes 16 px, row-action buttons 28 px; hover styles are not gated by `(hover: hover)`; the table/card switch renders the table first on phones (layout shift); dialogs have no max-height or scroll.
5. Smaller structural bugs: `<Link><Button>` nesting (invalid, two tab stops) in about 11 places, dropdown `href` items cause full page reloads, clickable rows/cards are mouse-only, sheet reduced-motion drops the fade.

## Critical

### C1. Role and permission wording shown to end users (Hassaan's rule; UI-009)
Rule: users must not see role or permission text; a denied page says "You don't have access. Ask your admin." The API client already maps 403 to exactly that string (`lib/api/client.ts:71`), and `app/403/page.tsx` is close, but screens hand-roll their own text:

| File:line | Text today |
| --- | --- |
| `components/assets/labels-screen.tsx:69` | "You do not have permission to print labels." |
| `components/assets/asset-form-screen.tsx:13` | "You do not have permission to register or edit assets." |
| `components/assets/audits-screens.tsx:36`, `:175` | "You do not have permission to run physical audits." |
| `components/licenses/license-form-screen.tsx:13` | "You do not have permission to add or edit licenses." |
| `components/purchases/request-form.tsx:241`, `receipt-form.tsx:249`, `vendor-returns.tsx:263` | "You need permission to create purchases / receive purchases ..." |
| `components/purchases/order-detail.tsx:285` | "Only draft orders can be edited by users with purchase creation permission." |
| `components/reports/reports-hub.tsx:45` | "Your current permissions don't grant access to any reports." |
| `app/(app)/settings/jobs/page.tsx:126`, `settings/status/page.tsx:72` | title "Access restricted" + "You need permission to run scheduled jobs / view system settings." |
| `app/(app)/profile/page.tsx:46-52` | "Roles" row with a badge per role on My account, visible to every employee |
| `app/403/page.tsx:13-14` | Title and description are split ("You don't have access" / "Ask your admin."), reads fine but is not the exact sentence |

Dashboard itself (`app/(app)/dashboard/page.tsx`, `dashboard-panels.tsx`) shows no role text; panel titles come from the API and my grep of `apps/api/src/dashboard` found none. Keep it that way: add a test that fails if the dashboard payload or DOM contains "role" or "permission".

Fix: one shared component, used everywhere a screen is denied.
```tsx
// components/ui/states.tsx
export function NoAccess() {
  return <EmptyState icon={<ShieldAlert aria-hidden />} title="You don't have access" description="Ask your admin." />;
}
// labels-screen.tsx:69
if (!canLabel) return <NoAccess />;
```
Replace each row above with `<NoAccess />` (or, better, `redirect('/403')`). For reports-hub: "No reports to show yet. Ask your admin." Move the Roles row on My account behind `useCan('roles.read')` or drop it for non-admins (decision for Hassaan). The Demo accounts panel on login lists roles; that is dev-only (UI-023) and fine.

### C2. Light-mode `--fg-subtle` fails AA, and it carries real text
`globals.css:20` `--fg-subtle: oklch(0.58 …)`. Computed contrast: 4.28 on `surface`, 4.10 on `bg`, 3.89 on `surface-2`, 3.59 on `surface-3`. It is used for hints (`field.tsx:37`), the reason counter (`dialog.tsx:114`), placeholders (`field.tsx:51`), `kbd` (`topbar.tsx:65`), dates, "Restricted", sort icons, 12 px text. Breaks UI-014 (WCAG 2.1 AA 4.5:1 for text under 18 px).
Fix: darken to about `oklch(0.5 0.012 262)` (≈5.0 on surface-2) or restrict `fg-subtle` to icons and use `fg-muted` (6.2 on surface-2) for text. Dark mode is fine (4.5 to 5.4).

### C3. Danger button in dark mode: white on `oklch(0.65 0.2 25)` is 3.56:1
`components/ui/button.tsx:16` `danger: 'bg-danger text-white hover:opacity-90'`. Fails AA for 13 px bold text; also `hover:opacity-90` lets the page bleed through and shifts the colour on every theme.
Fix: add a `--danger-fg-on` token (`oklch(0.14 0.02 25)` in dark, white in light) and a real `hover:bg-danger-hover`. Remember the embossed restyle must keep this contrast.

### C4. Interactive inside interactive: `<Link><Button>` in ~11 places
`app/403/page.tsx:16-18`, `app/not-found.tsx:13-15`, `profile/page.tsx:24-29`, `maintenance/tickets-screen.tsx:91`, `imports/page.tsx:48,65`, `settings/locations/page.tsx:215`, `settings/users/page.tsx:278`, `settings/roles/page.tsx:160`, `domain/csv-import-wizard.tsx:317`. Invalid HTML (`<a><button>`), two tab stops per control, the press scale hits the inner button only, Enter/Space behave differently, screen readers announce a link containing a button (UI-013). The dashboard does it right (`dashboard/page.tsx:31`).
Fix: `<Link href="/dashboard" className={buttonVariants({ variant: 'primary' })}>Go to dashboard</Link>`, or give `Button` an `asChild`/`render` prop (Base UI `useRender`) and sweep the 11 sites.

## Should fix

### S1. Touch targets (UI-015, target 44 px on phone, WCAG 2.5.8 24 px minimum)
`button.tsx:21-23` sm = 28 px, md = 32 px, `IconButton` 28/32 px; `checkbox.tsx:26` 16 px box (the label wraps it only when a label is passed; table checkboxes have none); `data-table.tsx:142,231` row actions are 28 px; theme and bell buttons 32 px; pagination 28 px.
Fix without changing desktop density:
```css
@media (pointer: coarse) {
  .press, [role='checkbox'], [role='switch'] { min-height: 44px; min-width: 44px; }
}
```
Or invisible hit-area padding (`relative before:absolute before:-inset-2 before:content-['']`) on `IconButton` and `Checkbox`. Table cards on phone should get `size="md"` actions.

### S2. Hover states are not gated, so they stick on touch
Every `hover:` utility (button.tsx, sidebar, tables `hover:bg-surface-2`, select options) fires on tap and stays until the next tap. Emil: gate with `@media (hover: hover) and (pointer: fine)`. In Tailwind v4 add `@custom-variant hover (&:hover)` inside `@media (hover:hover)`, or redefine:
```css
@custom-variant hover { @media (hover: hover) { &:hover { @slot; } } }
```

### S3. Phone table/card switch renders the wrong layout first
`lib/hooks/use-media-query.ts` server snapshot is `false`, so on a 360 px phone the table (with horizontal scroll) paints and then swaps to cards after hydration. Breaks UI-008 (no layout jump) and UI-015.
Fix: render both and let CSS choose (`<div class="hidden sm:block">` table, `<ul class="sm:hidden">` cards), or render only skeletons until `useIsClient()`. Skeleton rows should also match the final shape (`data-table.tsx:199-204` is one full-width bar per row; use per-column bars so the swap does not jump).

### S4. Dialog has no height limit and is not a bottom sheet on phones
`dialog.tsx:24` `fixed top-1/2 … p-5` with no `max-h` or overflow. Tall forms (reason dialogs with long copy, assign, move) overflow the viewport at 360×640 and with the on-screen keyboard; the Close button scrolls out of reach. `ui-direction.md` point 8 says drawers become bottom sheets on phones.
Fix: `max-h-[calc(100dvh-2rem)] overflow-y-auto` on the popup (or a flex column with a scrolling body and a sticky footer), and on `<640px` anchor to the bottom (`max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none` with the sheet transition). `drawer.tsx:25` bottom sheet needs `pb-[env(safe-area-inset-bottom)]` on the footer.

### S5. Reduced-motion removes the sheet fade entirely
`globals.css:271-274` sets `transform: none !important` for `.sheet-popup` start/end states, but `.sheet-popup` has no opacity in those states, so with reduced motion the drawer pops in with no transition. `ui-direction.md` says "remove movement and keep opacity". Fix: add `opacity: 0` to `.sheet-popup[data-starting-style],[data-ending-style]` in the reduced block. Also the blanket `animation-duration: 0.01ms` stops the button spinner (`button.tsx:40`); loading then shows no motion. Exempt `.animate-spin` (opacity-pulse alternative) so the busy state stays visible.

### S6. Clickable rows and cards are mouse-only
`data-table.tsx:213` (`<tr onClick>`) and `:126` (`<div onClick>`) have no `tabIndex`, role, key handler or focus ring. Keyboard users depend on a link inside a cell (UI-013 "all actions reachable by keyboard"). Fix: make the primary cell a real `<Link>` and stretch it (`after:absolute after:inset-0`) so the whole row works and Tab/Enter work; keep `onRowClick` only as a convenience. Also no press or active feedback on rows (fine by frequency, but add `active:bg-surface-3` on cards for touch).

### S7. Dropdown links reload the page
`dropdown-menu.tsx:33` renders `render={e.href ? <a href={e.href} /> : undefined}`. Row actions (Edit, View) and the user menu (Profile, Change password) do a full document load, losing the SPA state and flashing the shell skeleton. Fix: `render={<Link href={e.href} />}` from `next/link`.

### S8. Control borders and switch track under 3:1 (WCAG 1.4.11)
`--border-strong` (light 0.85) against white is 1.58:1; dark 1.81:1. Affects inputs (`field.tsx:51`), unchecked checkbox (`checkbox.tsx:26`), switch off-track (`:56`), secondary button border. Raise `--border-strong` to about `oklch(0.62 0.01 260)` for controls (keep `--border` hairlines for cards and tables). The embossed restyle can carry the edge, but the edge colour still needs 3:1 or the raised shadow must provide a visible boundary.

### S9. Error and load states expose raw text
- `app/error.tsx:5` passes `error` to `ErrorState`, which prints `error.message` (`states.tsx:22,30`). Next replaces server messages in production, but client errors (TypeError text, "Cannot read properties of undefined") reach users. Show a fixed sentence and the digest only.
- `ErrorState` for a 403 still shows title "Could not load this" with a Retry button and a request id. When `error.status === 403` render `<NoAccess />` instead (also satisfies C1 centrally; every `DataTable` gets it free).
- `states.tsx:25` `role="alert"` on a full-page state announces on every mount including route changes; fine for errors, but `EmptyState` uses an `<h3>` with no `<h2>` above on many pages (heading order). Use `h2` or accept a `headingLevel` prop.
- `global-error.tsx` is unstyled, ignores dark mode and uses inline styles; acceptable as a last resort, but "The application hit an error" could use the same words as the rest ("Something went wrong").

### S10. Dashboard decision loading renders a Card in the page flow
`dashboard-panels.tsx:170-179` while the approval chain loads for Override, a `Card` is rendered in place (not a dialog), pushing the grid down and causing layout shift; its Cancel button sits at ghost size. Fix: render `<OverrideDialog loading>` immediately with a skeleton body, or a `Dialog` shell with `Loading approval chain…`.

### S11. Dashboard tiles: link target and hierarchy
`dashboard-panels.tsx:36-38` wraps only the number in the link and sets `aria-label` to the label, which replaces the visible value for screen readers ("Approvals waiting" with no number). Fix: drop `aria-label`, or use `aria-label={`${label}: ${value}`}`, and make the whole tile the link so the tap area is the tile, not the digits. `refetchInterval: 60_000` on the dashboard (`dashboard/page.tsx:23`) replaces numbers silently; fine, but the `NumberFlow` mentioned in `ui-direction.md` is not used (optional).

### S12. Focus ring consistency
`globals.css:123` global `outline: 2px solid var(--ring); offset 2px` is good, but `controlClass` (`field.tsx:51`) overrides to `outline-offset-0` plus a border colour change, and `command-menu.tsx:52` and the topbar search (`topbar.tsx:63`) use `outline-none`/only a background change. The ring colour (`oklch(0.58 0.19 275)`) is 4.7:1 on white, ok; on `surface-2` it is about 4.2. Keep a visible ring on the search field and command input (the cmdk selected row is the cue there; the input needs none, but the topbar search does).

## Polish

- **P1. Sidebar and nav motion** `sidebar.tsx:33` `transition-colors duration-100` with `hover`: fine and listed properties only. No active-state press; consistent with "no animation on nav".
- **P2. Press scale on large surfaces** `settings/page.tsx:26` applies `.press` (0.97) to full cards; Emil keeps scale for buttons, large cards should use 0.99 or a darker background only.
- **P3. `kbd` hints** `topbar.tsx:76` shows "Ctrl K" even on macOS; render `⌘K` when `navigator.platform` is Apple, and hide the hint on touch devices (`@media (hover:none)`).
- **P4. Switch and checkbox** `checkbox.tsx`: the check mark appears with no transition; a 120 ms `opacity`/`scale(0.9→1)` on `Indicator` (using `data-starting-style`) is the Emil touch. Switch thumb is `shadow-sm` + `bg-white`; in dark mode the off-track is only 1.8:1.
- **P5. Toasts on phone** `toaster.tsx:10` fixed `bottom-right`; on 360 px it covers the selection action bar (`data-table.tsx:263`, `fixed bottom-3 z-40`). Use `position="top-center"` below 640 px or offset the bar. Sonner `richColors` is off, so error toasts are not visually distinct beyond the icon; set `richColors` (check contrast).
- **P6. Brand "O" tile** `sidebar.tsx:57` text-xs on accent; fine. Add the product name `Outfitted IMS` as `aria-label` (already done).
- **P7. Tabular nums** `globals.css:131` only applies to `table, .tnum`. Dashboard values and pagination use `tnum`, good; check the notification badge (`notification-bell.tsx:32` has it), sidebar counts, request numbers in summary rows (`dashboard-panels.tsx:99`), and `Money` inside non-table cards (it adds `tnum` itself). Safe to add `font-variant-numeric: tabular-nums` to `dd` and `time`.
- **P8. Text size floor** 314 uses of `text-xs` (12 px) plus `text-[10px]`/`text-[11px]` in `notification-bell.tsx:32`, `topbar.tsx:65`, `globals.css .cmd-item` headings. Together with C2 this is the main readability risk; set 12 px as the floor, keep 10 and 11 px for badge counters only.
- **P9. Copy** Mostly consistent sentence case. Fix: "Could not load this" (`states.tsx:21`) is vague, use "Could not load {thing}"; `not-found.tsx:14` "has not been built yet" leaks the build status to end users; `Money` tooltip "You do not have access to this value" via `title` is inaccessible on touch and keyboard, use "Restricted" visible text only (it already is) and drop the `title` or use `<Tooltip>`; "Review now" in the approver banner is fine; dialog `ConfirmDialog` counter reads "3 / 10 minimum", reword to "3 of 10 characters".
- **P10. Combobox / Select option height** `select.tsx:49` options `py-1.5` ≈ 30 px; at `pointer: coarse` raise to 40 px.
- **P11. Sticky table container** `data-table.tsx:156` `max-h-[calc(100dvh-14rem)] overflow-auto` creates a scroll area inside the page scroll; on short laptop screens the user scrolls the page, then the table, then the page. Acceptable, but add `overscroll-contain`.
- **P12. Skeleton** `globals.css:243` pulses opacity 1 to 0.5 with `ease-in-out` over 1.6 s, appropriate. In reduced motion the animation is cut to one 0.01 ms iteration, leaving a static block, fine.
- **P13. `AppShell` loading skeleton** (`app-shell.tsx:28-41`) hides the topbar, and the skeleton for the session is shown to someone redirected to first-login; harmless (UI-025).
- **P14. Language/script** `html` has no `dir` handling; the break-ui check calls for Urdu text. Add `dir="auto"` to free-text cells and inputs (`TextField`, `TextareaField`), and make sure `break-words` is on table cells (`data-table.tsx:222` is `whitespace-nowrap`, long names will widen the table and force horizontal scroll).

## What already matches Emil / the SRS (keep it)
No `transition: all` anywhere in `apps/web`; every transition lists properties (verified by grep). Overlays use CSS transitions with `data-starting-style`, so open/close can be interrupted. Command menu has no animation. Tooltip delay then instant for neighbours. Popovers scale from 0.95 with origin at the trigger (`--transform-origin`). Cancel-first focus on `ConfirmDialog` and a live reason counter (UI-010, UI-026). Icon buttons require `label` (UI-014). Status badges carry icon plus text (UI-012). `aria-sort`, `scope="col"`, sr-only caption, `aria-busy` on tables. Skip link, `main` with `tabIndex=-1`, search `/` shortcut ignoring inputs. Dark and light tokens are complete; the toast and `color-scheme` follow the theme.

## Prioritized fix list (15)
1. **C1** Add `<NoAccess />` ("You don't have access. Ask your admin.") and replace the 12 permission-text screens; hide the Roles row on My account for non-admins; add a test that dashboards never render "role"/"permission".
2. **S9** Make `ErrorState` render `<NoAccess />` on 403 and stop printing raw `error.message` in `app/error.tsx`.
3. **C2** Darken `--fg-subtle` (light) to ≥4.5:1 on `surface-2`, or stop using it for text.
4. **C3** Fix white-on-danger contrast in dark mode with a dedicated foreground token and a real hover colour.
5. **C4** Replace the 11 `<Link><Button>` patterns with `buttonVariants` on `Link` (or a `render` prop on `Button`).
6. **S1** Add a coarse-pointer 44 px target rule for buttons, icon buttons, checkboxes, switches, row actions.
7. **S3** Remove the phone table-then-cards flash (CSS-driven dual layout or skeleton until mounted) and give skeleton rows per-column shape.
8. **S4** Dialog `max-h` + scrolling body + sticky footer, bottom-sheet on `<640px`, safe-area padding on bottom drawers.
9. **S8** Raise `--border-strong` for controls to 3:1 (keep hairlines for layout), coordinating with the embossed restyle.
10. **S2** Gate all hover styles behind `(hover: hover)` through a Tailwind v4 `hover` variant override.
11. **S6** Make rows/cards keyboard-operable (stretched link in the primary cell).
12. **S7** Use `next/link` for `DropdownMenu` `href` items.
13. **S5** Keep opacity fade for sheets and a visible busy state for the spinner under `prefers-reduced-motion`.
14. **S10/S11** Dashboard: dialog shell instead of an inline Card while the override chain loads; tile `aria-label` that includes the value.
15. **P5/P14** Phone polish: toaster position vs the selection bar, `dir="auto"` and wrapping for long and Urdu text, ⌘K hint per platform.
