# Outfitted IMS: Software Requirements Specification

| Version | Date | Status |
| --- | --- | --- |
| 1.3 | 17 Dec 2026 | Ready for developer handoff (final gap audit applied: full build, no demo cut, new operational features, security and consistency fixes) |

This Software Requirements Specification defines everything a developer needs to build Outfitted IMS, the office inventory management system for a 100 to 200 person software house. It is built from the approved requirements and solution proposal and follows IEEE 29148. Sections 1 and 2 give context, section 3 the functional requirements, section 4 the data model, section 5 the screens and API, sections 6 and 7 the quality requirements and business rules, section 8 acceptance and testing, section 9 the delivery plan, and section 10 the decision log. Each group of sections sits in its own tab: Overview (1 and 2), Functional (3), Data (4), Interfaces (5), Quality and rules (6 and 7), Verification and handoff (8 to 10).

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification (SRS) describes the Outfitted Inventory Management System (Outfitted IMS) for a software house in Pakistan. It follows the structure of IEEE 29148.

The document is the contract between the business and the developer. A developer who never attended the discovery discussion must be able to build, test and deploy the system from this document and the approved proposal alone.

Intended readers:

| Reader | Uses this document to |
| --- | --- |
| Developer | Build the API, web app, database migrations and seed script |
| Tester | Derive test cases from requirement IDs and business rules |
| Business owner | Confirm that the system does what the company asked for |
| Company management (CEO, CTO, Finance head, HR) | Confirm approval rules, limits and permissions |
| Operations or IT staff | Understand backup, logging and deployment needs |

### 1.2 Scope

Outfitted IMS is one web system that tracks every asset, consumable and software license of the office, from purchase to disposal. It gives every employee a self-service way to request, return and report problems with equipment. It replaces informal requests to one IT support person with tracked requests that have approvals, history and alerts.

The delivered system is a complete, working system. Every module and every screen in this document is built. Nothing is stubbed, hidden or left for a later release. In this document "demo" only means the delivered system loaded with synthetic seed data (see 1.2.3).

#### 1.2.1 In scope

The system has 14 functional areas. Their requirement prefixes are in section 1.5.

1. Authentication, users, roles and the employee directory (AUTH).
2. Master data and settings: categories, custom fields, item models, vendors, departments, locations, kits and limits (MDS).
3. Asset register with tags, QR labels, status, location, holder, cost, warranty and full history (AST).
4. Assignments, shared laptop pool loans, returns, offboarding clearance and employee transfers (ASG).
5. Software licenses and subscriptions, tracked by seat (LIC).
6. Requests and rule-based approvals, including urgent requests and delegation (REQ).
7. Consumable stock for the store and floor pantries, with counts and adjustments (STK).
8. Maintenance tickets, repairs and preventive schedules (MNT).
9. Purchasing: purchase request, purchase order, goods receipt (PUR).
10. Disposal with data wipe record and Finance approval (DSP).
11. Notifications and scheduled jobs (NTF).
12. Reports and dashboards, including depreciation and book value (RPT).
13. Audit log (AUD).
14. Configurability: management changes categories, fields, roles, rules, kits and limits without a developer (CFG).

Hardware, furniture, facilities (ACs, fans, lights, water dispensers), consumables (tea, stationery, toner), software and subscriptions (Jira, Stripe, Claude Code, VPS plans) are all in scope.

Version 1.3 makes the following part of the scope, each with real requirements in the owning section: moving an asset between people, desks and floors (transfer and move); voiding a wrong assignment and reversing a wrong stock movement or goods receipt; closing a purchase order short and recording vendor returns; reassigning reports, department head and tickets when a leaver goes; employment type and contract end date; CSV import for users, vendors, locations, licenses and opening stock; license seat last-used date and reclaim; purchase quotations; sales tax and withholding tax on purchases; an in-app inbox and a "Waiting for me" block, because email is off by default; first-login password change, an unlock action and a "my sessions" list.

#### 1.2.2 Out of scope for version 1

| Item | Note |
| --- | --- |
| Mobile app | A responsive web page handles QR scan and My items |
| Google or Microsoft sign-in (SSO) | Local email and password only |
| HR or accounting system integration | Employees are entered by HR in the system |
| Automatic license sync from vendor APIs | IT grants access in the vendor tool by hand and ticks the seat in the app |
| Barcode scanner hardware | QR labels read by the browser camera only |
| Multiple offices | The `site` field and Location tree allow it later |
| Leased or rented items | The company owns everything |
| Automatic salary deduction | Recovery after loss or damage is an HR decision outside the system |
| Hosting decision | Not made. The system is deployable with Docker Compose on any Linux host the company chooses |
| Repair service contracts and annual maintenance contracts (AMC) | Owner decision: not tracked. No contract entity and no contract expiry alert. Only the asset warranty end date is tracked (BR-230) |
| Other currencies | PKR only. USD appears only as the price of a license, converted at a stored rate (BR-231) |
| Any interface language other than English | No Urdu or other UI. All text is kept in message files so a language can be added later. Urdu names in data are supported (NFR-LOC-08, NFR-LOC-11) |
| Offline use | Physical audit scans and all other actions need a network connection. There is no offline queue |

#### 1.2.3 Delivery model and build sequence

There is no delivery deadline and no reduced scope. Every module, screen, job, report and notification in this document is fully built, including purchasing, disposal, licenses, maintenance schedules, finance reports, CSV import, PO printing and email sending (email is switched on by configuring SMTP, see NFR-SEC-33 and A-17).

"Demo" means the delivered system loaded with synthetic seed data from one deterministic seed script. It is a complete, deployable system. A seed-reset command restores the seed data (NFR-BAK-07). It is blocked in production.

The build follows an ordered sequence of phases. A phase is finished when its requirements pass their tests. The phases carry no durations. MoSCoW priority (1.5.2) only sets the order of work inside a phase.

| Phase | Content |
| --- | --- |
| 1 | Foundation: repository, database, raw SQL integrity migration, audit log and hash chain, authentication, users, roles and permissions |
| 2 | Master data and settings, asset register, assignments and returns |
| 3 | Requests and approvals, consumable stock |
| 4 | Software licenses, maintenance, pool loans |
| 5 | Purchasing, disposal, depreciation |
| 6 | Reports, dashboards, notifications, scheduled jobs, hardening |

#### 1.2.4 Module summary and build order

Every module is Built. The MoSCoW column gives the build priority inside the phase.

| # | Module (prefix) | Status | Build phase | MoSCoW (build priority) |
| --- | --- | --- | --- | --- |
| 1 | Auth and users (AUTH) | Built | 1 | Must |
| 2 | Master data and settings (MDS, CFG), including role editor, approval rules, kits and CSV import | Built | 1 to 2 | Must |
| 3 | Asset register (AST) | Built | 2 | Must |
| 4 | Assignments, returns, transfers, loans and clearance (ASG) | Built | 2 and 4 | Must |
| 5 | Software licenses (LIC) | Built | 4 | Must |
| 6 | Requests and approvals (REQ) | Built | 3 | Must |
| 7 | Consumable stock (STK) | Built | 3 | Should |
| 8 | Maintenance, fault tickets and preventive schedules (MNT) | Built | 4 | Should |
| 9 | Purchasing (PUR) | Built | 5 | Should |
| 10 | Disposal (DSP) | Built | 5 | Should |
| 11 | Notifications and jobs (NTF), in-app inbox and email | Built | 6 | Should |
| 12 | Reports and dashboard (RPT), including finance reports and live book value | Built | 5 to 6 | Must (dashboard), Should (reports) |
| 13 | Audit log (AUD), written for every change, with screens | Built | 1 and 6 | Must |

Build order inside a phase: Must first, then Should, then Could. Section 9 of this document holds the detailed build sequence.

### 1.3 Definitions, acronyms and abbreviations

| Term | Definition |
| --- | --- |
| Asset | A physical item tracked one by one with a unique tag. An item is an asset if it has a serial number or costs more than PKR 10,000 (BR-109) |
| Consumable | An item tracked only as a quantity per location, for example tea, stationery, toner |
| License | A software product or subscription the company pays for, for example Jira, Stripe, Claude Code, a VPS plan |
| License seat | The right of one person (or one server owner) to use one license. Seats used can never exceed seats bought |
| Kit | A named list of item models and licenses, linked to a department or role, used to build joiner and mover requests |
| Assignment | A permanent link between an asset and one user or location, for example a workstation PC |
| Loan | A time-limited checkout of a shared pool asset (laptop or Mac) with an expected return date. Separate from Assignment |
| Loaner | A temporary replacement asset issued while the holder's item is in repair |
| Reservation | A place in the queue for a pool asset when none is free |
| Clearance | The sign-off that a leaver has returned or settled every item and seat. Needs IT and Admin sign-off |
| Mover | An employee who changes department, floor or manager on an effective date |
| Joiner | A new employee, added by HR with a start date |
| Leaver | An employee with a last working day, whose items and seats must be cleared |
| Book value | Purchase cost minus accumulated depreciation to date, never below salvage value |
| Salvage value | The estimated value of an asset at the end of its useful life. Book value never falls below it |
| Useful life | Number of months over which an asset depreciates, set per category and overridable per asset |
| Depreciation | Straight-line spread of cost minus salvage value over the useful life, counted in whole in-service months |
| In-service date | The date an asset first starts use. Depreciation counts months from it |
| Tag | The unique asset identifier printed on the QR label, format `OFT-<PREFIX>-<5 digits>` |
| Custom field | A management-defined extra field on a category, stored as JSON on the item |
| Approval chain | The ordered list of approvers saved on a request at submit time |
| Delegation | A dated window in which another user acts for an approver |
| Fallback approver | The user who approves when no rule matches or the approver is unavailable |
| Pantry | A floor stock location whose tea and similar items are served by the office boy |
| Office boy | Staff who serve pantry items to a floor. Not a system user. Served through an Admin or Store user |
| Goods receipt | Record of delivered items against a purchase order. Creates assets or adds stock |
| Disposal | The approved end of an asset's life: resale, donation, scrap or write-off. Kept forever |
| Data wipe | Sanitisation of a data-bearing device before disposal, recorded by method |
| ITAM | IT asset management, the practice of tracking IT assets through their lifecycle |
| SAM | Software asset management, tracking licenses and seats against entitlement |
| RBAC | Role-based access control. Permissions are held by roles, roles by users |
| SRS | Software requirements specification |
| FR | Functional requirement |
| NFR | Non-functional requirement |
| BR | Business rule |
| MoSCoW | Build-priority method: Must, Should, Could. Won't marks an exclusion that is not built. It orders the work, it does not cut scope |
| Demo | The delivered system loaded with synthetic seed data. It is a complete system, not a reduced one |
| Seed reset | A command that restores the synthetic seed data. Never allowed in production |
| Transfer | Moving an asset directly from one holder to another holder or location, closing one assignment and opening the next in one step |
| Void | Cancelling a wrong assignment or entry by marking it VOIDED with a reason. The row is never deleted |
| Short close | Closing a partly received purchase order because the vendor will not deliver the rest |
| Temporary password | A generated one-time password given to a new user or after an admin reset. It forces a change at first sign-in |
| Employment type | EMPLOYEE, INTERN, CONTRACTOR or CONSULTANT. Non-employees have a contract end date |
| Gross amount | An amount including sales tax. Approval bands use the gross amount (BR-204) |
| PKR | Pakistani rupee, the system currency |
| PKT | Pakistan Standard Time, Asia/Karachi, UTC+5, no daylight saving |
| RPO | Recovery point objective, the maximum data loss |
| RTO | Recovery time objective, the maximum time to restore service |
| JWT | JSON Web Token, used for the 15-minute access token |
| CSRF | Cross-site request forgery |
| ASVS | OWASP Application Security Verification Standard |
| WCAG | Web Content Accessibility Guidelines |
| ERD | Entity relationship diagram |
| DTO | Data transfer object, the validated shape of an API request |
| Working day | Monday to Friday excluding company holidays held in Settings (default, configurable) |
| Fiscal year | The financial year, 1 July to 30 June |
| Scope (OWN, TEAM, ALL) | Record-level limit on a permission: own records, direct reports' records, or all records |
| Soft delete | Marking master data as archived instead of removing the row |

### 1.4 References

| Ref | Document |
| --- | --- |
| [PROP] | Office Inventory Management System: requirements and solution proposal, 17 Dec 2026 (`/home/user/srs/proposal.md`), the approved proposal |
| [CONV] | SRS shared conventions (`/home/user/srs/conventions.md`) |
| [ISO19770] | ISO/IEC 19770, IT asset management systems (19770-1 processes, 19770-3 entitlement schema) |
| [ITIL4] | ITIL 4 IT asset management practice, AXELOS |
| [NIST800-88] | NIST SP 800-88 Rev. 1, Guidelines for Media Sanitization |
| [WCAG21] | Web Content Accessibility Guidelines 2.1, level AA, W3C |
| [IEEE29148] | ISO/IEC/IEEE 29148, Systems and software engineering: requirements engineering |
| [ASVS] | OWASP Application Security Verification Standard 4.0, level 1 |
| [OPENAPI] | OpenAPI 3 specification, generated by `@nestjs/swagger` at `/api/docs` |

### 1.5 Document conventions

#### 1.5.1 ID scheme

| Item | Format | Example |
| --- | --- | --- |
| Functional requirement | FR-<MOD>-NNN | FR-AST-012 |
| Business rule | BR-NNN | BR-041 |
| Non-functional requirement | NFR-<AREA>-NN | NFR-SEC-07 |
| Screen | SCR-NN | SCR-14 |
| Proposal acceptance ID | In brackets after an FR | [FR-04] |

Module codes: AUTH, MDS, AST, ASG, LIC, REQ, STK, MNT, PUR, DSP, NTF, RPT, AUD, CFG. Area codes: USA, ACC, PERF, SEC, REL, RET, BAK, AVL, MNT, LOG, plus LOC for localisation. Business rules added in version 1.3 start at BR-192 and sit in section 7.17. NFR numbering continues in each area.

IDs are never reused. A removed requirement keeps its ID and is marked withdrawn.

#### 1.5.2 Priority meanings

Priority is the order in which requirements are built. All requirements marked Must, Should or Could are delivered in the finished system.

| Priority | Meaning |
| --- | --- |
| Must | Built first in its phase. The system is not usable without it |
| Should | Built after the Must items of the phase. Important for the product |
| Could | Built last in the phase. Improves comfort or reach |
| Won't | Not built in version 1. Used only to record an exclusion, for example service contracts or an Urdu interface |

#### 1.5.3 The "(Settings)" marker

A value marked "(Settings)" or "configurable" is a policy stored in the Setting table (or in data such as categories and rules). Management changes it in the Settings area with the `settings.manage` permission, with no code change. The shown value is the seeded default. A change takes effect for new records and is audit logged. Changes never rewrite saved records, for example a saved approval chain.

#### 1.5.4 Wording

"Shall" marks a binding requirement. "Should" in a requirement text marks a recommendation. Entity names, enum values and permission codes are written in code format and match [CONV] exactly.

---

## 2. Overall description

### 2.1 Product perspective

Outfitted IMS is a new, standalone system. It replaces informal requests sent to the IT support person by chat or in person. There is no earlier system to migrate from. No inventory list exists, so the demo system uses synthetic seed data. Go-live starts with a physical audit and CSV import of users, vendors, locations, licenses, assets and opening stock (BR-226).

System context:

| Component | Role |
| --- | --- |
| Web app (Next.js App Router, Tailwind) | Browser UI for all users. Server-rendered shell with client data tables |
| API (NestJS modular monolith) | All business logic, validation, authorisation and scheduled jobs. Documented with Swagger at `/api/docs` |
| PostgreSQL 16 | Single source of truth. Holds database-level integrity rules (partial unique indexes, CHECK constraints, triggers, sequences) |
| File storage | Local disk volume for attachments (invoices, photos, certificates, quotes), outside the web root, served only through an authenticated endpoint. An optional virus-scan hook is available (NFR-SEC-41) |
| SMTP server | Optional. Email is off by default (`MAIL_DRIVER=log`). When SMTP is configured, the same notifications are also sent by email. The in-app inbox and the "Waiting for me" dashboard block are the primary channel (BR-227) |
| Reverse proxy | Provides HTTPS if the system is deployed |
| Browser camera | Reads QR codes on the scan page. No native app |

The repository has two apps (`api`, `web`) in a pnpm workspace. Web API types are generated from the OpenAPI spec with `openapi-typescript`.

Users reach the web app over the office network or the internet (decided at deployment). The web app calls the API under `/api/v1`. The API alone talks to PostgreSQL and file storage.

### 2.2 Business problems and objectives

| Problem today | Business impact | System objective |
| --- | --- | --- |
| No record of what the company owns or where it is | Lost or idle equipment, duplicate buying, no audit trail | Asset register with unique tag, location and owner for every item |
| Requests go informally to one IT person | Lost requests, no priority, no approvals, single point of failure | Request tickets with status, approvals and history |
| No record of who holds what | Equipment walks out with leaving staff | Assignment history and a return checklist at offboarding |
| Repairs and faults are not logged | Repeat failures unnoticed, warranty claims missed | Maintenance tickets tied to each asset and its warranty |
| Consumables run out without warning | Office runs out of tea, toner, paper | Stock levels with reorder points and low-stock alerts |
| Purchasing process is unknown | Spend is not visible or approved | Purchase requests and orders with approval |
| Asset value is unknown | Finance cannot report book value or plan replacements | Purchase cost, depreciation and end-of-life reports |

Scale: 100 to 200 employees, one building, 3 floors. A standard workstation has 7 tracked items (2 monitors, tower PC, desk, chair, webcam, headset). The office holds roughly 1,000 to 1,500 workstation items plus laptops, Macs, ACs, fans, lights, water dispensers and consumables.

Success measures (KPI targets):

| Metric | Target | How measured |
| --- | --- | --- |
| Approvals decided within 2 working days | 95% | Submit and decision timestamps on the approval report |
| Register accuracy at physical audit | 98% or better | Items found in the right place divided by items counted |
| Stock-outs of tracked pantry items | 0 per month | Days with quantity zero, from the stock ledger |
| Time for an employee to raise a request | Under 1 minute | Timed in the acceptance script on the seeded system |
| Leaver clearance done by last working day | 100% | Clearance date against last working day in the leaver report |
| Unused paid license seats | Under 5% | Seats bought minus seats assigned, from the license report |

### 2.3 User classes and characteristics

Roles are seeded and editable data. A user can hold several roles. Every user implicitly has EMPLOYEE permissions.

| Role | Who | Approx. count | Tech skill | Main goals | Frequency of use |
| --- | --- | --- | --- | --- | --- |
| EMPLOYEE | All staff | 100 to 200 | Mixed, from basic to expert | See own items and seats, raise requests, report faults, start returns, acknowledge handovers, borrow a pool laptop | A few times a month |
| MANAGER | Team leads, department heads, CTO, CEO (the CEO also holds SUPER_ADMIN) | 15 to 30 | Medium to high | Approve team requests, see team equipment, department heads approve purchases | Several times a week |
| HR | HR team | 2 to 4 | Medium | Add joiners, set last working days, record movers, track clearance | Weekly, daily at hiring peaks |
| IT_ASSET_MANAGER | IT support | 2 to 4 | High | Manage IT assets and licenses, assign and collect, repair tickets, audits | Daily, all day |
| ADMIN_STORE | Office admin and store keeper | 1 to 3 | Medium | Furniture, facilities and consumable stock, bulk pantry issue, goods receipt | Daily |
| FINANCE | Accounts, led by the Finance head | 2 to 4 | Medium | Approve purchases above limit and all disposals, see cost, spend and depreciation | Weekly |
| SYSTEM_ADMIN | System administrators | 1 to 2 | High | Users, roles, categories, locations, settings and other technical configuration, audit log, unlock accounts, session control. Holds 50 of the 53 permission codes: all except the three protected Super Admin codes (BR-194) | Weekly |
| SUPER_ADMIN | Super Admin (Executive): the CEO | 1 to 2 | Medium | See everything including cost, reports and the full audit log. Approve at any step of any chain. Executive override with a reason. Grant and remove any role, including SYSTEM_ADMIN and SUPER_ADMIN (two-person rule). View settings without changing them | Weekly |

The system has eight seeded roles. SUPER_ADMIN is the top of the operational hierarchy and is a system role like SYSTEM_ADMIN: seeded, editable within the protections of BR-176, never deletable. Its hard limits are in 7.16: nobody edits audit records, nobody approves their own request, and nobody acts under another name. Day-to-day technical configuration stays with SYSTEM_ADMIN.

Office boy: serves pantry items on each floor. He is not a system user and has no login. Admin or Store staff record bulk pantry issues to him by name as the recipient, and unused stock returns to the store through a recorded transfer.

Approver positions are resolved from data: LINE_MANAGER, DEPT_HEAD, FINANCE_HEAD, CTO, CEO and FALLBACK. See [CONV]. The fallback approver must be an active user who can decide approvals, and is seeded as the Finance head (BR-195).

Employment type: a user is an EMPLOYEE, INTERN, CONTRACTOR or CONSULTANT. Interns, contractors and consultants have the same roles and screens as employees but carry a contract end date. HR is alerted 14 days before it and the leaver flow starts on that date (BR-215). They can never be a line manager, department head or named approver position.

User characteristics that affect design:

- Most employees use the system rarely. Forms need at most 5 fields and clear wording.
- IT and Admin work on lists all day. Tables need search, filters, keyboard use and CSV export.
- Managers act on approvals from a phone or laptop. The approvals inbox must work at 360 px width.
- Language is English. Some staff read English as a second language, so labels use plain words.
- Email is off by default. Every role dashboard has a "Waiting for me" block for approvals, clearances, acknowledgements and reminders, and the bell inbox keeps the alerts (BR-227).
- A new user signs in once with a generated temporary password and must change it before doing anything else (BR-200).

### 2.4 Operating environment

| Area | Requirement |
| --- | --- |
| Browsers | Latest 2 versions of Chrome, Edge, Firefox and Safari on desktop. Safari on iOS 15 and later. Chrome on Android 10 and later (NFR-USA-12) |
| Screens | Desktop first. Responsive down to 360 px for the QR scan page and My items page. Other pages usable at 768 px and above |
| Camera | QR scan needs a browser with camera access over HTTPS (localhost allowed in development) |
| Server OS | Linux with Docker and Docker Compose |
| Containers | Three: web, api, postgres. An optional fourth (virus scanner) when `ATTACH_SCAN=on` |
| Database | PostgreSQL 16 |
| Runtime | Node.js 20 LTS |
| Package manager | pnpm workspaces |
| Time zone | Server stores UTC. Business logic and display use Asia/Karachi |
| Network | HTTPS through a reverse proxy when deployed. Outbound SMTP only when email is switched on |

### 2.5 Design and implementation constraints

| ID | Constraint |
| --- | --- |
| C-01 | Stack is fixed: NestJS, Next.js App Router, Tailwind CSS, PostgreSQL, Prisma, Jest, Supertest, Swagger |
| C-02 | Web only. No mobile app |
| C-03 | Local email and password authentication. No SSO in version 1 |
| C-04 | Single office, one building, 3 floors. The data model keeps a `site` field and a Location tree for later growth |
| C-05 | Currency is PKR with `Decimal(14,2)`. Licenses may be priced in USD with a stored exchange rate |
| C-06 | There is no fixed delivery date. The system is built in the ordered phases of 1.2.3 and every module is fully built. Schema changes are made by new forward-only migrations |
| C-07 | The demo system runs on one deterministic synthetic seed script (`SEED_MODE`: full by default in development and demo with 150 employees and 1,200 assets, small when `NODE_ENV=test` with about 30 employees and 120 assets, none in production). The same names and values load on each run, with new ids |
| C-08 | Integrity rules that Prisma cannot declare are added by a raw SQL migration in Phase 1, together with the database roles and grants (NFR-SEC-44) |
| C-09 | No fixed list of the company's items in code. Items, categories and rules are data |
| C-10 | Hosting is undecided. The project must be deployable with Docker Compose when asked |
| C-11 | The company owns every asset. No lessor return flow |
| C-12 | English UI only. Dates DD MMM YYYY, money with thousands separators |
| C-13 | PKR is the only company currency. USD is accepted only as a license price with a stored exchange rate. No other currency and no multi-currency accounting |
| C-14 | No repair service contract or AMC tracking. Warranty end date is the only coverage date kept (BR-230) |
| C-15 | Text is kept in message files. No second UI language is built |

### 2.6 Assumptions and dependencies

Source column: Company means the company answered. Proposed means the proposal chose standard practice.

| ID | Assumption or decision | Source | Effect if wrong |
| --- | --- | --- | --- |
| A-01 | There is no fixed deadline. The full system is built in phases (1.2.3) and is deployable with Docker Compose if asked | Owner decision, version 1.3 | Re-plan the build sequence |
| A-02 | No inventory list exists. The delivered system carries synthetic seed data. Go-live starts with a physical audit and CSV import (BR-226) | Company | CSV import files must be prepared by the company |
| A-03 | The company owns everything. No leased items | Company | A lessor return flow would be needed |
| A-04 | Laptops and Macs are a shared pool with loans. Workstation PCs are permanently assigned | Company | Pool rules change |
| A-05 | No repair service contracts and no AMC. In-house repair first. Outside shops are recorded as vendors. The system does not track contracts (BR-230) | Company, owner decision | Add contract tracking |
| A-06 | Pantry items are issued in bulk per floor to the office boy. No per-employee pantry requests | Company | Per-person consumable requests needed |
| A-07 | Approvers are department heads, Finance head, CTO and CEO. Limits are the defaults in [CONV]. The CEO also holds SUPER_ADMIN and may approve at any step or use an executive override | Proposed, limits to be confirmed. Super Admin role approved by the owner (version 1.2) | Edit approval rules in Settings |
| A-08 | An item is an asset if it has a serial number or costs more than PKR 10,000 | Proposed | Change the threshold in Settings |
| A-09 | Straight-line depreciation with useful lives of 36, 60, 84 and 96 months | Proposed | Change category life |
| A-10 | Every product-team employee gets a Claude Code plan and a VPS plan. The full subscription list is unknown, so the seed uses a sample list (Jira, Stripe, Slack) | Company | Edit licenses and kits |
| A-11 | HR starts joiner and leaver flows. IT and Admin fulfil them | Company | Change permissions |
| A-12 | Loss and damage: normal wear and accidents are written off after the line manager and then the Finance head approve, for any value. Negligence or repeated loss goes to HR. No automatic charge | Proposed, owner decision 1.3 | Change loss rules |
| A-13 | Currency PKR, time zone Asia/Karachi, fiscal year July to June | Company, Proposed | Change Settings |
| A-14 | Tag format `OFT-<PREFIX>-<5 digits>` and our own QR labels | Proposed | Change tag format in Settings |
| A-15 | Hosting, SMTP server and who owns the vendor accounts are not yet decided | Open | Needed only at deployment |
| A-16 | The CEO is the only Super Admin at start. A second Super Admin (for example a board-designated deputy) can be added later through the two-person rule. If the CEO requests something, the Finance head decides it, and the fallback approver covers the case where the Finance head cannot | Owner decision, version 1.2 | Name another person in `approver.financeHead` or `approver.fallback` |
| A-17 | Email is off by default (`MAIL_DRIVER=log`). People work from the in-app inbox and the "Waiting for me" block. Approvers who never sign in are reached by escalation after 4 working days | Proposed | Configure SMTP and enable email |
| A-18 | The company uses PKR only. USD license prices are converted with the rate in Setting `fx.usdToPkr`, copied to each license | Company | Add currency handling |
| A-19 | No Urdu interface. Staff use English screens. Urdu names in data and on printed labels are supported | Company | Add a language file and layout work |
| A-20 | Physical audit scans need a network connection. There is no offline mode | Proposed | Add an offline queue |
| A-21 | Interns, contractors and consultants have an employment type and a contract end date. HR enters the end date | Proposed | Change the HR form |
| A-22 | Approval bands compare the gross amount (with sales tax). Withholding tax is recorded at goods receipt and does not change the band | Proposed, to be confirmed by Finance | Change the amount basis in Settings |
| A-23 | Audit hash chain verification proves that rows were not changed through the application or by a person without the signing key. It cannot, alone, prove that a database administrator with the key did nothing. The daily head export closes most of that gap (NFR-LOG-19, NFR-LOG-20) | Proposed | Add external log storage |

Dependencies:

| ID | Dependency |
| --- | --- |
| D-01 | A host that runs Docker for deployment (decided later) |
| D-02 | A company SMTP server for email alerts (optional, needed only to switch email on) |
| D-03 | A list of real subscriptions and seat counts before go-live |
| D-04 | A common-password list file bundled with the API for password checks |
| D-05 | Printer access for QR label sheets (browser print) |
| D-06 | A signing key for the audit hash chain, held outside the database, and a place the database administrator cannot write for the daily audit head export (log shipper, mailbox or append-only file) |
| D-07 | Files for CSV import (users, vendors, locations, licenses, assets, opening stock) prepared by the company before go-live |

### 2.7 Configurability principle

Nothing about the company's items is hardcoded. The code knows general concepts: asset, consumable, license, location, request, approval and lifecycle status. Everything else is data that management sets in a Settings area.

| Management can change (data) | Fixed in code |
| --- | --- |
| Categories and item types, including whether each is asset, consumable or license | The three CategoryKind values |
| Custom fields per category (TEXT, NUMBER, DATE, DROPDOWN, BOOLEAN; required or not) | The five CustomFieldType values |
| Locations and departments | The Location tree mechanism |
| Roles and which permissions each holds | The list of permission codes |
| Approval rules: conditions, ordered chain of approvers, priority, active flag | The approver types and the engine behaviour (sequential steps, no self-approval, snapshot) |
| Kits and which department or role gets them | The joiner and mover flow mechanics |
| Limits and alerts: asset threshold, reorder points, warranty and renewal lead days, loan period, urgent limit, stock adjustment limit, quotes limit, void window, reclaim days, ticket auto-close and reopen days, USD rate | The existence of the limit, not its value |
| Useful life, depreciation inputs, tag prefix per category | Straight-line method and the formula |
| Request types and their forms | The RequestKind enum values and the RequestStatus lifecycle |
| Named approvers (`approver.financeHead`, `approver.cto`, `approver.ceo`, `approver.fallback`) | The approver position names |

Guard rails so flexibility cannot break the data:

1. A category, field, location, vendor or model that is used can be archived but not deleted.
2. A custom field with saved values cannot change type. It can be archived.
3. Lifecycle statuses (AssetStatus, RequestStatus, LoanStatus and the others in [CONV]) are fixed, because reports, audits and database constraints depend on them.
4. Only users with `settings.manage` can change configuration. The last System Admin and the `settings.manage` permission can never be removed. Changes to the named approvers and to approval rules need a second person to confirm (BR-197). The fallback approver must be a user who can decide approvals (BR-195). A Super Admin can view settings (`settings.read`) but cannot change technical configuration (BR-189). The protected permissions of BR-176 cannot be given to other roles, and the last active Super Admin can never be removed (BR-187).
5. Every configuration change writes an audit log row with before and after values.
6. Changes apply to new records only. Saved approval chains, closed requests and past depreciation are not recalculated.
7. A setting value is validated against its type and range before saving (for example a percentage is 0 to 100, a threshold is not negative).

---

## 3. Functional requirements

Conventions used in this section.

- Priority is Must, Should or Could (MoSCoW). It sets the build order only: every requirement in this section is built and delivered in the full system. No requirement is deferred or left as a placeholder.
- The Permission column holds a code from the conventions list. Where scope applies, the code is evaluated through `scopeFor` as OWN, TEAM or ALL. The Employee role holds the OWN scope on its own records.
- Ref holds the proposal acceptance ID (for example [FR-04]) or the business-rule area it comes from. A dash means the requirement was added by this SRS as standard practice.
- "(default, configurable)" marks a policy stored in a Setting row that management can change.
- Errors use the shape `{statusCode, code, message, details}`. A validation failure returns 400 `VALIDATION_FAILED`. A uniqueness or state clash returns 409 `CONFLICT`.
- Every state-changing operation described below writes an AuditLog row in the same database transaction (see 3.14).

### 3.1 Authentication and users (AUTH)

Handles login, session tokens, password policy, the user and employee directory and the HR employee-event flows that create joiners, leavers and movers. Main actors: all employees, HR, System Admin, Super Admin.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-AUTH-001 | The system shall authenticate a user with email and password and set the cookies `access_token` (15 minutes) and `refresh_token` (7 days), both httpOnly and SameSite=Lax. The `refresh_token` cookie path is `/api/v1/auth` so that logout, change-password and the session list can identify the session. | Must | none (public) | NFR Security |
| FR-AUTH-002 | The system shall store passwords only as argon2 hashes and shall reject passwords shorter than 10 characters or found in a common-password list. | Must | none | NFR Security |
| FR-AUTH-003 | The system shall return the same generic error and similar response time for an unknown email and a wrong password. | Must | none | NFR Security |
| FR-AUTH-004 | The system shall rate limit login and password reset per IP address and per email and IP pair, and return 429 after the configured number of failures (default, configurable: login 5 per 15 minutes per email and IP pair and 20 per 15 minutes per IP; password reset 3 per hour per email and 10 per hour per IP). A stranger must not be able to keep one person out from other addresses: the per-email counter counts only failures from the same IP. After 10 failed logins in 30 minutes from any addresses the account locks for 15 minutes with 423 `ACCOUNT_LOCKED`, except an account that holds an admin role (SYSTEM_ADMIN, SUPER_ADMIN), which gets an increasing delay (1, 2, 4 up to 15 minutes) and never a hard lock. A lock or delay notifies the account owner and can be cleared by an admin (FR-AUTH-030). | Must | none | NFR Security |
| FR-AUTH-005 | The system shall rotate the refresh token on every use, store only its hash in `RefreshToken`, and revoke the whole token family if a used token is presented again after a grace period. A token that was replaced less than 10 seconds ago and is presented again (parallel requests from several tabs) returns the same new token pair instead of counting as reuse. The web client sends one refresh at a time (single flight). | Must | none | NFR Security |
| FR-AUTH-006 | The system shall clear both cookies and revoke the current `RefreshToken` on logout. The session is identified by the refresh cookie, which is sent to `/api/v1/auth/*`. | Must | none | - |
| FR-AUTH-007 | The system shall reject any state-changing request whose Origin header is not on the configured allowlist with 403 `FORBIDDEN`. | Must | none | NFR Security |
| FR-AUTH-008 | The system shall let a user request a password reset by email and shall create a single-use `PasswordResetToken` that expires after 30 minutes and shall show the same message whether or not the email exists. When `MAIL_DRIVER` is `log` (no SMTP) nothing is delivered to the user: the reset link is written to the server log only when `NODE_ENV` is development or test, never in production, and the screen tells the user to ask HR or an admin for a reset (FR-AUTH-029). Accounts that hold SYSTEM_ADMIN or SUPER_ADMIN can use the emailed link only when mail is configured. | Must | none | NFR Security |
| FR-AUTH-009 | The system shall refuse login for users whose `EmployeeStatus` is INACTIVE or whose account is deactivated. | Must | none | Data and privacy |
| FR-AUTH-010 | The system shall let a user change their own password after supplying the current password, and shall revoke all their other refresh tokens. | Should | none | - |
| FR-AUTH-011 | The system shall protect every route with a global permission guard that reads `@RequirePermission(code)` and shall return 403 `FORBIDDEN` when the user lacks the code. | Must | all | [FR-31] |
| FR-AUTH-012 | The system shall cache a user's effective permissions for at most 60 seconds and refresh the cache immediately when that user's roles or any role's permissions change. The same cache entry holds the user's `status` and `tokenVersion`, and the guard rejects a deactivated user or a revoked session with 401 within 60 seconds even while the 15-minute access token is still valid. | Should | none | Architecture |
| FR-AUTH-013 | The system shall provide `scopeFor(user, permission)` that returns OWN, TEAM or ALL and turn it into a database filter used by every list query. TEAM means users whose `managerId` equals the caller. | Must | all | Roles |
| FR-AUTH-014 | The system shall let HR, System Admin and Super Admin create, edit and deactivate users with name, unique email, employee code, department, manager, floor (required, its own field) and optional desk location (independent of the floor, because desks move between floors), status, employment type and contract end date (FR-AUTH-033), joined date and left date. Deactivation is refused while the departure checklist of FR-ASG-047 is open. | Must | `users.manage` or `employees.manage` | Roles |
| FR-AUTH-015 | The system shall reject a manager assignment that would create a cycle (a user as their own direct or indirect manager). | Must | `employees.manage` | - |
| FR-AUTH-016 | The system shall show an employee directory with search by name, code, email, department and floor, limited to fields allowed by the caller's permission (Employees R own profile, R team, R all). | Must | `employees.read` | Roles |
| FR-AUTH-017 | The system shall never delete a user. A leaver account is deactivated and kept. | Must | `employees.manage` | Data and privacy |
| FR-AUTH-018 | The system shall assign and remove roles on a user through `UserRole` and shall refuse to remove the last remaining SYSTEM_ADMIN role holder or the last remaining SUPER_ADMIN role holder. | Must | `users.manage` | Guard rails |
| FR-AUTH-019 | The system shall anonymise the name, email, phone and employee code of a leaver 3 years after the left date (default, configurable) while keeping their asset history links. | Should | system job | Data and privacy |
| FR-AUTH-020 | The system shall let HR create an `EmployeeEvent` of type JOINER, LEAVER or MOVER with an effective date and the behaviours described in 3.5. | Must | `employees.manage` | [FR-05] [FR-06] [FR-08] |
| FR-AUTH-021 | The system shall allow a user to hold several roles and shall apply the union of their permissions, taking the widest scope per permission code. | Must | `users.manage` | Roles |
| FR-AUTH-022 | The system shall return the caller's profile, roles, permissions and menu entries from `GET /api/v1/auth/me` so the web app shows only menus the user may use. | Must | none | NFR Usability |
| FR-AUTH-023 | The system shall let a Super Admin grant and remove any role on any user, including SYSTEM_ADMIN and SUPER_ADMIN. A grant or removal of SYSTEM_ADMIN or SUPER_ADMIN is not applied at once: it creates a `PendingAdminChange` that follows the two-person rule of FR-AUD-026 and returns 202. Other roles are applied directly. | Must | `users.manage` | Super Admin, BR-186 |
| FR-AUTH-024 | The system shall refuse any change that would leave no ACTIVE user holding SUPER_ADMIN (deactivate, role removal, demotion), return 409 `CONFLICT` and write a `user.role.change.denied` row. | Must | `users.manage` | Guard rails, BR-187 |
| FR-AUTH-025 | The system shall refuse to grant SUPER_ADMIN or SYSTEM_ADMIN to the user who asks for the change, and shall refuse the same user as proposer and confirmer, with 422 `BUSINESS_RULE` (`details.rule` BR-188). Only a holder of `superadmin.manage` may propose a change to SUPER_ADMIN. | Must | `users.manage` | Guard rails, BR-186, BR-188 |
| FR-AUTH-026 | The system shall accept `roleIds` on `POST /api/v1/users` and `PATCH /api/v1/users/{id}` only from a caller who holds `users.manage`, and only for roles that caller may grant. SYSTEM_ADMIN and SUPER_ADMIN can never be set through these calls: they go through the two-person admin change (FR-AUD-026). A user created by HR with only `employees.manage` receives the EMPLOYEE role alone. A refused role returns 422 `BUSINESS_RULE` (`details.rule` BR-188) and writes `user.create.denied`. | Must | `users.manage`, `employees.manage` | Guard rails, BR-188 |
| FR-AUTH-027 | The system shall give every new user (created by hand, by joiner event or by CSV import) a generated one-time temporary password of at least 14 characters, store only its argon2 hash, set `mustChangePassword` true and ignore any password in the request body. The temporary password is shown once on screen to the HR or admin who created the account, never again, and never written to a log or audit row. When SMTP is configured it is emailed to the user instead and not shown. | Must | `users.manage`, `employees.manage` | First login |
| FR-AUTH-028 | The system shall enforce a password change at first login: while `mustChangePassword` is true the API allows only `POST /api/v1/auth/change-password`, `POST /api/v1/auth/logout` and `GET /api/v1/auth/me` and returns 403 `PASSWORD_CHANGE_REQUIRED` for every other route, and the web app redirects to the change-password screen. The new password must differ from the temporary one and meet FR-AUTH-002. On success the flag is cleared and all other sessions of the user are revoked. | Must | none | First login |
| FR-AUTH-029 | The system shall let a holder of `users.manage` reset another user's password through `POST /api/v1/users/{id}/reset-password` with a reason. The reset issues a new one-time temporary password (FR-AUTH-027), sets `mustChangePassword`, revokes all sessions of the target, notifies the target and writes `auth.password.reset.admin`. When `MAIL_DRIVER` is `log` the temporary password is shown once on screen to the authorised admin and never written to a log in production. For an account that holds SYSTEM_ADMIN or SUPER_ADMIN the reset is refused as a direct action and goes through the two-person flow of FR-AUD-026 (change type PASSWORD_RESET); its result is never shown on screen and is delivered only by email. | Must | `users.manage` | Guard rails, BR-188 |
| FR-AUTH-030 | The system shall let a holder of `users.manage` unlock a locked or delayed account through `POST /api/v1/users/{id}/unlock` with a reason, clear the failure counters and `lockedUntil`, notify the account owner and write `auth.account.unlock`. The users screen shows a locked badge and the unlock action. | Must | `users.manage` | Roles |
| FR-AUTH-031 | The system shall let every user list their own active sessions (`GET /api/v1/auth/sessions`: device, IP, signed in at, last active, current marker), sign out one other session (`DELETE /api/v1/auth/sessions/{id}`) and sign out all other sessions (`POST /api/v1/auth/sessions/revoke-others`). A holder of `users.manage` can revoke every session of another user with a reason (`POST /api/v1/users/{id}/revoke-sessions`), for example after a suspected compromise. | Must | none (own), `users.manage` (others) | NFR Security |
| FR-AUTH-032 | The system shall store `lastActivityAt` on each `RefreshToken` and refuse a refresh when the session has been idle longer than Setting `session.idleMinutes` (default, configurable: 30), so the idle timeout is enforced by the server and not only by the browser. | Should | none | NFR Security |
| FR-AUTH-033 | The system shall store on each user an `employmentType` (EMPLOYEE, INTERN, CONTRACTOR, CONSULTANT; default EMPLOYEE) and, for any type other than EMPLOYEE, a required `contractEndsAt` date on or after the joined date. The employment type shows in the directory, the joiner form and reports, and a Kit may list the employment types it applies to; the joiner form warns when the chosen kit does not apply. | Must | `employees.manage` | Roles |
| FR-AUTH-034 | The system shall run the contract expiry check in its own daily job `contract-expiry` (not in `employee-events`). It shall send CONTRACT_ENDING to HR and the line manager 14 days before `contractEndsAt` (Setting `contract.alertDays`, default, configurable) once per user per threshold, and on `contractEndsAt` create a LEAVER event with that date as last working day when none is open. HR may extend the contract with a new date and a reason, which closes the automatic event before it starts. | Must | system, `employees.manage` | Roles |
| FR-AUTH-035 | The system shall let HR change the department of up to 200 selected users in one action (`POST /api/v1/users/bulk-department` with `userIds`, `departmentId`, `reason`), so a department can be archived. Each user change is validated and audited; if any user fails, nothing is changed and the failures are listed. | Should | `employees.manage` | Data model |
| FR-AUTH-036 | The system shall show HR a read-only organisation tree (`GET /api/v1/employees/tree`) built from `managerId`, with search, department filter and a list of users with no manager, users whose manager is inactive and any cycle found, so HR can check the hierarchy before an import or a departure. | Could | `employees.read` (ALL) | Roles |

Validation rules.

| Field | Rule |
| --- | --- |
| email | Required, valid format, unique case-insensitive among all users including inactive, maximum 254 characters. |
| password | 10 to 128 characters (user chosen at change-password or reset), not in the common-password list, not equal to the email local part. |
| name | Required, 2 to 100 characters. |
| employee code | Required, unique, 3 to 20 characters of letters, digits and hyphen. |
| managerId | Optional only for CEO and root users; must reference an ACTIVE user other than the user. |
| temporary password | Generated by the server (14 or more characters); never accepted from the client; shown once. |
| employmentType, contractEndsAt | `contractEndsAt` required and on or after the joined date for INTERN, CONTRACTOR and CONSULTANT; optional for EMPLOYEE. |
| roleIds on create | Only roles the caller may grant; never SYSTEM_ADMIN or SUPER_ADMIN. |
| joined date | Required for JOINER; left date must be on or after joined date. |

Alternative flows.

1. Wrong password: 401 `INVALID_CREDENTIALS`, failure counter incremented, audit row written for the failed attempt without the password.
2. Expired access token with a valid refresh token: the web app calls `POST /api/v1/auth/refresh` once, retries the original request, and redirects to login if refresh fails.
3. Duplicate email on user create: 409 `CONFLICT` naming the field.
4. A user whose `mustChangePassword` is true calls any other route: 403 `PASSWORD_CHANGE_REQUIRED` and the web app shows the change-password screen.
5. HR or an admin creates a user while mail is off: the temporary password is shown once with a copy button and a warning that it cannot be shown again; a lost password is replaced by a reset (FR-AUTH-029).
6. An admin asks to reset the password of a SYSTEM_ADMIN or SUPER_ADMIN account: 202 and a pending admin change; no password or link appears on screen.
7. The same refresh token arrives twice within 10 seconds: both calls receive the same new pair; after 10 seconds a second use revokes the family.

### 3.2 Master data and settings (MDS)

Holds the reference data every other module uses: departments, locations, vendors, item models, and the key-value Setting store. Categories, custom fields, roles, rules, kits and request types are in 3.3. Main actors: System Admin, IT and Admin staff for item models and vendors.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-MDS-001 | The system shall let a user with `settings.manage` create, rename, archive and restore departments, each with a unique active name and an optional `headId` that references an ACTIVE user. | Must | `settings.manage` | Data model |
| FR-MDS-002 | The system shall maintain `Location` as a tree (site, building, floor, room or area, desk) with a `parentId`, a `site` field and a unique active name among siblings. | Must | `settings.manage` | Data model |
| FR-MDS-003 | The system shall refuse a location move that would make a location its own descendant. | Must | `settings.manage` | - |
| FR-MDS-004 | The system shall create and maintain `Vendor` records with name, contact, phone, email, tax number (NTN), payment terms and notes, unique by active name, and allow attachments (certificate, contract, NTN proof) on a vendor. | Must | `vendors.manage` | Data model |
| FR-MDS-005 | The system shall create and maintain `ItemModel` records with category, manufacturer, model name, specs, unit, `isSerialised`, `isRequestable`, reorder point (consumables only), default unit cost and custom field values. | Must | `catalogue.manage` | Data model |
| FR-MDS-006 | The system shall show a catalogue of active item models that employees can request from, filtered by category kind and name search. | Must | `requests.create` | Key workflows 1 |
| FR-MDS-007 | The system shall archive master data (departments, locations, vendors, item models, categories, custom fields) instead of deleting it, set `archivedAt`, hide archived rows by default and keep references from existing records. | Must | `settings.manage` | [FR-30] |
| FR-MDS-008 | The system shall enforce unique names among active rows with partial unique indexes, so an archived name can be reused. | Must | `settings.manage` | Integrity |
| FR-MDS-009 | The system shall refuse to archive a location that holds an asset, an open assignment or a StockLocation with stock above zero, and shall return the blocking records. | Must | `settings.manage` | - |
| FR-MDS-010 | The system shall store policies and limits in `Setting` rows (key, JSON value, `valueType`, description, `categoryId` optional; the keys are listed in section 4.3, Setting) with company default and per-category override, and shall resolve a value as category override first, then company default. | Must | `settings.manage` | Configurable |
| FR-MDS-011 | The system shall seed all key defaults named in the proposal as Setting rows, including asset threshold, urgent limit, reminder and escalation days, loan days, ladder days, adjustment limits, alert lead days, repair-or-replace percent, useful life and retention. | Must | `settings.manage` | Business rules |
| FR-MDS-012 | The system shall validate each Setting against a typed schema (integer, decimal, boolean, user id, list) and reject a value of the wrong type. | Must | `settings.manage` | - |
| FR-MDS-013 | The system shall store the approver positions `approver.financeHead`, `approver.cto`, `approver.ceo` and `approver.fallback` as user ids and shall refuse to save an id of an inactive user. The fallback approver (`approver.fallback`) must also be a user who can decide approvals: an active holder of `requests.approve` and of `purchases.approve`, `disposals.approve` and `stock.approve`. The seeded fallback is the Finance head, not the System Admin. A change to any `approver.*` key follows FR-CFG-032. | Must | `settings.manage` | Roles |
| FR-MDS-014 | The system shall allow the seeded default currency PKR and the company time zone Asia/Karachi to be read from Setting and used by all date and money formatting. | Should | `settings.manage` | Product |
| FR-MDS-015 | The system shall export any master data list as CSV with the same filters as the screen, using the export rules of FR-MDS-025. | Must | read permission of the list | Frontend |
| FR-MDS-016 | The system shall keep a `TagSequence` row per category tag prefix and allocate tags from it with a database sequence, never "highest plus one". | Must | system | Integrity |
| FR-MDS-017 | The system shall store a per-category tag prefix of 2 to 6 uppercase letters or digits, unique among active categories, and format tags as `OFT-<PREFIX>-<5 digits>`. | Must | `settings.manage` | Decisions |
| FR-MDS-018 | The system shall let a user attach files to an owner record through `Attachment`, limited to 10 MB and 20 files per owner, with a `kind` (INVOICE, QUOTE, CERTIFICATE, CONTRACT, PHOTO, PROOF, OTHER). Allowed types are PDF, PNG, JPEG and WEBP only, checked by file content (magic bytes), stored under a random name outside the web root; the original file name is kept as data and returned only in the download header. The owner type is resolved through a fixed registry of record types, and the parent's scope check runs on upload as well as on download. When `ATTACH_SCAN=on` each file passes an antivirus check (ClamAV) before it is stored. | Must | `attachments.manage` (or write permission on the owner, or creator of the owner) | Architecture |
| FR-MDS-019 | The system shall serve an attachment only through an authenticated endpoint as a download, after checking read permission on the owner record. An attachment of kind INVOICE or QUOTE additionally needs `assets.cost.read` or `reports.finance`, so a holder who can read an asset but not its cost cannot read its invoice. Every download of an INVOICE is audited (`attachment.view.invoice`). | Must | owner read permission, plus `assets.cost.read` or `reports.finance` for INVOICE and QUOTE | Architecture |
| FR-MDS-020 | The system shall provide one shared CSV import service for users, vendors, locations, licenses, opening stock and assets (FR-AST-024). Each import takes a UTF-8 CSV with a header row (at most 5,000 rows and 5 MB, Setting `import.maxRows`), has a downloadable template, and runs in two steps: a mandatory dry run (`dryRun` true) that validates every row and returns counts of rows to create, update and reject without writing anything, then a real run that is accepted only for the same file (matched by hash) that passed a dry run in the last 60 minutes. The real run is all or nothing: one invalid row stops the whole import. | Must | `users.manage` or `employees.manage` (users), `vendors.manage`, `settings.manage` (locations), `licenses.manage`, `stock.issue` (opening stock), `assets.import` (assets) | Import |
| FR-MDS-021 | The system shall return, for a dry run or a failed real run, an error report with the row number, column, offending value and message for every problem, as a screen list and as a CSV download. A rejected file changes nothing and is not stored. | Must | as FR-MDS-020 | Import |
| FR-MDS-022 | The system shall import users from CSV with employee code, name, email, department, manager employee code, floor, desk location, employment type, contract end date and joined date. The manager is looked up by employee code (a manager may appear later in the same file), cycles are detected across the whole file, every imported user receives only the EMPLOYEE role and a temporary password (FR-AUTH-027), and the temporary passwords are returned once as a credentials CSV that is not stored. | Must | `users.manage` or `employees.manage` | Import |
| FR-MDS-023 | The system shall import vendors (by unique name), locations (by full path such as "HQ / Floor 2 / Room 204", parents created before children, existing rows updated) and licenses (vendor by name, type, seats bought, cost per seat, currency, exchange rate, renewal date, owner by email). Seats are not assigned by import, and a row that would reduce seats below the seats assigned is rejected. | Must | `vendors.manage`, `settings.manage`, `licenses.manage` | Import |
| FR-MDS-024 | The system shall import opening stock balances from CSV with item model, stock location, quantity and unit cost. Each row writes a RECEIVE `StockMovement` with the reference "opening balance" and the import batch id, in one transaction with the audit row. A row for an item and location that already has a movement is rejected, and corrections use a stock adjustment. | Must | `stock.issue` | Import |
| FR-MDS-025 | The system shall make every CSV export and import safe against formula injection: a text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is written with a leading apostrophe unless the column is typed as a number or date, so negative numbers are not altered. Exports are UTF-8 with BOM, run as `POST` requests (never a link that a third-party page can trigger), and each export writes `export.csv` with the filters and row count. | Must | read permission of the data | NFR Security |
| FR-MDS-026 | The system shall record the `Vendor.paymentTerms` text, and store `ItemModel.lastUnitPrice` and its date at every goods receipt, and show the last price and the previous three on the item model and in the purchase request line as a price reference. | Should | `vendors.manage`, system | Vendors |

Validation rules.

| Field | Rule |
| --- | --- |
| name (any master data) | Required, 2 to 100 characters, trimmed, unique among active rows of the same type and parent. |
| tag prefix | 2 to 6 characters A-Z or 0-9, unique among active categories. |
| reorder point | Integer 0 to 1,000,000, only on consumable item models. |
| vendor email | Valid format when present. Phone: digits, spaces, plus and hyphen, 7 to 20 characters. |
| attachment | Content type in an allowlist (PDF, PNG, JPEG, WEBP), verified by content; size at most 10,485,760 bytes; at most 20 files per owner record. |
| import file | UTF-8 CSV, header row required, 1 to 5,000 data rows, at most 5 MB, no embedded line breaks inside unquoted cells. |

Alternative flows.

1. Archiving a record that is referenced: allowed; the record disappears from pickers but stays on old records.
2. Archiving a department that still has ACTIVE users: refused with 409 `CONFLICT` listing the count; HR moves the users with the bulk department change of FR-AUTH-035 first.
3. Upload with a mismatched extension and content type: 400 `VALIDATION_FAILED`, file discarded.
4. A CSV import with one bad row on line 87: the dry run lists it, the real run is refused until the file is corrected and a new dry run passes; nothing is created in the meantime.
5. A CSV or XLSX file uploaded as an attachment: 400 `VALIDATION_FAILED` (spreadsheets are not an allowed attachment type).
6. An attachment owner type outside the registry, or a record the caller cannot read: 404 `NOT_FOUND`.

### 3.3 Configurability (CFG)

Lets management change categories, custom fields, roles and permissions, approval rules, kits, request types and limits without a developer. Main actors: System Admin, management.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-CFG-001 | The system shall let management create, rename, move and archive `Category` rows in a tree, each with kind (ASSET, CONSUMABLE, LICENSE), tag prefix, useful life in months, depreciation method and optional parent. | Must | `settings.manage` | [FR-32] |
| FR-CFG-002 | The system shall refuse to delete a category that has item models, assets, stock or licenses and shall offer archiving instead. | Must | `settings.manage` | [FR-30] |
| FR-CFG-003 | The system shall refuse to change the kind of a category once it has item models. | Must | `settings.manage` | Guard rails |
| FR-CFG-004 | The system shall let management define `CustomFieldDefinition` rows per category with key, label, `target` (ASSET, ITEM_MODEL or LICENSE), type (TEXT, NUMBER, DATE, DROPDOWN, BOOLEAN), options, required flag and `sortOrder`. | Must | `settings.manage` | [FR-32] |
| FR-CFG-005 | The system shall inherit custom field definitions from parent categories to child categories. | Should | `settings.manage` | - |
| FR-CFG-006 | The system shall refuse to change the type of a custom field that has saved values, return 409 `CONFLICT` and offer archiving. | Must | `settings.manage` | [FR-29] |
| FR-CFG-007 | The system shall refuse to remove a dropdown option that is used by saved values, but shall allow adding options. | Must | `settings.manage` | [FR-29] |
| FR-CFG-008 | The system shall validate custom field values on every write of Asset, ItemModel and SoftwareLicense against the active definitions of the category and reject unknown keys, wrong types and missing required values. | Must | write permission of the entity | Architecture |
| FR-CFG-009 | The system shall render custom fields automatically on create and edit forms, detail pages, list filters and CSV export, without code change. | Must | read permission | [FR-32] |
| FR-CFG-010 | The system shall store custom field values as JSONB with a GIN index and keep fields used for cost, depreciation or status as real columns. | Must | system | Integrity |
| FR-CFG-011 | The system shall let a user with `roles.manage` create a role, set its name and description, and choose its permissions from the fixed permission list with a scope (OWN, TEAM, ALL) where scope applies. | Should | `roles.manage` | Configurable |
| FR-CFG-012 | The system shall seed the eight default roles (EMPLOYEE, MANAGER, HR, IT_ASSET_MANAGER, ADMIN_STORE, FINANCE, SYSTEM_ADMIN, SUPER_ADMIN) with the permissions of the proposal permission matrix and 5.5, and mark them as `isSystem`, which prevents deletion but allows editing within FR-CFG-029. | Must | system | Roles |
| FR-CFG-013 | The system shall refuse any role change that leaves no ACTIVE user holding `settings.manage`, and shall refuse to remove `settings.manage` from the SYSTEM_ADMIN role. | Must | `roles.manage` | Guard rails |
| FR-CFG-014 | The system shall show, before saving a role change, the number of users affected and apply the change to permission caches immediately. | Should | `roles.manage` | - |
| FR-CFG-015 | The system shall let management create and edit `ApprovalRule` rows with subject (REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL, PO_SHORT_CLOSE), conditions (request type, category, department, `minAmount` and `maxAmount`), priority, an `isAdditive` flag and active flag. | Must | `settings.manage` | [FR-32] |
| FR-CFG-016 | The system shall let management define ordered `ApprovalRuleStep` rows per rule, each with a `stepOrder`, an `ApproverType` (LINE_MANAGER, DEPT_HEAD, ROLE, USER, POSITION) and its target (`roleId`, `userId` or `positionKey`). | Must | `settings.manage` | Configurable |
| FR-CFG-017 | The system shall validate an approval rule on save: at least one step, `minAmount` not above `maxAmount`, no two base rules with identical conditions and priority, and every target present. | Must | `settings.manage` | - |
| FR-CFG-018 | The system shall provide a "test rule" function that takes a sample subject, category, department and amount and shows the chain the engine would build, without creating records. | Should | `settings.manage` | - |
| FR-CFG-019 | The system shall seed the default approval rules of the proposal: line manager for item and software requests; for purchases, department head under PKR 100,000, department head then Finance head from 100,000 up to but not including 500,000, and department head, Finance head then CEO from 500,000 upward (bands are lower-inclusive and upper-exclusive, so exactly 500,000 uses the top band); additive CTO for software, cloud and IT hardware; Finance head for disposals and for licence renewals above the limit; line manager then Finance head for a write-off of a lost asset, for any value. | Must | system | Default approval rules |
| FR-CFG-020 | The system shall let management create `Kit` rows with name, a linked department and/or role, an optional base kit, a `preApproved` flag and `KitItem` lines (item model or license, quantity, `deskBound`), an optional list of employment types it applies to, and shall archive rather than delete kits used by past joiner requests. | Must | `settings.manage` | [FR-05] [FR-32] |
| FR-CFG-021 | The system shall pick the kit for a joiner by the explicit `kitId`, else the most specific link (department and role, then department, then role, then `Department.defaultKitId`, then the default kit named in Setting `kit.default`). Kits that exclude the person's employment type are skipped. | Must | system | [FR-05] |
| FR-CFG-022 | The system shall let management create `RequestType` rows with code, name, `RequestKind`, a `formSchema` of ordered form fields (reusing the CustomFieldDefinition types), an approval subject, a `requiresApproval` flag and an optional linked rule. | Should | `settings.manage` | Configurable |
| FR-CFG-023 | The system shall let management edit limits and alert settings (asset threshold, urgent limit, loan days, ladder days, reminder and escalation days, adjustment limits, warranty and renewal lead days, repair-or-replace percent, retention years, quote threshold, short-close approval limit, assignment void window, license reclaim days, ticket auto-close and reopen days, contract alert days, idle session minutes) with company default and per-category override. | Must | `settings.manage` | Limits |
| FR-CFG-024 | The system shall write an AuditLog row with before and after JSON for every configuration change, including role, rule, kit, field and setting changes. | Must | system | [FR-31] |
| FR-CFG-025 | The system shall return 403 `FORBIDDEN` to a user without `settings.manage` who calls any configuration write endpoint and shall hide the Settings menu from them, unless they hold `settings.read`, which gives a read-only view (FR-CFG-030). | Must | `settings.manage` | [FR-31] |
| FR-CFG-026 | The system shall make new categories, fields, rules and kits take effect on the next form load and the next request submission, without restart. | Must | `settings.manage` | [FR-32] |
| FR-CFG-027 | The system shall keep the lifecycle enums (AssetStatus, RequestStatus, ApprovalStatus and the others in conventions) fixed in code and expose no screen to edit them. | Must | system | Guard rails |
| FR-CFG-028 | The system shall let management set the useful life per category and the depreciation method (straight-line only in version 1). | Must | `settings.manage` | Decisions |
| FR-CFG-029 | The system shall refuse any role change that gives `approvals.override`, `approvals.decide.any` or `superadmin.manage` to a role other than SUPER_ADMIN, or removes one of them from the last role that grants it to an active user. The API returns 422 `BUSINESS_RULE` (`details.rule` BR-176), the role editor shows these codes as locked, and the refusal is audited. | Must | `roles.manage` | Guard rails, BR-176 |
| FR-CFG-030 | The system shall let a holder of `settings.read` open every settings screen and read every configuration endpoint (settings, approval rules, limits, approver positions, roles and permissions) in read-only mode, with no save controls, and shall return 403 `FORBIDDEN` on any write. | Must | `settings.read` | Super Admin, BR-189 |
| FR-CFG-031 | The system shall keep technical configuration (categories, custom fields, locations, departments, kits, request types, tag prefixes, job schedules, notification configuration, integrations, role permission sets, approval rules and purchase limits) editable only by holders of `settings.manage` or the matching manage code, which the SUPER_ADMIN role does not hold, and shall audit every change with before and after values. | Must | `settings.manage` | Super Admin, BR-189 |
| FR-CFG-032 | The system shall require two-person confirmation for any change to an `approver.*` Setting (Finance head, CTO, CEO, fallback) and for any create, edit or deactivation of an approval rule or rule step. The proposer holds `settings.manage`; a different active holder of SYSTEM_ADMIN or SUPER_ADMIN confirms, within 48 hours, through the `PendingAdminChange` mechanism of FR-AUD-026 (change type SETTING or APPROVAL_RULE). The proposer can never confirm, and the change is applied only on confirmation. | Must | `settings.manage` | Separation of duties |
| FR-CFG-033 | The system shall support a `DEMO_MODE` flag for a deployment loaded with synthetic seed data. While it is on, every page shows a "Demo data" banner and the login page shows a list of seeded demo accounts that fills the form on one click. The flag is off by default, the login hint never appears when it is off, and the API refuses to start when `NODE_ENV` is production and any account still uses the shared seed password. | Must | system | Deployment |
| FR-CFG-034 | The system shall provide a seed reset that does not use `TRUNCATE` on `audit_logs`. The reset runs as the database role `ims_owner`, inside one transaction, disables the two audit triggers, clears the tables, resets `audit_chain_head` to sequence 0 and 64 zeros, re-enables the triggers and then reloads the seed through the services (FR-AUD-041). It is available as the command `pnpm db:reset` and, for System Admin only and only when `DEMO_MODE` is on, as `POST /api/v1/admin/demo/reset` with a typed confirmation and an optional "re-date the seed" choice that shifts all seeded dates to the present. It is refused when `NODE_ENV` is production, and the reset itself is written to the new chain as `demo.reset`. | Must | `jobs.run` | Deployment, decision 10 |
| FR-CFG-035 | The system shall create its database roles and privileges in the migration set: `ims_owner` (owns objects, runs migrations and the reset), `ims_app` (SELECT, INSERT, UPDATE, DELETE on business tables, INSERT and SELECT only on `audit_logs`, SELECT and the guarded update path on `audit_chain_head`) and `ims_retention` (the only role that may delete expired audit rows, with its own connection string `DATABASE_RETENTION_URL`). The role script runs before the table migration, and a CI step fails when `prisma migrate diff` shows a dropped or changed `uq_`, `ix_`, `ck_` object or trigger. | Must | system | Integrity, decision 10 |
| FR-CFG-036 | The system shall show System Admin and Super Admin an admin status page with the time and age of the last database backup (from the `backup-check` job), free disk space of the attachment volume, the last run, result and next run of every job, failed jobs of the last 7 days, pending migrations, and the audit chain status. | Should | `settings.read` | Operations |
| FR-CFG-037 | The system shall provide `GET /api/v1/health` (liveness, no database call) and `GET /api/v1/health/ready` (database reachable and no pending migration), both public and used by the container health checks. | Should | none (public) | Operations |
| FR-CFG-038 | The system shall serve the Swagger UI and `/api/docs-json` only when `NODE_ENV` is not production, accept the API origin in the origin allowlist outside production so "Try it out" works, and describe the cookie authentication and a login example in the Swagger document. | Should | none | Architecture |

Validation rules.

| Field | Rule |
| --- | --- |
| custom field key | Lowercase letters, digits and underscore, 2 to 40 characters, unique per category including inherited keys. |
| dropdown options | 1 to 50 options, each 1 to 60 characters, unique within the field. |
| rule amount band | Decimal(14,2), 0 or more; "to" empty means no upper limit; bands are half-open (from inclusive, to exclusive). |
| rule priority | Integer 1 to 1000 (seed default 100); higher number wins among base rules. |
| useful life | Integer 1 to 600 months. |
| role name | 2 to 50 characters, unique. |

Alternative flows.

1. A rule edit after requests were submitted: existing `Approval` rows are unchanged, only later submissions use the new rule [FR-03].
2. A rule change that makes a step target an inactive user: save is allowed with a warning; at submit the fallback applies (3.7).
3. A kit item pointing at an archived item model: save refused with 400 `VALIDATION_FAILED`.

### 3.4 Asset register (AST)

Keeps one record per physical asset with tag, serial, status, location, holder, cost, warranty, QR label and a complete timeline. Main actors: IT / Asset Manager, Admin / Store Keeper, employees (own items), Finance (read).

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-AST-001 | The system shall create an `Asset` with item model, serial (optional), condition, location, purchase date, purchase cost, currency, `taxAmount` (sales tax), vendor, invoice reference, warranty end, salvage value, in-service date and custom field values. | Must | `assets.create` | Data model |
| FR-AST-002 | The system shall allocate a unique tag `OFT-<PREFIX>-<5 digits>` from the category's `TagSequence` at creation and shall never change or reuse a tag. | Must | `assets.create` | Decisions |
| FR-AST-003 | The system shall reject a duplicate non-empty serial number for the same item model with 409 `CONFLICT` showing the existing tag (enforced by a unique index). | Must | `assets.create` | - |
| FR-AST-004 | The system shall limit asset create and update to the categories allowed by the caller's role (IT categories for IT / Asset Manager, non-IT categories for Admin / Store, all for System Admin) through `Category.managedByRoleId` (inherited from the parent category when null). | Must | `assets.create`, `assets.update` | Permission matrix |
| FR-AST-005 | The system shall suggest an asset (not a consumable) when an item model is priced above the asset threshold (default PKR 10,000) or carries a serial, and shall show the suggestion when a category is created. | Should | `settings.manage` | Decisions |
| FR-AST-006 | The system shall change `AssetStatus` only through one shared transition map and shall return 409 `INVALID_TRANSITION` with the allowed targets for any other change, leaving the asset and history unchanged. | Must | `assets.update` | [FR-22] |
| FR-AST-007 | The system shall write an append-only `AssetHistory` row (status, holder, location, condition, actor, reason, time) for every status, holder, location or condition change. | Must | system | Integrity |
| FR-AST-008 | The system shall show an asset detail page with attributes, custom fields, current holder, warranty end, live book value (cost fields masked without `assets.cost.read`), attachments, and a combined timeline of assignments, loans, tickets, status changes and audit entries. | Must | `assets.read` | Frontend |
| FR-AST-009 | The system shall calculate depreciation as straight-line monthly = (purchase cost minus salvage value) divided by useful life in months, counted in whole months from the in-service date, and book value as cost minus depreciation, never below salvage value. The month count follows BR-120: the in-service month counts as month 1 only when the in-service date is on or before the 15th, otherwise counting starts the next month. | Must | `assets.read` | [FR-24] |
| FR-AST-010 | The system shall use the category useful life unless the asset has its own override, and shall compute with Decimal arithmetic rounded half-up to 2 places. | Must | system | [FR-24] |
| FR-AST-011 | The system shall show purchase cost, tax amount, salvage value, book value and depreciation fields (on the asset page, asset lists, reports, history, CSV exports and the holdings sheet) only to users who hold `assets.cost.read`. For every other user, including HR and Employees with only `assets.read`, the API returns the fields as null with `costMasked` true and the screens show a masked value. The invoice attachment of an asset follows the same rule (FR-MDS-019). | Must | `assets.cost.read` | Permission matrix, BR-171 |
| FR-AST-012 | The system shall list assets with pagination, sort, text search over tag, serial and model, and filters for status, category, location, holder, department, floor, condition, warranty ending and custom fields. | Must | `assets.read` | NFR Performance |
| FR-AST-013 | The system shall return a list page of 2,000 assets in under 1 second at the 95th percentile on the reference server. | Must | `assets.read` | NFR Performance |
| FR-AST-014 | The system shall limit an Employee to assets whose open Assignment or Loan belongs to them (OWN), a Manager to their direct reports' items (TEAM), and others to ALL. | Must | `assets.read` | Roles |
| FR-AST-015 | The system shall generate a QR label for each asset containing the URL `/scan?tag=<tag>` and let users print a sheet of labels for a selection of assets. | Must | `assets.label` | Frontend |
| FR-AST-016 | The system shall open an asset from a scanned tag at `GET /api/v1/assets/by-tag/{tag}` and show the actions the scanner's permissions allow, including "report a fault". | Must | `assets.read` | [FR-09] |
| FR-AST-017 | The system shall provide a browser camera scan page that reads a QR code and navigates to the asset. | Should | `assets.read` | Frontend |
| FR-AST-018 | The system shall let IT or Admin edit descriptive fields of an asset and shall record the previous values in the audit log. Status and holder shall change only through assignment, return, ticket, disposal or lost flows. | Must | `assets.update` | - |
| FR-AST-019 | The system shall never delete or archive an `Asset`; the end of its life is the DISPOSED status. | Must | system | Integrity |
| FR-AST-020 | The system shall mark an asset LOST only from IN_STOCK, ASSIGNED or ON_LOAN with a written reason, and allow LOST to return to IN_STOCK when found. | Must | `assets.update` | Loss and damage |
| FR-AST-021 | The system shall move an asset ORDERED to IN_STOCK only through a goods receipt or an explicit "receive" action that records who and when. | Must | `assets.update` | Purchase |
| FR-AST-022 | The system shall support a physical audit session (`AssetAudit`) per floor or room where users scan tags (`AssetAuditScan`), and shall list items missing, found in the wrong place, and unregistered tags when the session closes. | Should | `assets.audit` | Audits |
| FR-AST-023 | The system shall compute register accuracy for an audit session as items found in the right place divided by items counted. | Should | `reports.view` and `assets.audit` | Success measures |
| FR-AST-024 | The system shall import assets from CSV through the shared import service (FR-MDS-020 and FR-MDS-021) with a dry run, a per-row error report and formula-safe handling. Columns: item model, serial, condition, location, purchase date, purchase cost, currency, vendor, invoice reference, warranty end, in-service date and custom fields. Tags are allocated by the system, duplicate serials are rejected, and each created asset writes an `asset.create` row with the import batch id. | Should | `assets.import` | Import |
| FR-AST-025 | The system shall show on the asset page a repair-or-replace indicator when total repair cost exceeds the configured percent (default 50%) of book value or the asset is past useful life. | Should | `assets.read` | [FR-12] |
| FR-AST-026 | The system shall record the warranty end date and expose a filter "warranty ends within N days". | Must | `assets.read` | [FR-10] |
| FR-AST-027 | The system shall let a holder of `assets.assign` move an asset that has no holder (status IN_STOCK, IN_REPAIR or LOST) to another location, floor or room through `POST /api/v1/assets/{id}/move` with `locationId` and a reason, write an `AssetHistory` row with the old and new location, and write `asset.move`. An asset held by a person moves only by transfer (FR-ASG-042) or when the holder's desk location changes (FR-ASG-038). | Must | `assets.assign` | Moves |
| FR-AST-028 | The system shall provide scan-to-move: on the scan page the user chooses "Move mode" and a destination location, then scans one tag after another, and each scanned asset is moved with one shared reason and one `correlationId`. A scanned asset that cannot move (held by a person, disposal pending, disposed) is shown with the reason and skipped. | Must | `assets.assign` | Moves |
| FR-AST-029 | The system shall let a user select up to 200 assets in the list and apply one bulk action: move to a location (FR-AST-027) or change status through the allowed manual transitions of FR-AST-006 (for example found, or lost with a written reason). Each asset is validated by the same rules as the single action, a reason is required, and if any asset fails nothing is changed and the failures are listed. | Must | `assets.assign`, `assets.update` | Moves |
| FR-AST-030 | The system shall store `labelPrintedAt` and `labelPrintCount` on each asset, update them when a label is printed, require a reason for a reprint, offer a "needs label" filter on the list, and also print QR labels for stock locations and shelves. Label PDFs embed a Unicode font that covers Urdu names. | Should | `assets.label` | Labels |
| FR-AST-031 | The system shall redirect an unauthenticated visit to `/scan?tag=<tag>` to the login page and return the user to the same scan URL after sign-in (`returnTo`, same-site paths only). Scanning the printed QR label with the phone's own camera is a supported path, and the in-app camera scan (FR-AST-017) is a second path. | Must | none (public redirect) | Frontend |

Validation rules.

| Field | Rule |
| --- | --- |
| purchase cost | Decimal(14,2), 0 or more. Salvage value 0 or more and not above purchase cost. |
| purchase date | Not in the future. Warranty end on or after purchase date. In-service date on or after purchase date. |
| serial | 1 to 80 characters, letters, digits, hyphen, slash. Required when the item model has `isSerialised` true. |
| location | Must reference an active Location; assets in IN_STOCK need a store location. |
| status | Never set directly in a create or update body except ORDERED or IN_STOCK on create. |
| move | Reason required (10 to 1,000 characters); destination must be an active Location; at most 200 assets per bulk action. |

Alternative flows.

1. Tag allocation race: two creates at once get different tags because the sequence is database-side; neither retries.
2. Attempt to move DISPOSED asset: 409 `INVALID_TRANSITION`.
3. Edit of an asset in a category outside the caller's allowed list: 403 `FORBIDDEN`.
4. Move of an asset that has a holder: 409 `CONFLICT` naming the holder; use a transfer.
5. A bulk move where one asset is DISPOSED: the whole action is refused and the list names that asset.
6. Scan of a tag while signed out: login first, then the scan page opens for that tag.

### 3.5 Assignments, loans and returns (ASG)

Covers permanent assignment, shared laptop pool loans with reservations, returns with condition inspection, and the HR-driven joiner, leaver and mover flows. Main actors: IT / Asset Manager, Admin / Store Keeper, HR, employees, managers.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-ASG-001 | The system shall assign an IN_STOCK (or IN_REPAIR returning) asset to a user or a location by creating an `Assignment` and setting the asset to ASSIGNED in one transaction. | Must | `assets.assign` | [FR-04] |
| FR-ASG-002 | The system shall enforce at most one open Assignment per asset with a partial unique index where `returnedAt` is null, and shall return 409 `CONFLICT` with the current holder's name when a second assignment is attempted. The holder is read through `INSERT ... ON CONFLICT DO NOTHING RETURNING` followed by a `SELECT`, never by reading after a failed statement in the same transaction (FR-AUD-040). | Must | `assets.assign` | [FR-04] |
| FR-ASG-003 | The system shall refuse to assign an asset whose status is not IN_STOCK, with 409 `INVALID_TRANSITION`. | Must | `assets.assign` | [FR-22] |
| FR-ASG-004 | The system shall refuse to assign to an INACTIVE user and shall warn when assigning to a user in NOTICE status. | Must | `assets.assign` | - |
| FR-ASG-005 | The system shall record condition out, assigned by, assigned at and optional expected return on each Assignment. | Must | `assets.assign` | Data model |
| FR-ASG-006 | The system shall send the holder a handover acknowledgement task and record `acknowledgedAt` and condition seen when the employee confirms receipt. | Must | `assets.read` (OWN) | Key workflows 1 |
| FR-ASG-007 | The system shall let IT or Admin assign directly with no request when they hold `assets.assign`, and shall record a reason. | Must | `assets.assign` | Key workflows |
| FR-ASG-008 | The system shall show "My items" listing every asset, loan and license seat the signed-in user holds. | Must | `assets.read` (OWN) | Frontend |
| FR-ASG-009 | The system shall let a user with `loans.manage` mark an asset as part of the shared pool through a flag `isLoanPool` on Asset, limited to categories with `Category.isLoanPoolEligible` true (laptops and Macs by default, BR-029; an administrator may flag any category, for example projectors, cameras and dongles). | Must | `loans.manage` | Decisions |
| FR-ASG-010 | The system shall check out a pool asset to a borrower by creating a `Loan` with status ACTIVE, due date equal to today plus the loan period (default 5 working days, configurable) and asset status ON_LOAN in one transaction. | Must | `loans.manage` | Pool loans |
| FR-ASG-011 | The system shall allow one extension of the loan period (default 5 working days, configurable), set `LoanStatus` EXTENDED, and refuse a second extension with 409 `CONFLICT`. | Must | `loans.manage` | Pool loans |
| FR-ASG-012 | The system shall refuse an extension when another reservation is waiting for the same item model. | Should | `loans.manage` | Pool loans |
| FR-ASG-013 | The system shall create a `LoanReservation` queue entry, first come first served, when no pool asset of the requested model is IN_STOCK. | Must | `requests.create` | Pool loans |
| FR-ASG-014 | The system shall offer a returned pool asset to the first waiting reservation, set the reservation to OFFERED and create a Loan in status RESERVED, notify the borrower and hold the asset for 2 working days (default, configurable). The reservation becomes FULFILLED only when the borrower collects the asset and the Loan moves from RESERVED to ACTIVE. | Should | system | Pool loans |
| FR-ASG-015 | The system shall expire an unclaimed reservation hold and offer the asset to the next reservation. The held Loan is closed as CANCELLED (never collected), not as returned. | Should | system | - |
| FR-ASG-016 | The system shall keep the borrower accountable until check-in, and shall record the check-in user, time and condition in. | Must | `loans.manage` | Pool loans |
| FR-ASG-017 | The system shall run the overdue ladder daily: at +1 working day notify the borrower, at +3 notify the borrower's manager, at +7 notify Admin, at +14 set Loan LOST and flag the asset `lossReviewPending`; the job only flags the loan and notifies IT, and the asset becomes LOST only when IT confirms in review (BR-040). Days are working days from the `calendar.*` Settings; a missed run counts the missed days on the next run. | Must | system | [FR-23] |
| FR-ASG-018 | The system shall not repeat a ladder notification for the same loan and step, even if the job runs twice. | Must | system | Notification |
| FR-ASG-019 | The system shall let a reviewer resolve a LOST-pending-review loan through `POST /api/v1/loans/{id}/resolve-lost` as found (asset to IN_STOCK, Loan RETURNED) or as written off through the WRITE_OFF approval, created at this loss report (line manager, then Finance head, FR-DSP-004), after which the asset becomes LOST. | Must | `loans.manage` | Loss and damage |
| FR-ASG-020 | The system shall start a return from an employee, from IT (swap or upgrade) or from HR offboarding, creating a RETURN request with one `RequestLine` per asset or seat. | Must | `requests.create` | Returns |
| FR-ASG-021 | The system shall record inspection per return line with `ReturnLineStatus` (RETURNED, RETURNED_DAMAGED, MISSING, WAIVED, ESCALATED_HR), condition and note. | Must | `assets.assign` | Returns and offboarding |
| FR-ASG-022 | The system shall set a RETURNED line's asset to IN_STOCK, close the Assignment with `returnedAt` and condition in, and issue a return receipt. | Must | `assets.assign` | Returns |
| FR-ASG-023 | The system shall flag a RETURNED line of a laptop, Mac, PC, phone or drive as "needs wipe and re-image" and block re-assignment until a data wipe is recorded on the return line with a `DataWipeMethod` (CLEAR, PURGE or DESTROY), who wiped and when. NOT_APPLICABLE is allowed only for categories that hold no data. | Must | `assets.assign` | Returns |
| FR-ASG-024 | The system shall, for a RETURNED_DAMAGED line, set the asset IN_REPAIR and create a corrective `MaintenanceTicket` linked to the line. | Must | `assets.assign` | Returns |
| FR-ASG-025 | The system shall require a note for MISSING, WAIVED and ESCALATED_HR lines, and shall require the WRITE_OFF approval for a MISSING line to be written off: the line manager approves, then the Finance head, for any value. The approval record is created when the loss is reported on the line. | Must | `assets.assign` | Loss and damage |
| FR-ASG-026 | The system shall create an HR review task when an employee has two losses in 12 months or when an inspector selects ESCALATED_HR (default, configurable). | Should | system | Loss and damage |
| FR-ASG-027 | The system shall never compute or record a salary deduction. | Must | system | Loss and damage |
| FR-ASG-028 | The system shall create, on a JOINER event, a pre-approved request for the kit selected by FR-CFG-021, with a line per kit item, create it with status APPROVED and a system Approval row (BR-018), and move it to IN_FULFILMENT at once. | Must | `employees.manage` | [FR-05] |
| FR-ASG-029 | The system shall assign the joiner a desk Location chosen by HR and list vacant desks on the form. | Must | `employees.manage` | Key workflows 2 |
| FR-ASG-030 | The system shall allow IT and Admin to fulfil each kit line by assigning an asset or a license seat and shall move the request to COMPLETED when every line is fulfilled or cancelled with a note. | Must | `requests.fulfil` | [FR-05] |
| FR-ASG-031 | The system shall create, on a LEAVER event with last working day, a RETURN request that lists every open Assignment, Loan and LicenseSeat of the person. | Must | `employees.manage` | [FR-06] |
| FR-ASG-032 | The system shall set EmployeeStatus to NOTICE on a LEAVER event and to INACTIVE on the day after the last working day once clearance is complete. Sign-in is refused from 00:00 Asia/Karachi on that day by a login-time check, and the `employee-events` job at 00:30 sets the status and revokes the sessions. A LEAVER event can be completed from PLANNED or IN_PROGRESS as soon as clearance and the departure checklist (FR-ASG-047) are done. | Must | system | Leaver |
| FR-ASG-033 | The system shall block clearance with 409 `CLEARANCE_BLOCKED` while any `ClearanceLine` is OPEN, any seat is not revoked or any departure reassignment (FR-ASG-045, FR-ASG-046) is open, returning the open lines. | Must | `clearance.signoff` | [FR-07] |
| FR-ASG-034 | The system shall treat an asset in repair that the company holds as closed for clearance. | Must | `clearance.signoff` | Returns and offboarding |
| FR-ASG-035 | The system shall require two sign-offs, one by IT and one by Admin, each recording user and time, before clearance completes. | Must | `clearance.signoff` | Returns and offboarding |
| FR-ASG-036 | The system shall send a CLEARANCE_PENDING notification to IT, Admin and HR 5 working days before the last working day and daily on the last 2 working days when lines are open (BR-063). | Should | system | Success measures |
| FR-ASG-037 | The system shall let HR create a MOVER event with new department, new floor and new desk location (each optional and independent), manager and effective date, and shall apply the changes on the effective date through the daily job or immediately if the date is today or past. | Must | `employees.manage` | [FR-08] |
| FR-ASG-038 | The system shall, on the MOVER effective date, keep desk-bound items (desk, chair, monitors, tower; list configurable by category flag `isDeskBound`) with the desk and move the employee's new desk assignment. | Must | system | [FR-08] |
| FR-ASG-039 | The system shall compute kit differences between the old and new kit, create requests for items to add, and list seats to revoke, on the effective date. | Must | system | [FR-08] |
| FR-ASG-040 | The system shall, on the effective date, switch the employee's `managerId` and department so approvals and TEAM visibility use the new manager, and move license seat cost to the new department. | Must | system | [FR-08] |
| FR-ASG-041 | The system shall keep `Approval` rows already created for pending requests unchanged when a mover's manager changes. | Must | system | Approvals |
| FR-ASG-042 | The system shall let a holder of `assets.assign` transfer an ASSIGNED asset directly from one person to another person or to a location through `POST /api/v1/assets/{id}/transfer` with `toUserId` or `toLocationId`, `conditionOut` and a reason. In one transaction the system closes the current Assignment (close reason TRANSFERRED, `returnedAt` and the condition seen), opens a new Assignment for the new holder, keeps the asset ASSIGNED, writes `AssetHistory` and `assignment.transfer`, and creates a new acknowledgement task for the new holder and a notice to the old holder. The transfer is refused for an INACTIVE recipient, the same holder, an asset with `disposalPending`, and an asset that is not ASSIGNED. | Must | `assets.assign` | Transfers |
| FR-ASG-043 | The system shall give the request kind TRANSFER this behaviour: an employee who holds an asset raises a TRANSFER request naming the asset and the receiving person or location with a reason, the engine routes it (line manager of the holder by default, configurable), and when it is APPROVED the fulfiller completes it with the transfer of FR-ASG-042. The receiving person is notified (TRANSFER_RECEIVED) and acknowledges the item. | Must | `requests.create`, `requests.fulfil` | Request engine |
| FR-ASG-044 | The system shall let a holder of `assets.assign` void a wrong assignment through `POST /api/v1/assignments/{id}/void` with a reason, when the holder has not acknowledged it or the assignment is younger than Setting `assignment.voidWindowHours` (default, configurable: 24). The Assignment gets the status VOIDED and stays in history, the asset returns to IN_STOCK with an `AssetHistory` row, the acknowledgement task is cancelled, the person is notified, and a voided assignment is never shown as a return. Custody queries (FR-AUD-024) show it marked VOIDED. Later corrections use a normal return. | Must | `assets.assign` | Corrections, BR-171 |
| FR-ASG-045 | The system shall, on a LEAVER event, require HR to reassign before completion: each direct report of the leaver to a new manager (default: the leaver's own manager), every department headed by the leaver to a new head or to no head with a stated reason, and every pending or escalated approval step assigned to the leaver to a chosen active approver (BR-014). The leaver's Delegations (given and received) are ended. | Must | `employees.manage` | Leaver |
| FR-ASG-046 | The system shall, on a LEAVER event, also handle the leaver's work: open maintenance tickets assigned to the leaver are reassigned to a chosen IT user, requests raised by the leaver that are not RETURN requests are cancelled with the reason "leaver", and active or waiting `LoanReservation` rows of the leaver are cancelled and offered to the next in the queue. Each action writes its audit row with the event's `correlationId`. | Must | `employees.manage`, system | Leaver |
| FR-ASG-047 | The system shall show the HR leaver form a departure checklist (`GET /api/v1/employee-events/{id}/departure`) listing every open item of FR-ASG-045 and FR-ASG-046 with the chosen replacement, shall refuse completion of the event and deactivation of the user (`PATCH /users/{id}` to INACTIVE) with 409 `DEPARTURE_OPEN` while any item remains, and shall apply the same checklist when a manager or department head is deactivated outside a leaver event. | Must | `employees.manage` | Leaver |
| FR-ASG-048 | The system shall show IT a simple per-item-model calendar of loan reservations (start, end, borrower, status) and accept a future `startAt` on a reservation, so a pool laptop can be booked for a later date. | Could | `loans.manage` | Pool loans |

Main flow: permanent assignment.

1. IT or Admin opens an asset in IN_STOCK, or fulfils a request line, and chooses the recipient user or location.
2. The system checks permission and category scope, status IN_STOCK, and recipient state.
3. The system inserts the Assignment, sets the asset to ASSIGNED and holder, writes the audit row, in one transaction.
4. The recipient receives a notification and confirms receipt in the app, which stores `acknowledgedAt`.

Main flow: pool loan.

1. An employee opens the pool catalogue and requests a loan for a period (LOAN request kind or a direct borrow).
2. A pool asset of the model is IN_STOCK: IT creates the Loan (ACTIVE) with due date, hands it over and the asset becomes ON_LOAN.
3. At return IT scans the tag, records condition, and the Loan becomes RETURNED and the asset IN_STOCK (or IN_REPAIR if damaged).
4. If a reservation waits, the reservation offer (FR-ASG-014) runs automatically.

Main flow: joiner, leaver, mover.

1. HR creates the EmployeeEvent. The system creates the user (JOINER), the kit request, or the return request (LEAVER), or schedules the changes (MOVER).
2. IT and Admin fulfil lines or inspect returns and revoke seats.
3. For leavers, both sign-offs complete clearance, and the account is deactivated after the last working day.

Main flow: transfer between people.

1. The holder (or IT on their behalf) raises a TRANSFER request, or IT opens the asset and chooses "Transfer".
2. After approval IT enters the receiving person or location, the condition and the reason.
3. The system closes the old Assignment, opens the new one, keeps the asset ASSIGNED and writes the history and audit rows in one transaction.
4. The new holder acknowledges receipt; the old holder is told the item left their list.

Main flow: departure reassignment.

1. HR creates the LEAVER event; the system lists direct reports, departments headed, tickets, requests, reservations and approval steps of the leaver.
2. HR chooses a replacement for each item; the system applies them and writes one audit row per change.
3. IT and Admin complete clearance; the event can complete only when both the clearance and the departure checklist are empty.

Alternative and exception flows.

1. Asset already assigned: 409 `CONFLICT` with the current holder; no row changes.
2. Pool empty: the system creates a `LoanReservation` and tells the requester their queue position.
3. Return of an item the user does not hold: 409 `CONFLICT`.
4. Leaver with an item MISSING: line goes through write-off approval or ESCALATED_HR; clearance stays blocked until the line is closed.
5. Mover effective date in the past: changes apply immediately and the system records the actual and effective dates.
6. Double click on checkout: the second call fails on the open-assignment or open-loan unique index with 409.
7. Wrong assignment noticed within the window: IT voids it (FR-ASG-044); after the window IT returns the item and assigns it again.
8. Transfer to a person who is on notice: allowed with a warning; to an INACTIVE person: refused with 409 `CONFLICT`.
9. HR tries to complete a LEAVER event while a direct report still points to the leaver: 409 `DEPARTURE_OPEN` listing the reports.

Validation rules.

| Field | Rule |
| --- | --- |
| expected return, loan due date | Not before today; for loans, not more than the maximum loan period times 2 (default, configurable). |
| last working day | On or after the joined date and not more than 365 days ahead. |
| effective date (mover) | Not more than 90 days in the past or 365 days ahead. |
| return note | Required for MISSING, WAIVED, ESCALATED_HR, and for RETURNED_DAMAGED (minimum 10 characters). |
| police report reference | Required when a loss is marked as theft. |
| void reason, transfer reason, move reason | Required, 10 to 1,000 characters. |
| replacement manager or head | Must be an ACTIVE user other than the leaver and not a report of the leaver in the same chain. |

### 3.6 Software licenses and subscriptions (LIC)

Tracks products by seats, cost, billing cycle and renewal, with seats assigned to employees, and VPS servers as one-seat licenses. Main actors: IT / Asset Manager, employees, managers, Finance.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-LIC-001 | The system shall create a `SoftwareLicense` with name (product), vendor, `licenseType`, seats bought, cost per seat, currency (PKR or USD), `BillingCycle`, start date, renewal date, auto-renew flag, owner, admin account and custom field values. | Must | `licenses.manage` | Software |
| FR-LIC-002 | The system shall store an exchange rate to PKR on each USD license (`exchangeRateToPkr` and `exchangeRateDate`), and compute monthly cost in PKR from it. The default rate is the company Setting `fx.usdToPkr`, copied onto the license at creation and at each renewal; the rate and its date are shown on the renewal record. | Must | `licenses.manage` | Product |
| FR-LIC-003 | The system shall treat a SERVER license as a license with one seat assigned to a user or team owner. | Must | `licenses.manage` | Software |
| FR-LIC-004 | The system shall assign a seat by creating a `LicenseSeat` row while holding a `SELECT ... FOR UPDATE` lock on the license row, so seats used never exceed seats bought. | Must | `licenses.assign` | [FR-25] |
| FR-LIC-005 | The system shall refuse a seat assignment when no seat is free with 409 `NO_FREE_SEAT` and offer to start a purchase request for more seats. | Must | `licenses.assign` | [FR-25] |
| FR-LIC-006 | The system shall refuse a second active seat of the same license for the same user, except for license type SERVER or PER_ACCOUNT (BR-097). | Must | `licenses.assign` | - |
| FR-LIC-007 | The system shall record assigned by, assigned at, linked request and a "granted in vendor console" confirmation tick for each seat. | Must | `licenses.assign` | Software |
| FR-LIC-008 | The system shall revoke a seat by setting `revokedAt`, revoked by and a "removed in vendor console" tick, and shall free the seat. | Must | `licenses.assign` | [FR-27] |
| FR-LIC-009 | The system shall list every active seat of a leaver or mover who leaves a team and create revoke tasks for IT, one per seat. | Must | system | [FR-27] |
| FR-LIC-010 | The system shall allow a seat to be assigned to a team (department) for server and shared accounts, counted in seats used. | Should | `licenses.assign` | Software |
| FR-LIC-011 | The system shall show per license: seats bought, assigned, free, monthly cost, annual cost, unused seat cost and renewal date. | Must | `licenses.read` | Software |
| FR-LIC-012 | The system shall prevent reducing seats bought below seats currently assigned. | Must | `licenses.manage` | - |
| FR-LIC-013 | The system shall let an employee see their own seats and request access to a tool, creating a LICENSE request routed by the engine. | Must | `requests.create` | Key workflows |
| FR-LIC-014 | The system shall alert the license owner 30 days and 7 days (default, configurable) before the renewal date, once per threshold per license cycle. | Must | system | [FR-26] |
| FR-LIC-015 | The system shall allow a renewal to be recorded with a new renewal date, seats and cost, preserving the previous term in history. The renewal screen shows the unused seats and their cost so seats can be reduced down to the seats assigned (FR-LIC-012). | Should | `licenses.renew` | Software |
| FR-LIC-016 | The system shall hold a renewal for approval when its annual cost, converted to PKR with the license rate, exceeds Setting `license.renewalApprovalAmount` (default, configurable: PKR 500,000). The renewal is saved as pending, the engine builds a LICENSE_RENEWAL chain (Finance head by default), the new term is applied only on approval, and a rejection keeps the old term and states the reason. | Should | `licenses.renew` | Permission matrix |
| FR-LIC-017 | The system shall mark a license EXPIRED in the list when the renewal date passes without a recorded renewal and auto-renew is off. | Should | system | - |
| FR-LIC-018 | The system shall calculate monthly spend per license, per category, per department and per employee, using BillingCycle (MONTHLY as is, YEARLY divided by 12; ONE_TIME has no monthly cost and is shown as one-off spend, BR-107). | Must | `reports.finance` | [FR-28] |
| FR-LIC-019 | The system shall provide a monthly report listing each unused seat and its cost, and a total unused-seat percentage. | Must | `reports.view` | [FR-28] |
| FR-LIC-020 | The system shall support USAGE_BASED licenses with a monthly manually entered usage amount and cost, without seat limits. | Should | `licenses.manage` | Software |
| FR-LIC-021 | The system shall keep the seat history after revoke and never delete a LicenseSeat row. | Must | system | Integrity |
| FR-LIC-022 | The system shall store the vendor admin account as a text label and shall not store passwords or API keys. | Must | system | Security |
| FR-LIC-023 | The system shall store `LicenseSeat.lastUsedAt` and let IT set it by hand on the seat or by CSV update (license, user email, last used date), and shall use it, or the assigned date when never used, as the usage date in the unused-seat report (R16). | Must | `licenses.assign` | Software |
| FR-LIC-024 | The system shall list reclaim candidates (`GET /api/v1/licenses/reclaim-candidates`): active seats whose usage date is older than Setting `license.reclaimDays` (default, configurable: 60), and every seat held by an INACTIVE user, with the seat cost and holder. | Must | `licenses.assign` | Software |
| FR-LIC-025 | The system shall run a reclaim workflow from the candidate list: IT sends a reclaim notice for a seat (SEAT_RECLAIM_NOTICE to the holder and the line manager), the holder or manager may answer "I still need it" within Setting `license.reclaimNoticeDays` (default, configurable: 7), which resets the usage date and closes the notice, and when the period ends without an answer the daily job creates a revoke task for IT with the reason "reclaimed, unused". The seat is freed only when IT revokes it (FR-LIC-008). | Must | `licenses.assign`, system | Software |
| FR-LIC-026 | The system shall handle renewal on the renewal date: for a license with auto-renew on and no recorded renewal, the daily job rolls the renewal date forward by one billing cycle, records an automatic renewal flagged "auto-renewed, review" for Finance and IT, and sends LICENSE_RENEWAL; with auto-renew off the license becomes EXPIRED (FR-LIC-017) and new seats cannot be assigned until a renewal is recorded. | Must | system | Software |
| FR-LIC-027 | The system shall keep the company default exchange rate in Setting `fx.usdToPkr`, require a user with `settings.manage` to change it with a reason, and show on each USD license whether its stored rate differs from the current default. | Should | `settings.manage` | Software |

Main flow: seat request and assignment.

1. The employee requests access to a license through a LICENSE request; the engine routes it (line manager by default).
2. After APPROVED the request moves to IN_FULFILMENT and appears on the IT queue.
3. IT picks the license, assigns a free seat, grants access manually in the vendor console and ticks the confirmation.
4. The request becomes COMPLETED and the employee is notified.

Alternative and exception flows.

1. No free seat: 409 `NO_FREE_SEAT`; IT chooses "raise purchase request", which pre-fills a PurchaseRequest for seats and links it to the request; the request stays IN_FULFILMENT.
2. Two seats assigned at once with one free: the lock serialises them; the second gets 409 `NO_FREE_SEAT`.
3. Seat for a leaver: assignment refused if the user is INACTIVE.
4. Currency missing exchange rate: save refused with 400 `VALIDATION_FAILED` for USD licenses.
5. A holder answers "I still need it" after the revoke task was created: IT cancels the task and the seat stays.
6. A reclaimed seat belongs to a PER_ACCOUNT or SERVER license: the revoke task is created but needs the owner's confirmation before IT revokes it.

Validation rules.

| Field | Rule |
| --- | --- |
| seats bought | Integer 1 to 100,000 (1 for SERVER). |
| cost per seat | Decimal(14,2), 0 or more. |
| renewal date | On or after start date. |
| exchange rate | Decimal greater than 0, up to 4 decimal places, required for USD. |
| vendor | Required, active Vendor. |
| lastUsedAt | Date, not in the future, on or after the seat assigned date. |
| reclaim reply | Free text up to 500 characters, optional. |

### 3.7 Requests and approvals (REQ)

One engine handles every request kind: it holds lines, a status, a comment thread, a timeline and an approval chain built by rules. Approval of purchases, disposals, stock adjustments and write-offs reuses the same engine through `ApprovalSubject`. Main actors: employees, managers, department heads, Finance head, CTO, CEO (also Super Admin), IT and Admin staff.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-REQ-001 | The system shall let a user create a Request from a `RequestType` with at most 5 fields (type, catalogue item, quantity, reason, urgent) and save it as DRAFT or submit it. | Must | `requests.create` | [FR-01] NFR Usability |
| FR-REQ-002 | The system shall let an employee raise a request in under 1 minute with the form defaulting requester, department and manager from the profile. | Must | `requests.create` | Success measures |
| FR-REQ-003 | The system shall support the RequestKind values NEW_ITEM, REPLACEMENT, RETURN, FAULT, CONSUMABLE, LICENSE, LOAN and TRANSFER, each mapped from a RequestType. | Must | `requests.create` | Request engine |
| FR-REQ-004 | The system shall let IT or Admin log a walk-up request on behalf of another user, recording both the requester and the creator. | Should | `requests.create.onbehalf` | Key workflows |
| FR-REQ-005 | The system shall move Request status only along DRAFT to SUBMITTED to PENDING_APPROVAL to APPROVED or REJECTED, then IN_FULFILMENT to COMPLETED. CANCELLED is allowed from DRAFT, SUBMITTED, PENDING_APPROVAL and APPROVED (by the requester) and from IN_FULFILMENT (by a holder of `requests.fulfil` only, with a reason of at least 10 characters, which releases every reservation and returns issued stock or items to be recorded). Every other move returns 409 `INVALID_TRANSITION`. | Must | `requests.create`, `requests.fulfil` | Key workflows |
| FR-REQ-006 | The system shall let the requester cancel a request until the final decision is recorded, and while it is APPROVED but not yet IN_FULFILMENT, cancelling every PENDING Approval. Once the request is IN_FULFILMENT the requester can no longer cancel; the fulfiller cancels with a reason (FR-REQ-005). | Must | `requests.create` (OWN) | Approvals 6 |
| FR-REQ-007 | The system shall provide a comment thread (`Comment` rows) and a status timeline per request, visible to the requester, approvers and fulfillers. | Must | `requests.read` | Key workflows |
| FR-REQ-008 | The system shall build the approval chain when a request is submitted and save it as ordered `Approval` rows (algorithm below). | Must | system | [FR-01] |
| FR-REQ-009 | The system shall skip an approval step when the resolved approver is the requester, mark it SKIPPED with reason SELF_APPROVAL, and move to the approver's next level. | Must | system | [FR-02] |
| FR-REQ-010 | The system shall send a CEO's request, and the request of any other holder of SUPER_ADMIN, to the Finance head (then to the fallback approver, BR-183), and shall refuse to approve one's own request if the chain is edited by hand (403 `SELF_APPROVAL`). | Must | `requests.approve` | [FR-02] |
| FR-REQ-011 | The system shall never recalculate a saved chain when rules, roles or position settings change after submit. | Must | system | [FR-03] |
| FR-REQ-012 | The system shall let an approver approve or reject only the PENDING step that is current, and shall check this with an optimistic update `WHERE status = PENDING AND stepOrder = Request.currentStep`. | Must | `requests.approve` | Architecture |
| FR-REQ-013 | The system shall return 409 `CONFLICT` for the second of two concurrent or repeated decisions on the same step and keep the first decision. | Must | `requests.approve` | Architecture |
| FR-REQ-014 | The system shall require a written reason of at least 10 characters (Setting `approval.rejectMinChars`, default 10, never below `audit.reasonMinLength`) for a rejection and show it to the requester. | Must | `requests.approve` | Approvals 7 |
| FR-REQ-015 | The system shall set the request APPROVED when the last step is approved and REJECTED immediately when any step is rejected, cancelling later steps. | Must | `requests.approve` | Approvals |
| FR-REQ-016 | The system shall let a user with `delegations.manage` or the approver themselves create a `Delegation` with delegate, start date and end date, with end not before start and delegate not equal to delegator. | Must | `delegations.manage` | Approvals 3 |
| FR-REQ-017 | The system shall apply delegation at decision time: a delegate may decide a step whose approver delegated to them if now is inside the window, and the log records both names. | Must | `requests.approve` | Approvals 3 |
| FR-REQ-018 | The system shall refuse a delegate who is the requester, and chain delegation only one level (a delegate's own delegation does not apply). | Must | `requests.approve` | - |
| FR-REQ-019 | The system shall send a reminder to the current approver after 2 working days pending (default, configurable) and escalate after 4 working days. | Must | system | Approvals 4 |
| FR-REQ-020 | The system shall escalate by setting the step ESCALATED and adding a linked escalation step for the approver's own approver (line manager of the approver, or fallback), and notifying both. An ESCALATED step is not final: both the original approver and the escalation target may decide it until one does. The first decision wins (the BR-017 check), the other row becomes SKIPPED with reason SUPERSEDED, and the chain continues from the winning row. A Super Admin can still decide or override it. | Must | system | Approvals 4 |
| FR-REQ-021 | The system shall use the fallback approver in Setting `approver.fallback` when no rule matches, an approver does not resolve, or the approver account is inactive. The fallback user must hold the permissions needed to decide the subject (FR-MDS-013); a fallback that cannot decide is treated as unset. | Must | system | Approvals 5 |
| FR-REQ-022 | The system shall let a requester mark a request Urgent with a reason, alert IT and the current approver at once, and show an Urgent badge. | Must | `requests.create` | Urgent requests |
| FR-REQ-023 | The system shall allow IT to fulfil an Urgent request before approval only when the total value is under PKR 50,000 (default, configurable), computed from the server-set line values of FR-REQ-045, and shall still record the approval afterward. | Must | `requests.fulfil` | Urgent requests |
| FR-REQ-024 | The system shall flag a request when approval is rejected after urgent fulfilment and show it in the Urgent requests report. | Must | system | Urgent requests |
| FR-REQ-025 | The system shall show an approvals inbox for each approver with pending steps, grouped by age, with filters and bulk-safe single decisions. | Must | `requests.approve` | Frontend |
| FR-REQ-026 | The system shall let a manager see TEAM requests, an employee OWN requests, and IT, Admin, Finance, System Admin and Super Admin ALL requests in their queues. | Must | `requests.read` | Roles |
| FR-REQ-027 | The system shall move an APPROVED request to IN_FULFILMENT automatically and expose fulfil actions per line to holders of `requests.fulfil`. | Must | `requests.fulfil` | Key workflows 1 |
| FR-REQ-028 | The system shall let a fulfiller reserve an in-stock asset, or link a purchase request when stock is empty, and shall mark the line fulfilled with the linked asset, seat or movement. | Must | `requests.fulfil` | Key workflows 1 |
| FR-REQ-029 | The system shall complete a request when all lines are fulfilled or cancelled and shall record who completed it. | Must | `requests.fulfil` | - |
| FR-REQ-030 | The system shall return the saved chain and each step's status, approver, delegate, decision time and comment on the request detail. | Must | `requests.read` | [FR-01] |
| FR-REQ-031 | The system shall apply the same engine to PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL and PO_SHORT_CLOSE subjects with their own default rules. | Must | system | [FR-17] |
| FR-REQ-032 | The system shall skip approval steps for pre-approved requests (joiner kit): the request is created APPROVED with a system Approval row, moves to IN_FULFILMENT, and records the source EmployeeEvent (BR-018). | Must | system | Key workflows 1 |
| FR-REQ-033 | The system shall measure approval time as the hours between submission and final decision and expose the share decided within 2 working days. | Must | `reports.view` | Success measures |
| FR-REQ-034 | The system shall auto-escalate approvers on leave only through delegation or the escalation timer; it shall not guess leave state. | Must | system | - |
| FR-REQ-035 | The system shall let a holder of `approvals.decide.any` (Super Admin) approve or reject the current PENDING step of any chain, for any subject, without being its resolved approver. The Approval row keeps the assigned `approverId`, stores the Super Admin as `decidedById`, sets `isExecutiveDecision` true, and the audit row is `approval.approve.executive` (or `approval.reject` with `after.executive` true). Later steps stay in force. | Must | `approvals.decide.any` | Super Admin, BR-178 |
| FR-REQ-036 | The system shall show a Super Admin every pending step of every chain in one list ("All pending", `GET /api/v1/approvals?all=true`), grouped by age, with the assigned approver and the number of days waiting, in addition to their own inbox. | Must | `approvals.decide.any` | Super Admin |
| FR-REQ-037 | The system shall let a holder of `approvals.override` perform an executive override of a subject in PENDING_APPROVAL through `POST /api/v1/approvals/{id}/override`, where `{id}` is the current step. The override approves the subject ahead and skips the remaining steps (algorithm step 14). | Must | `approvals.override` | Super Admin, BR-179 |
| FR-REQ-038 | The system shall require a `reason` of 10 to 1,000 characters (Setting `audit.reasonMinLength`) for every override, return 400 `VALIDATION_FAILED` without it, store it on the override Approval row and on the `approval.override` audit row, and show it on the history. | Must | `approvals.override` | BR-180, FR-AUD-013 |
| FR-REQ-039 | The system shall set the current step and every later PENDING step to SKIPPED_BY_OVERRIDE, with `overriddenById` and `overrideApprovalId` set and no `decidedById`, and shall never show a skipped approver as having approved. A later step whose approver is the Super Admin is set APPROVED in their own name instead. | Must | system | BR-181 |
| FR-REQ-040 | The system shall add one Approval row for the override itself, with `isOverride` true, status APPROVED, `approverId` and `decidedById` equal to the Super Admin, `stepOrder` one above the highest existing step, and the reason. | Must | system | BR-179 |
| FR-REQ-041 | The system shall create an APPROVAL_OVERRIDDEN notification for each skipped approver (and for an active delegate of a skipped approver) and for the requester, in the same transaction as the override. | Must | system | BR-182 |
| FR-REQ-042 | The system shall show the override on the history of the request, purchase, disposal or adjustment: a banner "Executive override by {name} on {date}: {reason}", the label "Skipped by executive override" on each skipped step, and the fields `overriddenById`, `overrideReason` and `overriddenAt` on the subject detail response. | Must | `requests.read` | BR-182 |
| FR-REQ-043 | The system shall refuse a decision or an override by the requester of the subject with 403 `SELF_APPROVAL` (also when the requester is a Super Admin), refuse an override of a subject that is not PENDING_APPROVAL with 409 `INVALID_TRANSITION`, refuse a stale step with 409 `CONFLICT`, and write a `.denied` audit row for each refusal. | Must | `approvals.override` | BR-183, BR-191 |
| FR-REQ-044 | The system shall apply the same side effects after an override as after a normal final approval for each subject (request APPROVED and queued for fulfilment, purchase APPROVED, disposal APPROVED with the asset moving to RETIRED, adjustment applied, write-off approved) and shall leave all other checks in force (BR-190). | Must | system | BR-190 |
| FR-REQ-045 | The system shall set `RequestLine.estimatedUnitCost` on the server from `ItemModel.defaultUnitCost` (or the weighted average cost when the item model has stock), ignore any value sent by the requester, and compute the line and request value on the server. Only a holder of `requests.fulfil` or `reports.finance` may change a line cost, with a reason and an `request.estimate.update` audit row. A line whose cost is unknown (0) is excluded from the urgent fulfil-before-approval bypass, so a requester cannot lower the value to stay under the urgent limit. | Must | system, `requests.fulfil` | Urgent requests, BR-025 |
| FR-REQ-046 | The system shall let every current or past approver, and every active delegate, of a request, purchase request, disposal, stock adjustment or write-off read that one subject (its lines, comments, history and non-cost attachments), even when their scope for the domain code is OWN or none. `scopeFor` adds this clause, so an approver never gets 404 for the item they must decide. The access ends only for subjects that have no step assigned to the user. | Must | `requests.approve` | Approvals, BR-017 |
| FR-REQ-047 | The system shall show the Approvals menu and inbox to any user who has a pending or escalated step assigned or an active delegation, whatever their role, so the fallback approver and an escalation target always have a screen to decide on. | Must | `requests.approve` | Approvals 5 |
| FR-REQ-048 | The system shall add the LICENSE_RENEWAL subject to the engine (FR-LIC-016) with its own default rule, and shall keep the same decision, reminder, escalation, override and audit behaviour as for the other subjects. | Must | system | Approvals |

Approval engine algorithm.

1. Trigger: when a Request, PurchaseRequest, Disposal, stock adjustment or write-off is submitted, call `buildChain(subject, kind, categoryId, departmentId, amount, requester)` inside the submit transaction.
2. Gather candidate rules: active `ApprovalRule` rows for the subject where each condition present on the rule matches (request kind equals, category equals or is an ancestor, department equals, amount in the half-open band [from, to)); a condition left empty matches anything.
3. Select the base rule: among candidates with `additive = false`, take the highest priority; ties go to the more specific rule (more conditions set), then the name in alphabetical order (as in C). If none exists, mark the chain as needing the fallback.
4. Append additive rules: every candidate with `additive = true` adds its steps after the base steps, ordered by priority descending then id. A step whose resolved user already appears earlier in the chain is not added twice.
5. Resolve each step to a user: LINE_MANAGER is `requester.managerId`; DEPT_HEAD is the requester's `Department.headId` (for purchases, the purchasing department's head); ROLE is the first ACTIVE holder by role (multiple holders form a "any of" group on the same step, any one of them can decide); USER is the named user; POSITION reads `approver.financeHead`, `approver.cto` or `approver.ceo`.
6. Apply no-self-approval: if a resolved approver equals the requester, set that step SKIPPED (reason SELF_APPROVAL) and, for LINE_MANAGER or DEPT_HEAD, insert the same resolver applied to that approver (their own manager or head), and for the CEO, or any requester who holds SUPER_ADMIN, insert POSITION financeHead. If the next-level resolver also equals the requester, continue upward at most 5 levels, then use the fallback.
7. Unresolved approver: a step that resolves to no ACTIVE user is replaced by the fallback user from `approver.fallback`. If the fallback is unset, inactive or cannot decide the subject (it lacks `requests.approve` or the subject's approve code), submission fails with 409 `CONFLICT` code `NO_APPROVER` and nothing is saved.
8. Collapse: when the same user appears in two consecutive steps, keep one; when the whole chain is empty after skips, use the fallback as the single approver.
9. Persist: insert one `Approval` row per step in order with `stepOrder` 1..n, `approverId`, `approverType`, `ruleId` and `amountSnapshot`, status PENDING for step 1 and PENDING (waiting, no `activatedAt` yet) for later steps, and set `Request.currentStep` to 1. Set the Request to PENDING_APPROVAL. Steps are strictly sequential.
10. Notify: create APPROVAL_NEEDED for the step 1 approver only; later approvers are notified when their step becomes current.
11. Decide: on `POST /api/v1/approvals/{id}/approve` or `/reject` run `UPDATE approval SET status=?, decidedById=?, decidedAt=now WHERE id=? AND status='PENDING' AND stepOrder=currentStep`. If zero rows change, return 409 `CONFLICT` and keep the first decision. The caller must be the approver, the escalation target of an ESCALATED step, or a delegate whose active Delegation window covers now (decision time resolution), or a holder of `approvals.decide.any` (executive decision, FR-REQ-035); the Approval row stores `decidedById` and `delegationId`, and the AuditLog stores `actorId` and `onBehalfOfId`.
12. After approve: if a later step exists make it current and notify; otherwise set the subject APPROVED. After reject: set the subject REJECTED, mark later steps CANCELLED, and notify the requester with the reason.
13. Remind and escalate: the daily `approval-reminders` job (09:00 on working days) finds PENDING current steps older than the reminder threshold and sends one APPROVAL_NEEDED reminder, then older than the escalation threshold sets the step ESCALATED (it stays decidable) and inserts a linked escalation step for the approver's manager or the fallback, once. Whichever of the two rows is decided first wins and the other becomes SKIPPED with reason SUPERSEDED (FR-REQ-020).
14. Executive override: on `POST /api/v1/approvals/{id}/override` with `{reason}`, in one transaction: (a) check the caller holds `approvals.override`, is not the requester of the subject, and gave a valid reason; (b) run `UPDATE approval SET status='SKIPPED_BY_OVERRIDE', overriddenById=?, overrideApprovalId=? WHERE subject = ? AND status IN ('PENDING','ESCALATED') AND stepOrder >= currentStep`, and treat zero rows as 409 `CONFLICT`; (c) set a later step whose approver is the caller to APPROVED with `decidedById` the caller; (d) insert the override row (FR-REQ-040); (e) set the subject APPROVED, `decidedAt` now, `currentStep` 0 and the `overriddenById`, `overrideReason`, `overriddenAt` fields; (f) write `approval.override` (reason, before and after of every changed step) and the normal subject approval rows with one `correlationId`; (g) create APPROVAL_OVERRIDDEN for the skipped approvers and the requester, plus the normal approved notifications (REQUEST_DECIDED, fulfilment queue).

Alternative and exception flows.

1. Approver missing or inactive at submit: fallback approver used, and the timeline notes "fallback".
2. Double click on approve: the first call changes the row, the second returns 409 `CONFLICT` and the UI refreshes.
3. Requester cancels while an approver is deciding: whichever update wins `WHERE status = PENDING` stands; the other receives 409.
4. Rule edited after submit: chain stays [FR-03].
5. Urgent request over PKR 50,000: IT cannot fulfil before approval; the endpoint returns 403 `FORBIDDEN` with a message naming the limit.
6. Approver tries to approve their own request: 403 `SELF_APPROVAL`.
7. A Super Admin overrides a chain whose later step is their own: that step becomes APPROVED in their name, the others SKIPPED_BY_OVERRIDE.
8. The CEO raises a request: the CEO step falls to the Finance head, then to the fallback approver. The CEO cannot decide or override it.
9. A Super Admin approves a step ahead of the assigned approver, who then opens the item: the step shows APPROVED by the Super Admin and the approver's pending action disappears.
10. The requester tries to cancel a request that is IN_FULFILMENT: 409 `INVALID_TRANSITION`; IT or Admin cancels it with a reason and the reservations are released.
11. An approver of an ESCALATED step decides after the escalation target already did: 409 `CONFLICT` and the first decision stands.
12. A requester sends a line cost in the request body: the value is ignored and the server value is stored.
13. A department head opens a purchase they must approve but cannot otherwise read: allowed for that one purchase (FR-REQ-046).

Validation rules.

| Field | Rule |
| --- | --- |
| reason | Required, 10 to 1,000 characters. |
| quantity | Integer 1 to 1,000 per line. |
| urgent reason | Required when urgent, 10 to 500 characters. |
| delegation window | `startsAt` on or after today, `endsAt` after `startsAt`, maximum 90 days (Setting `delegation.maxDays`, default, configurable); a delegator may have one active window at a time. |
| rejection reason | 10 to 1,000 characters (Setting `approval.rejectMinChars`, default 10). |
| override reason | Required, 10 to 1,000 characters, not blank (Setting `audit.reasonMinLength`). |

### 3.8 Consumable stock (STK)

Tracks consumables by quantity in the main store and in per-floor pantries, with an append-only movement ledger, bulk issue, monthly counts and approved adjustments. Main actors: Admin / Store Keeper, office boy (named on bulk issue), an ADMIN_STORE approver, employees (stationery requests).

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-STK-001 | The system shall maintain `StockLocation` rows of type STORE or PANTRY, each linked to a `Location`, with a `responsiblePersonId` (a user, optional) and a `responsibleName` (free text, for the office boy who has no account). | Must | `settings.manage` | Consumables |
| FR-STK-002 | The system shall keep `StockLevel` (item model, stock location, quantity) with `CHECK (quantity >= 0)` and unique (item model, stock location). | Must | system | [FR-13] |
| FR-STK-003 | The system shall record every change as an append-only `StockMovement` with type, quantity, unit cost, reference, actor and time, and shall make levels equal to the sum of movements. A mistake is never edited: it is corrected by a reversing movement (FR-STK-027). | Must | system | Integrity |
| FR-STK-004 | The system shall issue stock with `UPDATE ... SET quantity = quantity - n WHERE quantity >= n` and refuse with 409 `INSUFFICIENT_STOCK` when no row changes, leaving the level unchanged. | Must | `stock.issue` | [FR-13] |
| FR-STK-005 | The system shall guarantee that of two parallel issues of the last unit, one succeeds and stock ends at 0. | Must | `stock.issue` | [FR-13] |
| FR-STK-006 | The system shall receive stock (RECEIVE) into a StockLocation from a goods receipt or a manual receipt with vendor and unit cost, and increase the level in the same transaction. | Must | `purchases.receive` | [FR-18] |
| FR-STK-007 | The system shall issue stationery against an approved CONSUMABLE request line (ISSUE) and record the requester as the recipient. | Must | `stock.issue` | Key workflows 4 |
| FR-STK-008 | The system shall bulk issue pantry stock (BULK_ISSUE) from the store to a floor pantry, recording the office boy's name, the floor, items and quantities, as a BULK_ISSUE movement at the store paired (through `counterpartId`) with a TRANSFER_IN movement at the pantry, in one transaction. | Must | `stock.issue` | [FR-15] |
| FR-STK-009 | The system shall let a user return unused pantry stock to the store as a recorded transfer (TRANSFER_OUT from the pantry paired with RETURN at the store, BR-091). | Should | `stock.issue` | Stock adjustments 5 |
| FR-STK-010 | The system shall transfer stock between two StockLocations as a pair of movements that share a reference id. | Must | `stock.issue` | - |
| FR-STK-011 | The system shall raise a LOW_STOCK notification to the store keeper when a movement brings a level to or below the item model's reorder point (company default or per-category override). | Must | system | [FR-14] |
| FR-STK-012 | The system shall show a "Create purchase request" action on a low-stock alert that pre-fills the item model, vendor and a suggested quantity (`ItemModel.reorderQuantity`, or when empty the reorder point times 2 minus the level). | Must | `purchases.create` | [FR-14] |
| FR-STK-013 | The system shall create a LOW_STOCK alert once when the level crosses the reorder point and once a day while it stays at or below it (BR-093), and clear `lowStockNotifiedAt` when the level rises above the reorder point. | Must | system | Notification |
| FR-STK-014 | The system shall support stock counts: Admin opens a `StockCount` for a StockLocation and month, the system snapshots expected quantities in `StockCountLine`, and Admin enters counted quantities. | Must | `stock.count` | Stock adjustments 3 |
| FR-STK-015 | The system shall compute variance (counted minus expected) per line and, on submit, create one `StockAdjustment` with reason code COUNT_CORRECTION per non-zero variance, which applies (writes an ADJUST movement) under the adjustment rule; the count becomes APPLIED when all are applied. | Must | `stock.count` | Stock adjustments |
| FR-STK-016 | The system shall remind Admin of a monthly count for each StockLocation on the first working day of each month. | Should | system | Stock adjustments 3 |
| FR-STK-017 | The system shall require an `AdjustmentReason` (COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR, THEFT, VENDOR_RETURN) for every ADJUST movement and reject the movement without it. THEFT needs a note naming the report or reference. | Must | `stock.adjust` | [FR-16] |
| FR-STK-018 | The system shall hold an adjustment for approval when its value exceeds PKR 5,000 or its quantity exceeds 10% of the level (default, configurable), using subject STOCK_ADJUSTMENT on a `StockAdjustment` row (status PENDING_APPROVAL), and write the ADJUST movement only when approved (status APPLIED). | Must | `stock.adjust` | [FR-16] |
| FR-STK-019 | The system shall apply a pending adjustment atomically at approval and re-check that the level still allows a negative adjustment, refusing with 409 `INSUFFICIENT_STOCK` otherwise. | Must | `stock.approve` | [FR-16] |
| FR-STK-020 | The system shall list stock by item model and StockLocation with quantity, reorder point, last movement and value at last unit cost. | Must | `stock.read` | Modules |
| FR-STK-021 | The system shall show a movement history per item model and location with filters by type, floor, actor and date, and CSV export. | Must | `stock.read` | Modules |
| FR-STK-022 | The system shall track average unit cost per item model using weighted average on receipts and use it as the cost of issues and adjustments. | Should | system | - |
| FR-STK-023 | The system shall support units of measure per item model (piece, box, litre, kg, pack) and a pack size (`ItemModel.packSize`, pieces per pack, default 1), so stock can be received in packs and issued in pieces. The level is kept in the issue unit, a receipt of packs is converted at the pack size, the unit cost is the pack cost divided by the pack size, and fractional quantities are refused for units flagged integer. | Should | `catalogue.manage` | - |
| FR-STK-024 | The system shall provide a shrinkage view of value lost per item, per floor and per reason code. | Should | `stock.read` | Stock adjustments 4 |
| FR-STK-025 | The system shall not allow an employee without stock permissions to read stock quantities. | Must | `stock.read` | Permission matrix |
| FR-STK-026 | The system shall provide a pantry usage view per floor showing bulk issues per period. | Should | `stock.read` | Key workflows 4 |
| FR-STK-027 | The system shall let a holder of `stock.adjust` reverse a wrong movement (a receipt, an issue, a bulk issue or both legs of a transfer) through `POST /api/v1/stock/movements/{id}/reverse` with a reason. The system writes an opposite ADJUST movement linked to the original (`reversesMovementId`) with reason RECEIPT_ERROR or ISSUE_ERROR, in one transaction with the audit row `stock.reverse`. A movement can be reversed once, within Setting `stock.reverseWindowDays` (default, configurable: 30), and only if the level stays at or above zero. A reversal above the adjustment limits (FR-STK-018) goes through approval first. | Must | `stock.adjust` | Corrections, BR-171 |
| FR-STK-028 | The system shall, when the reversed movement is the ISSUE of a request line, reopen that line so the fulfiller can issue the correct item, and shall tell the recipient their record changed. A reversed receipt that came from a goods receipt is handled by the receipt reversal of FR-PUR-021, not here. | Must | `stock.adjust` | Corrections |
| FR-STK-029 | The system shall accept a file attachment (certificate, photo or proof) on a `StockAdjustment` and shall require one for the reasons EXPIRED and DAMAGED when the adjustment exceeds the approval limits. | Should | `stock.adjust` | Stock adjustments |

Main flow: bulk pantry issue.

1. Admin chooses the target floor pantry, the office boy and the items with quantities.
2. The system locks the affected StockLevel rows and checks each quantity at the store.
3. In one transaction it writes a BULK_ISSUE movement at the store (recording the office boy in `recipientName`) and the paired TRANSFER_IN movement at the pantry.
4. Levels update, low-stock checks run, and an audit row is written.

Main flow: stock adjustment.

1. Admin enters item, location, quantity change and reason code.
2. The system computes value and percent. If both limits are respected the StockAdjustment is created as APPLIED and its ADJUST movement is written at once.
3. Otherwise a STOCK_ADJUSTMENT approval chain (an ADMIN_STORE holder other than the requester, by default; a custom role can narrow it) is created and the StockAdjustment waits in status PENDING_APPROVAL.
4. On approval the ADJUST movement is written and the status becomes APPLIED; on rejection the status becomes REJECTED, nothing else changes and the reason is stored.

Alternative and exception flows.

1. Insufficient stock: 409 `INSUFFICIENT_STOCK` with available quantity; stock unchanged [FR-13].
2. Issue to a floor pantry with no StockLevel row: the system creates the row with zero and continues.
3. Count submitted twice: the second submit returns 409 because the StockCount is already SUBMITTED or APPLIED.
4. Adjustment approved after another issue made it negative: refused as in FR-STK-019.
5. Adjustment requester equals approver: the engine's self-approval skip applies.
6. A wrong issue is reversed after the stock was already issued again and the level is too low: refused with 409 `INSUFFICIENT_STOCK`; the store keeper adjusts instead.
7. A movement older than the reversal window: refused with 422 `BUSINESS_RULE`; a stock adjustment with a reason is used.

Validation rules.

| Field | Rule |
| --- | --- |
| quantity | Integer (or decimal with 3 places for litre and kg) greater than 0 for issue and receive; non-zero for adjust. |
| reorder point | 0 to 1,000,000. |
| unit cost | Decimal(14,2), 0 or more. |
| counted quantity | 0 or more. |
| office boy | Required text 2 to 100 characters on bulk issue. |

### 3.9 Maintenance and repairs (MNT)

Logs faults, repair work, warranty claims and loaners per asset, and raises preventive tickets from schedules. Main actors: employees, IT / Asset Manager, Admin / Store Keeper.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-MNT-001 | The system shall let any user report a fault against an asset they hold, or any asset found by QR scan, with description (10 to 2,000 characters), priority and optional photo. | Must | `tickets.create` | [FR-09] |
| FR-MNT-002 | The system shall create a `MaintenanceTicket` (type CORRECTIVE, status OPEN) and move the asset to IN_REPAIR in one transaction. | Must | `tickets.create` | [FR-09] |
| FR-MNT-003 | The system shall refuse a second open corrective ticket for the same asset with 409 `CONFLICT` and link to the existing ticket. | Must | `tickets.create` | - |
| FR-MNT-004 | The system shall show the warranty end date and a warranty-active flag on the ticket page. | Must | `tickets.read` | [FR-10] |
| FR-MNT-005 | The system shall let IT triage a ticket by choosing in-house repair, vendor under warranty, or paid vendor repair, and record the vendor. | Must | `tickets.manage` | Damage, loss and repair 2 |
| FR-MNT-006 | The system shall move `TicketStatus` only along OPEN, IN_PROGRESS, WAITING_VENDOR, RESOLVED, CLOSED and CANCELLED with an allowed-transition map and return 409 `INVALID_TRANSITION` otherwise. | Must | `tickets.manage` | - |
| FR-MNT-007 | The system shall record `partsCost`, `labourCost`, vendor, warranty claim flag and `downtimeHours` on a ticket, with costs in Decimal(14,2) and a currency (PKR by default). | Must | `tickets.manage` | Damage, loss and repair 4 |
| FR-MNT-008 | The system shall allow IT to issue a loaner asset from stock, assigning it to the holder and linking it to the ticket. | Must | `tickets.manage` | [FR-11] |
| FR-MNT-009 | The system shall return the loaner to stock when the ticket is closed or on explicit return, and warn on closing while a loaner is still out. | Should | `tickets.manage` | [FR-11] |
| FR-MNT-010 | The system shall, on RESOLVED, return the asset to its holder (ASSIGNED) or to stock (IN_STOCK) as chosen by IT. When the ticket is resolved with `recommendRetire` true, the asset stays IN_REPAIR, its open Assignment is closed as returned, and the asset waits for the disposal proposal of FR-MNT-012. | Must | `tickets.manage` | Damage, loss and repair 4 |
| FR-MNT-011 | The system shall compare cumulative repair cost with the asset's book value on closing, and show a "recommend retirement" prompt when cost is over the configured percent (default 50%) or the asset is past useful life. | Must | `tickets.manage` | [FR-12] |
| FR-MNT-012 | The system shall let IT start a disposal proposal from the recommendation in one click. | Should | `disposals.propose` | [FR-12] |
| FR-MNT-013 | The system shall notify the reporter and holder with TICKET_UPDATED on each status change. | Must | system | NFR |
| FR-MNT-014 | The system shall keep a repair history per asset with count of faults and total repair cost. | Must | `tickets.read` | Business problems |
| FR-MNT-015 | The system shall show employees only their own tickets (OWN), managers their team's (TEAM), and IT and Admin all. | Must | `tickets.read` | Permission matrix |
| FR-MNT-016 | The system shall let a ticket be CANCELLED by IT or the reporter before work starts, returning the asset to its previous status. | Should | `tickets.manage` | - |
| FR-MNT-017 | The system shall allow `MaintenanceSchedule` rows per asset or per category with interval in days, `nextDueDate`, lead days and `checklist` text. | Should | `tickets.manage` | Preventive maintenance |
| FR-MNT-018 | The system shall raise a PREVENTIVE ticket on the due date without moving the asset to IN_REPAIR unless the technician chooses to, and set the next due date by adding the interval to the completion date. | Should | system | Preventive maintenance |
| FR-MNT-019 | The system shall prevent preventive tickets from being duplicated when the daily job runs twice. | Should | system | Notification |
| FR-MNT-020 | The system shall recognise a loss report on a ticket (theft or loss) and route it to WRITE_OFF approval with a police report reference for theft. | Should | `tickets.manage` | Loss and damage |
| FR-MNT-021 | The system shall close a RESOLVED ticket automatically after Setting `ticket.autoCloseDays` (default, configurable: 3) with no reopen, through the daily job, writing `ticket.autoclose`. | Should | system | Maintenance |
| FR-MNT-022 | The system shall let the reporter or IT reopen a ticket within Setting `ticket.reopenDays` (default, configurable: 7) of RESOLVED or CLOSED, with a reason. The ticket returns to OPEN, the asset returns to IN_REPAIR when it is IN_STOCK or ASSIGNED, and a reopen is refused for an asset in any other status. | Should | `tickets.manage`, `tickets.create` | Maintenance |

Scope exclusion: annual maintenance contracts (AMC) and vendor service contracts are not part of this system, by owner decision. Warranty is tracked on the asset (`warrantyEnd`, FR-NTF-006) and repairs are tracked as tickets with a vendor and cost. No service contract entity, field or alert exists.

Main flow: fault reported and repaired.

1. The employee scans the QR label or picks the asset in "My items" and describes the problem.
2. The system creates the ticket and sets the asset IN_REPAIR; IT is notified.
3. IT triages, optionally issues a loaner, and moves the ticket through IN_PROGRESS (and WAITING_VENDOR if sent out).
4. IT records cost, parts and downtime and sets RESOLVED; the asset returns to its holder or stock.
5. IT closes the ticket; the system shows the repair-or-replace prompt where cost is over the limit.

Alternative and exception flows.

1. Asset not IN_STOCK, ASSIGNED or ON_LOAN (for example already IN_REPAIR): the report attaches to the open ticket instead.
2. Reporter does not hold the asset: allowed by scan for a shared item; refused from "My items" if the asset belongs to someone else.
3. Resolving a vendor repair with no cost: refused with 400 `VALIDATION_FAILED`.
4. Repair not possible: IT resolves the ticket with `recommendRetire` true (not cancelled) and proposes disposal; the asset stays IN_REPAIR, flagged `disposalPending`, until Finance approves the disposal and the asset moves to RETIRED.

Validation rules.

| Field | Rule |
| --- | --- |
| description | 10 to 2,000 characters. |
| priority | One of LOW, MEDIUM, HIGH, URGENT; default MEDIUM. |
| partsCost, labourCost | 0 or more; at least one is greater than 0 when a vendor is set and status moves to RESOLVED. |
| schedule interval | Integer 1 to 3,650 days (`intervalDays`). |

### 3.10 Purchasing (PUR)

Handles purchase requests, approval by amount band, purchase orders, goods receipts that create assets or stock, and the link to low stock and unmet requests. Main actors: IT, Admin, managers, department heads, Finance head, CTO, CEO.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-PUR-001 | The system shall create a `PurchaseRequest` with department, vendor, lines (item model or license, quantity, estimated unit price), currency, reason, source link (request, low-stock alert or license shortfall) and status DRAFT. Totals are kept as net, sales tax and gross (FR-PUR-024). A source link from a low-stock alert, an unmet request line or a seat shortfall pre-fills the lines. | Must | `purchases.create` | Key workflows 5 |
| FR-PUR-002 | The system shall compute the PurchaseRequest total as the sum of line quantity times unit price, in Decimal(14,2), and recompute it on every line change. | Must | `purchases.create` | - |
| FR-PUR-003 | The system shall submit a purchase for approval using subject PURCHASE and the engine in 3.7, with the gross total deciding the band: department head under PKR 100,000; department head then Finance head from 100,000 up to but not including 500,000; department head, Finance head then CEO from 500,000 upward. Bands are lower-inclusive and upper-exclusive, so exactly 500,000.00 uses the top band. Approvers need `requests.approve` and `purchases.approve` to decide, and each approver may read the purchase they decide (FR-REQ-046). | Must | `purchases.create` | [FR-17], BR-019 |
| FR-PUR-004 | The system shall append the CTO step when any line belongs to a category flagged software, cloud or IT hardware (additive rule). | Must | system | [FR-17] |
| FR-PUR-005 | The system shall move PurchaseRequestStatus only along DRAFT, PENDING_APPROVAL, APPROVED or REJECTED, ORDERED, PARTIALLY_RECEIVED, RECEIVED, with CANCELLED allowed before any receipt and SHORT_CLOSED reached only through FR-PUR-020. PurchaseOrderStatus adds SHORT_CLOSED in the same way. | Must | `purchases.create` | - |
| FR-PUR-006 | The system shall let Admin create a `PurchaseOrder` (status DRAFT then ISSUED) from an APPROVED PurchaseRequest only, with vendor, lines, agreed prices, expected delivery date and a sequential PO number (`number`, shown as PO-000123). | Must | `purchases.create` | [FR-20] |
| FR-PUR-007 | The system shall refuse to issue a PO when the PurchaseRequest is not fully approved and return 409 `NOT_FULLY_APPROVED`. | Must | `purchases.create` | [FR-20] |
| FR-PUR-008 | The system shall refuse a PO total above the approved total by more than a tolerance (default, configurable: 5%) and send it back for re-approval. The comparison uses the gross total. | Must | `purchases.create` | - |
| FR-PUR-009 | The system shall let Admin record a `GoodsReceipt` with `GoodsReceiptLine` rows (PO line, quantity received, serials, invoice reference, warranty end) against an ISSUED or PARTIALLY_RECEIVED PO. | Must | `purchases.receive` | [FR-18] |
| FR-PUR-010 | The system shall, in one transaction, create one `Asset` (IN_STOCK, with tag, cost, vendor, invoice, warranty) per unit on asset lines, and add RECEIVE movements to the chosen StockLocation for consumable lines. | Must | `purchases.receive` | [FR-18] |
| FR-PUR-011 | The system shall refuse a receipt line whose cumulative accepted quantity (received minus rejected) exceeds the ordered quantity, return 409 `RECEIPT_EXCEEDS_ORDER`, create no GoodsReceipt for that attempt, write an AuditLog row and send a RECEIPT_EXCESS notification so the PO line is reviewed. | Must | `purchases.receive` | [FR-19] |
| FR-PUR-012 | The system shall require one serial per unit on serial-tracked asset lines and reject duplicates. | Must | `purchases.receive` | - |
| FR-PUR-013 | The system shall set the PO and PurchaseRequest to PARTIALLY_RECEIVED or RECEIVED according to cumulative quantities. | Must | system | - |
| FR-PUR-014 | The system shall store the sales tax rate (`taxRate`) and tax amount per line and the invoice file as an Attachment of kind INVOICE. | Must | `purchases.receive` | Data model |
| FR-PUR-015 | The system shall let Finance see all purchases with spend by vendor, category and financial year (July to June), attributing spend to the year of the purchase date. | Must | `reports.finance` | Reports |
| FR-PUR-016 | The system shall let a user create a purchase request from a low-stock alert in one click. | Should | `purchases.create` | [FR-14] |
| FR-PUR-017 | The system shall let a purchase of licenses seats on receipt increase `seatsBought` of the target SoftwareLicense instead of creating assets. | Must | `purchases.receive` | [FR-25] |
| FR-PUR-018 | The system shall not allow the PO creator to be the only approver of the purchase; the engine's self-approval skip applies. | Must | system | Approvals 1 |
| FR-PUR-019 | The system shall print or export a PO as PDF with the PO number, vendor, lines, net, sales tax and gross totals and delivery date. | Should | `purchases.create` | - |
| FR-PUR-020 | The system shall let a holder of `purchases.receive` short-close a PO that is PARTIALLY_RECEIVED and will not be completed by the vendor, through `POST /api/v1/purchase-orders/{id}/short-close` with a reason. The PO becomes SHORT_CLOSED (final, no further receipts), each line records `quantityShortClosed`, the PurchaseRequest becomes SHORT_CLOSED, and request lines that waited for the missing units are notified. When the value of the unreceived quantity exceeds Setting `purchase.shortCloseApprovalAmount` (default, configurable: PKR 50,000) the short-close is held until the Finance head approves it through the PO_SHORT_CLOSE subject. | Must | `purchases.receive` | Purchasing |
| FR-PUR-021 | The system shall let a holder of `purchases.receive` reverse a wrong goods receipt through `POST /api/v1/goods-receipts/{id}/reverse` with a reason, only while none of its assets has been assigned, loaned, ticketed, moved or audited and the stock it added is still on hand. In one transaction the assets of the receipt return from IN_STOCK to ORDERED (their tags stay and are reused by the corrected receipt), RECEIVE movements are cancelled by ADJUST movements with reason RECEIPT_ERROR, seats added to a license are removed if unassigned, PO and request quantities and statuses are recomputed, and the receipt becomes REVERSED. Otherwise the call returns 409 `RECEIPT_IN_USE` with the blocking records. | Must | `purchases.receive` | Corrections, BR-171 |
| FR-PUR-022 | The system shall treat a receipt line with `quantityRejected` greater than 0 as rejected goods: the rejected units create no asset and no stock, the ordered line stays open for that quantity, and the system creates a `VendorReturn` record for the line in status OPEN with vendor, quantity, reason and the receipt reference. | Must | `purchases.receive` | Purchasing |
| FR-PUR-023 | The system shall let Admin follow a `VendorReturn` through OPEN, SENT, then CREDITED, REPLACED or CLOSED, record the debit note reference, the credit amount and dates, attach the debit note, and raise a manual vendor return for consumable stock found faulty (an ADJUST with reason VENDOR_RETURN). Every status change is audited and Finance sees open returns and expected credits in the purchases report. | Must | `purchases.receive` | Purchasing |
| FR-PUR-024 | The system shall keep for every PurchaseRequest and PurchaseOrder a net total, a sales tax total and a gross total (net plus tax), computed from line quantity, unit price and `taxRate`. The approval bands, the 5% price tolerance and Setting limits compare the gross total. Reports show all three figures, and the tax basis (gross) is stated on screen. | Must | `purchases.create` | Pakistan tax, BR-125 |
| FR-PUR-025 | The system shall record on each `GoodsReceipt` the invoice net amount, sales tax amount, withholding tax rate (default taken from the vendor, editable), withholding tax amount and the payable amount (gross minus withholding), all in Decimal(14,2). A vendor without a tax number (NTN) is flagged on the PO and the receipt, and Finance sees the withholding total per vendor and per month. | Must | `purchases.receive` | Pakistan tax, BR-125 |
| FR-PUR-026 | The system shall let the purchase request owner attach up to 3 quotes (`PurchaseQuote`: vendor, quote reference, amount, valid until, file of kind QUOTE, selected flag) and shall require at least 3 quotes when the gross total is at or above Setting `purchase.quotesRequiredAbove` (default, configurable: PKR 100,000). A request may go with fewer quotes only with a written exception reason of at least 10 characters, which approvers see. The selected quote sets the vendor and prices; choosing a quote that is not the lowest needs a written reason. | Must | `purchases.create` | Purchasing |
| FR-PUR-027 | The system shall let the Finance head and the department head see, on the purchase detail, the quotes, the exception reason, the approval chain, the receipts, the reversals, the vendor returns and the short-close record in one timeline. | Should | `purchases.read` | Purchasing |

Main flow.

1. A user creates a PurchaseRequest, from scratch or from a low-stock alert, an unmet request line or a seat shortfall.
2. The user submits it; the engine builds the chain from the total and categories and notifies the first approver.
3. After final approval, status APPROVED; Admin creates and issues the PurchaseOrder (printed or exported as PDF); the PurchaseRequest becomes ORDERED.
4. On delivery Admin records a GoodsReceipt. Rejected units create a vendor return. In one transaction assets are created, stock added, PO and request statuses updated, and the audit log written.
5. Unfulfilled request lines that referenced the purchase are notified.

Alternative and exception flows.

1. Receipt quantity above the ordered quantity: refused and flagged [FR-19].
2. Partial delivery: PO becomes PARTIALLY_RECEIVED; a later receipt completes it.
3. PO issued before approval: refused [FR-20].
4. Rejection by any approver: PurchaseRequest REJECTED with reason; the creator may copy it into a new draft.
5. Price change over tolerance at PO stage: goes back to PENDING_APPROVAL.
6. Receipt transaction fails on the 40th unit: the whole receipt rolls back, no partial assets.
7. The vendor will not deliver the rest: Admin short-closes the PO with a reason; above the limit the Finance head approves first.
8. A receipt was posted against the wrong PO line: Admin reverses it (FR-PUR-021) while nothing has been assigned, then posts the right one.
9. Goods arrive damaged: Admin posts the receipt with a rejected quantity; a vendor return is opened and later credited or replaced.
10. A quote total is at or above the quote limit and only one quote is attached: submit is refused with 400 `VALIDATION_FAILED` unless an exception reason is given.

Validation rules.

| Field | Rule |
| --- | --- |
| quantity | Integer 1 to 10,000 per line. |
| unit price | Decimal(14,2) greater than 0. |
| expected delivery | On or after the PO date. |
| invoice reference | 1 to 60 characters, unique per vendor. |
| warranty end | On or after the receipt date. |
| tax rate | 0 to 100 percent, up to 2 decimals; withholding rate 0 to 100 percent. |
| quote | Up to 3 per purchase request; amount Decimal(14,2) greater than 0; valid until on or after today. |
| short-close reason, reversal reason | Required, 10 to 1,000 characters. |

### 3.11 Disposal (DSP)

Retires and disposes of assets with Finance approval, data wipe record, method and certificate. Main actors: IT, Admin, Finance head.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-DSP-001 | The system shall let IT or Admin propose a disposal (`Disposal` status PROPOSED) for an asset with a reason (end of life, beyond repair, obsolete, lost) and a method (RESALE, DONATION, SCRAP, WRITE_OFF). | Must | `disposals.propose` | Disposal 1 |
| FR-DSP-002 | The system shall leave the asset status unchanged when a disposal is proposed for an IN_STOCK, IN_REPAIR or LOST asset (LOST only for WRITE_OFF). It shall set `Asset.disposalPending` to true and `Asset.pendingDisposalId` to the new Disposal in the same transaction. | Must | `disposals.propose` | - |
| FR-DSP-003 | The system shall refuse a proposal for an ASSIGNED or ON_LOAN asset with 409 `CONFLICT` until it is returned. | Must | `disposals.propose` | - |
| FR-DSP-004 | The system shall route disposal and write-off through the engine with one definition. A disposal (RESALE, DONATION, SCRAP) is approved by the Finance head, and its approval record is created when the disposal is proposed. A write-off of a lost asset is approved by the line manager and then the Finance head, for any value, and its WRITE_OFF approval record is created when the loss is reported (loan loss review, ticket loss or return line). A Disposal of method WRITE_OFF links that already approved record and creates no second approval. | Must | system | Default approval rules |
| FR-DSP-005 | The system shall refuse to complete a disposal until the Disposal is APPROVED, and shall return 409 `NOT_FULLY_APPROVED` otherwise. | Must | `disposals.approve` | [FR-21] |
| FR-DSP-006 | The system shall refuse to complete a disposal of a data-bearing asset (laptop, PC, phone, drive; flag on category) until a data wipe method is recorded other than NOT_APPLICABLE, with the wiped by user and time. | Must | `disposals.propose` | [FR-21] |
| FR-DSP-007 | The system shall record `DataWipeMethod` (CLEAR, PURGE, DESTROY, NOT_APPLICABLE) aligned with NIST SP 800-88 and allow NOT_APPLICABLE only for non-data categories. | Must | `disposals.propose` | Disposal 3 |
| FR-DSP-008 | The system shall record proceeds, buyer or recipient, certificate or receipt attachment and the book value at disposal (frozen from the live calculation at completion). | Must | `disposals.propose` | Disposal 4-5 |
| FR-DSP-009 | The system shall require a certificate or receipt attachment for SCRAP and DONATION methods. | Must | `disposals.propose` | Disposal 4 |
| FR-DSP-010 | The system shall, on completion, set the asset DISPOSED in the same transaction and keep it in the register permanently. | Must | `disposals.approve` | Disposal 5 |
| FR-DSP-011 | The system shall mark a Disposal REJECTED with a mandatory reason and clear `disposalPending` and `pendingDisposalId` on the asset. The asset status is never changed, so no reverse transition exists (BR-137). | Must | `disposals.approve` | - |
| FR-DSP-012 | The system shall prevent any edit or delete of a COMPLETED Disposal. | Must | system | Integrity |
| FR-DSP-013 | The system shall list disposals with filters by method, status, date and show total proceeds and loss per period for Finance. | Should | `disposals.read` | Reports |
| FR-DSP-014 | The system shall refuse to assign, loan or put into a new disposal any asset whose `disposalPending` is true, with 409 `DISPOSAL_PENDING`, and shall write a `*.denied` audit row. | Must | `assets.assign`, `loans.manage` | BR-161 |
| FR-DSP-015 | The system shall, when Finance approves a Disposal, move an IN_STOCK or IN_REPAIR asset to RETIRED in the same transaction (a LOST asset stays LOST until a WRITE_OFF completes). `disposalPending` stays true until completion or rejection. | Must | `disposals.approve` | - |
| FR-DSP-016 | The system shall clear `disposalPending` and `pendingDisposalId` when the Disposal is COMPLETED, and show a "Disposal pending" badge on every screen that lists or shows the asset while the flag is set. | Must | system | BR-161 |
| FR-DSP-017 | The system shall allow a loss report to start a write-off from the asset page, a ticket or a loan review, with a reason, a police report reference for theft and an attachment, creating the WRITE_OFF approval chain at that moment (FR-DSP-004). A rejected write-off returns the asset to its earlier status and notifies the reporter. | Must | `disposals.propose`, `assets.update` | Loss and damage |

Main flow.

1. IT or Admin opens an asset and selects "Propose disposal", entering reason and method.
2. The system leaves the asset status as it is, sets `disposalPending`, and creates the Disposal and its approval chain (Finance head) at the proposal.
3. Finance approves or rejects with reason. On approval an IN_STOCK or IN_REPAIR asset moves to RETIRED.
4. After approval, IT records the data wipe (who, when, method) and uploads the certificate.
5. IT completes the disposal; the system freezes book value, records proceeds, sets the asset DISPOSED and clears the flag.

Alternative and exception flows.

1. Complete before approval: refused [FR-21].
2. Complete without data wipe on a data-bearing asset: refused [FR-21].
3. Rejection: the pending flag is cleared, the status was never changed, and the proposer is notified.
4. Lost asset written off: WRITE_OFF approval, no wipe needed (method NOT_APPLICABLE allowed), asset LOST to DISPOSED.
5. Finance head is the proposer: the self-approval skip routes it to the fallback approver.
6. Assign, loan or second disposal while the flag is set: refused with 409 `DISPOSAL_PENDING`.

Validation rules.

| Field | Rule |
| --- | --- |
| reason | Required, 10 to 1,000 characters. |
| proceeds | 0 or more, Decimal(14,2); required for RESALE. |
| wipe date | Not in the future, not before the proposal date. |
| certificate file | PDF or image, up to 10 MB. |

### 3.12 Notifications and scheduled jobs (NTF)

Delivers in-app alerts and runs the daily jobs that create them. Main actors: all users (recipients), System Admin (job control).

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-NTF-001 | The system shall create a `Notification` row (user, type, title, message, link, read at, `dedupeKey`) for each event, with the `NotificationType` values listed in section 4.4 (the catalogue is in 5.3). | Must | system | Modules 11 |
| FR-NTF-002 | The system shall enforce a unique key per (type, subject id, recipient, date or threshold) so a rerun never creates a duplicate notification. | Must | system | Data model |
| FR-NTF-003 | The system shall show a bell with the unread count and a list of the 50 most recent notifications for the signed-in user, and mark one or all as read. | Must | none (own) | Frontend |
| FR-NTF-004 | The system shall link every notification to the record it concerns and shall check permission on that record when opened. | Must | none | - |
| FR-NTF-005 | The system shall run a daily low-stock job that creates LOW_STOCK alerts for levels at or below the reorder point (first crossing, then once a day while low). | Must | system | [FR-14] |
| FR-NTF-006 | The system shall run a daily warranty job that notifies IT 30 days (default, configurable) before `warrantyEnd` of any asset not DISPOSED. | Must | system | Alerts |
| FR-NTF-007 | The system shall run a daily license job that notifies the license owner at 30 and 7 days before renewal. | Must | system | [FR-26] |
| FR-NTF-008 | The system shall run a daily loan job that sends LOAN_DUE one working day before the due date and runs the overdue ladder (3.5). | Must | system | [FR-23] |
| FR-NTF-009 | The system shall run the daily `approval-reminders` job (09:00 Asia/Karachi, working days) that sends reminders and escalations as in 3.7. | Must | system | Approvals 4 |
| FR-NTF-010 | The system shall run a daily `employee-events` job that applies due MOVER changes and sets cleared leavers INACTIVE; preventive tickets and reservation expiries run in their own jobs (`maintenance-schedules`, `reservation-expiry`, section 5.4). | Must | system | [FR-08] |
| FR-NTF-011 | The system shall run all jobs on the Asia/Karachi clock and count only working days (Monday to Friday, with holidays from the Setting `calendar.holidays`, a list of dates, and weekend days from `calendar.weekend`). | Must | system | Product |
| FR-NTF-012 | The system shall make every job idempotent so running it twice changes nothing the second time. | Must | system | Architecture |
| FR-NTF-013 | The system shall let a user with `jobs.run` trigger any job on demand through `POST /api/v1/jobs/{name}/run` for operations and tests, and return a count of records processed. The optional `asOf` date is accepted only when `NODE_ENV` is development, test or demo, and never for `anonymise-leavers`, `notification-purge`, `token-cleanup`, `audit-purge` or `loan-ladder`; otherwise the call returns 422 `BUSINESS_RULE`. | Must | `jobs.run` | Architecture |
| FR-NTF-014 | The system shall record each job run (name, start, end, status, counts, error) in a `JobRun` row (fields jobName, startedAt, finishedAt, status, itemsProcessed, error, triggeredBy) visible to System Admin. | Should | `jobs.run` | Operations |
| FR-NTF-015 | The system shall isolate failures so one failing record does not stop the rest of a job, and shall log the error with the record id. | Must | system | - |
| FR-NTF-016 | The system shall send the same notifications by email through a configured SMTP server using templates, with a per-user opt-out for non-critical types. Email is off by default (`MAIL_DRIVER=log`); in-app notifications are the primary channel and every requirement works without email. | Should | system | Modules 11 |
| FR-NTF-017 | The system shall let a user choose in their profile (`User.notificationPrefs`) which non-critical notification types to receive. | Could | none | - |
| FR-NTF-018 | The system shall delete read notifications 180 days after they were read, and unread ones after 365 days (Setting `retention.notificationReadDays`, default, configurable; A NFR-RET-09). | Should | system | - |
| FR-NTF-019 | The system shall mark APPROVAL_NEEDED notifications as resolved automatically when the step is decided by anyone. | Should | system | - |
| FR-NTF-020 | The system shall provide a notification inbox page (`GET /api/v1/notifications`) with all notifications of the signed-in user, filters (unread, type, date), paging, mark one or all as read or unread, and a link to the record, in addition to the bell of FR-NTF-003. | Must | none (own) | Frontend |
| FR-NTF-021 | The system shall show a "Waiting for me" block at the top of every role dashboard, computed live (`GET /api/v1/me/waiting`), listing what needs the user's action with count, age and a link: approval steps (own, delegated and escalated), handover acknowledgements, clearance sign-offs, requests to fulfil, reservation offers, seat reclaim notices, vendor returns and contracts ending (for HR). Items older than the escalation threshold are highlighted. | Must | none (own scope) | Frontend, in-app first |
| FR-NTF-022 | The system shall show an approver a banner on every page while they hold a step pending longer than the reminder threshold, when Setting `ntf.showBanner` is true (default, configurable). Escalation proceeds by the timer even if the approver never signs in. | Should | `requests.approve` | Approvals 4 |
| FR-NTF-023 | The system shall send each user at most one in-app daily digest notification (DAILY_DIGEST) at 08:30 on working days when something waits for them, with the counts of FR-NTF-021, unless the user opted out (FR-NTF-017). | Could | system | Notification |
| FR-NTF-024 | The system shall add these notification types to the catalogue: CONTRACT_ENDING, SEAT_RECLAIM_NOTICE, TRANSFER_RECEIVED, ASSIGNMENT_VOIDED, VENDOR_RETURN_OPEN, PO_SHORT_CLOSED, PASSWORD_RESET_BY_ADMIN, ACCOUNT_UNLOCKED, ACCOUNT_LOCKED, DEPARTURE_REASSIGNED, DAILY_DIGEST, JOB_FAILED and BACKUP_FAILED, each with trigger, recipients and dedupe key in section 5.3. | Must | system | Notification |
| FR-NTF-025 | The system shall run two further daily jobs, `contract-expiry` (FR-AUTH-034) and `license-reclaim` (FR-LIC-025), with the same idempotency, advisory lock and JobRun rules as the other jobs, and shall notify System Admin with JOB_FAILED when a job run fails and BACKUP_FAILED when the last backup is older than 26 hours. | Must | system | Operations |

Alternative flows.

1. Recipient inactive: notification goes to the recipient's manager, then to the fallback approver.
2. Job running while another instance of the same job holds the database advisory lock: the second instance exits with JobRun status SKIPPED.
3. Job missed (server down): the next run processes everything overdue, using stored dates rather than "today only".

### 3.13 Reports and dashboard (RPT)

Gives each role a dashboard and a set of filterable reports with CSV export. Main actors: all roles; Finance for cost reports.

Rules common to all reports: each report respects scope (OWN, TEAM, ALL), supports the filters listed, paginates and exports CSV with the same filters, and is read-only.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-RPT-001 | The system shall show each user a dashboard with widgets chosen by permission, as listed in the dashboard table below. | Must | `reports.view` | Modules 12 |
| FR-RPT-002 | The system shall load the dashboard in under 2 seconds at 2,000 assets, using indexed counts. | Must | `reports.view` | NFR Performance |
| FR-RPT-003 | The system shall provide the reports in the report table below, with the filters and columns shown, and enforce the viewer column through permission codes. | Must | see table | Modules 12 |
| FR-RPT-004 | The system shall export any report to CSV (UTF-8 with BOM, comma separated, ISO dates, up to 50,000 rows, formula-safe cells as in FR-MDS-025) through a `POST` request and write an `export.csv` AuditLog row for every CSV export, with the report name, filters and row count. | Must | report permission | Frontend |
| FR-RPT-005 | The system shall calculate book value with the formula in FR-AST-009 so the reports and asset page always agree. | Must | `reports.finance` | [FR-24] |
| FR-RPT-006 | The system shall show date values in Asia/Karachi and money in PKR with a thousands separator. | Must | none | Product |
| FR-RPT-007 | The system shall hide cost columns in asset-based reports from users without `assets.cost.read`, and shall limit cost, depreciation, purchase and disposal reports to holders of `reports.finance`. | Must | `reports.finance`, `assets.cost.read` | Permission matrix |
| FR-RPT-008 | The system shall let a user save a filter set as a named view on list pages, stored in the browser (no server entity in version 1). | Could | none | - |
| FR-RPT-009 | The system shall freeze monthly depreciation snapshots for Finance, store them read-only, and produce the year-end snapshot report R33 on 30 June. | Should | `reports.finance` | Data model |
| FR-RPT-010 | The system shall provide a saved-report schedule that emails a report to a role. | Could | `reports.view` | - |
| FR-RPT-011 | The system shall show on the Finance dashboard the share of approvals decided within 2 working days over the last 90 days against the 95% target. | Should | `reports.finance` | Success measures |
| FR-RPT-012 | The system shall compute unused license seats percent and flag values above the target of 5%. | Should | `reports.view` | Success measures |
| FR-RPT-013 | The system shall show a Super Admin an executive dashboard and an executive overrides report (R27) so every override is visible to management with its reason. | Should | `reports.view` | Super Admin |
| FR-RPT-014 | The system shall attribute figures to a financial year (1 July to 30 June) by fixed dates: spend by the purchase date, depreciation by the in-service date, license spend by the billing date, and disposals by the completion date. The year-end snapshot (R33) stores the register, book values and stock values at the year end and cannot be edited. | Should | `reports.finance` | BR-125 |
| FR-RPT-015 | The system shall provide a printable holdings sheet for one user (R32): every asset, loan and license seat they hold, with tag, model, condition and date, as a PDF for HR at exit and for the person to sign. Cost columns appear only for holders of `assets.cost.read`. Each PDF export writes `export.pdf`. | Should | `employees.read`, `assets.read` | Leaver |
| FR-RPT-016 | The system shall provide the reports R28 to R36 listed in the report table, with the same scope, filter, export and audit rules as R1 to R27. | Should | see table | Modules 12 |

Reports.

| # | Report | Filters | Columns | Visible to |
| --- | --- | --- | --- | --- |
| R1 | Assets by status | category, location, floor, department, status | status, count, share, total purchase cost | IT, Admin, Finance, System Admin, Super Admin |
| R2 | Assets by holder | department, floor, holder, category | holder, department, floor, tag, model, since | IT, Admin, HR (names only), Managers (TEAM), Super Admin |
| R3 | Assets by floor and location | floor, room, category | location, count by category, count by status | IT, Admin, System Admin, Super Admin |
| R4 | Asset register export | all asset fields and custom fields | tag, serial, model, category, status, condition, location, holder, purchase date, cost, warranty end | IT, Admin (own categories), Finance, System Admin, Super Admin |
| R5 | Warranty ending | days ahead (default 30), category, vendor | tag, model, warranty end, holder, days left, open tickets | IT, Admin, Finance, Super Admin |
| R6 | Depreciation and book value | financial year, category, as-of date | tag, cost, salvage, useful life, months elapsed, accumulated depreciation, book value | Finance, System Admin, Super Admin |
| R7 | End-of-life and replacement plan | months ahead, category | tag, age, useful life end, repair cost to date, repair-to-book ratio | IT, Finance, Super Admin |
| R8 | Loans and overdue | status, borrower, model, days overdue | borrower, tag, out date, due, days overdue, ladder step, status | IT, Admin, Managers (TEAM), Super Admin |
| R9 | Joiner and leaver | date range, department, event type | employee, event, effective date, items held, open lines, clearance date, last working day | HR, IT, Admin, Super Admin |
| R10 | Clearance status | department, days to last working day | leaver, open lines, seats not revoked, IT sign-off, Admin sign-off | HR, IT, Admin, Super Admin |
| R11 | Stock levels | stock location, category, below reorder only | item, location, quantity, reorder point, value | Admin, IT, Finance, Super Admin |
| R12 | Stock movements | location, item, type, date range, actor | date, item, type, quantity, reference, by | Admin, Finance, Super Admin |
| R13 | Shrinkage | floor, item, reason code, period | item, floor, reason code, quantity lost, value lost | Admin, Finance, Super Admin |
| R14 | Pantry usage per floor | floor, item, period | floor, item, bulk issued, returned, net usage | Admin, Finance, Super Admin |
| R15 | License spend | license, vendor, department, period | license, seats, monthly cost PKR, annual cost, cost per employee | Finance, IT, Super Admin |
| R16 | Unused seats | license, department | license, unused seats, unit cost, wasted cost, last used | IT, Finance, Super Admin |
| R17 | License renewals due | days ahead (default 60) | license, renewal date, auto-renew, annual cost, owner | IT, Finance, Super Admin |
| R18 | Seat history | license, user, date range | user, seat, assigned at, by, revoked at | IT, Finance, System Admin, Super Admin |
| R19 | Maintenance and repair cost | asset, category, vendor, period, ticket type | tag, ticket, opened, closed, cost, downtime hours, vendor, warranty claim | IT, Admin, Finance, Super Admin |
| R20 | Repeat faults | period, minimum count | tag, model, fault count, total cost | IT, Super Admin |
| R21 | Approval turnaround | subject, approver, department, period | approver, steps, median hours, share within 2 working days, escalations | Finance, System Admin, IT, Super Admin |
| R22 | Urgent requests | requester, approver, period, outcome | requester, request, value, urgent reason, fulfilled before approval, outcome | Finance, System Admin, IT, Super Admin |
| R23 | Purchases | status, vendor, category, period, financial year | request, vendor, net, sales tax, gross, status, approvers, received percent, short-closed quantity, open vendor returns | Finance, IT, Admin, Super Admin |
| R24 | Disposals | method, period, status | tag, method, book value at disposal, proceeds, wipe, approved by | Finance, IT, Super Admin |
| R25 | Audit accuracy | audit session (`AssetAudit`), floor | session, counted, found right, missing, wrong place, accuracy percent | IT, Admin, Finance, Super Admin |
| R26 | Team equipment | none | direct report, items held, seats held | Managers (TEAM), Super Admin |
| R27 | Executive overrides | subject, Super Admin, period | date, subject, number, Super Admin, skipped approvers, reason, outcome | Super Admin, System Admin, Finance |
| R28 | Asset ageing | category, age band | tag, model, in-service date, age, useful life end, past useful life | IT, Finance, Super Admin |
| R29 | Idle assets | days without holder or movement (default 90) | tag, model, status, location, last movement, days idle | IT, Admin, Super Admin |
| R30 | Warranty expired and still in use | category, vendor | tag, model, warranty end, holder, open tickets | IT, Finance, Super Admin |
| R31 | Department spend | department, financial year, kind (purchases, licenses, repairs) | department, purchases, license cost, repair cost, total | Finance, Super Admin |
| R32 | Holdings sheet (PDF) | user | person, items held, seats held, condition, date | HR, IT, Admin, Super Admin |
| R33 | Year-end snapshot | financial year | register count, cost, accumulated depreciation, book value, stock value | Finance, Super Admin |
| R34 | Seat reclaim candidates | license, days unused | license, user, last used, seat cost, notice status | IT, Finance, Super Admin |
| R35 | Contracts ending | days ahead (default 30), employment type | person, employment type, contract end, items held, event status | HR, IT, Super Admin |
| R36 | Purchase exceptions | period, vendor | short-closed POs, reversed receipts, rejected goods, open vendor returns, withholding tax total | Finance, Admin, Super Admin |

Dashboard widgets per role.

| Role | Widgets |
| --- | --- |
| EMPLOYEE | My items count, my open requests, my active loans with due dates, my software seats, unread notifications. "Waiting for me" block (FR-NTF-021). |
| MANAGER | Team items count, pending approvals for me (with age), team requests in progress, team loans due soon. "Waiting for me" block (FR-NTF-021). |
| HR | Open joiners and leavers, clearance status per leaver, movers scheduled in the next 30 days. Contracts ending in 30 days. "Waiting for me" block (FR-NTF-021). |
| IT_ASSET_MANAGER | Assets by status, IT request queue, open tickets by priority, loans due or overdue, warranty ending, licenses renewing, unused seats. Seat reclaim candidates. "Waiting for me" block (FR-NTF-021). |
| ADMIN_STORE | Non-IT assets by status, request queue, low-stock items, pantry levels per floor, recent bulk issues, adjustments awaiting approval. Open vendor returns. "Waiting for me" block (FR-NTF-021). |
| FINANCE | Monthly license spend, book value total, purchases awaiting approval, disposals awaiting approval, approval turnaround vs target, unused seat percent. Purchases with short-close or withholding exceptions. "Waiting for me" block (FR-NTF-021). |
| SUPER_ADMIN | Executive dashboard (SCR-79): all pending approvals across chains by age with Approve and Override actions, executive overrides in the last 90 days, total assets and book value, license and purchase spend this month, open urgent requests, approval turnaround vs target, audit chain status. "Waiting for me" block (FR-NTF-021). |
| SYSTEM_ADMIN | All widgets above in summary, job run status, users and roles count, recent audit entries, failed logins last 24 hours. "Waiting for me" block (FR-NTF-021). |

Alternative flows.

1. A report asked for beyond 50,000 rows: 400 `VALIDATION_FAILED` asking for narrower filters.
2. A user opens a report without the permission: 403 `FORBIDDEN`; the menu entry is hidden.
3. Depreciation report for an as-of date before an in-service date: asset shown with zero depreciation.

### 3.14 Audit log (AUD)

Keeps an append-only, tamper-evident record of who did what, when, why and from where, for every change to assets, assignments, stock, approvals, configuration and access. The owner rates accountability as the most important property of the system, so every requirement here is a Must for the writing side. Main actors: System Admin, Super Admin (read, export, two-person confirm), Finance (read), auditors.

| ID | Requirement | Priority | Permission code | Ref |
| --- | --- | --- | --- | --- |
| FR-AUD-001 | The system shall write an `AuditLog` row (actor, action, entity type, entity id, before JSON, after JSON, time, IP, request id) for every create, update, status change, decision, assignment, stock movement and configuration change. | Must | system | Permission matrix |
| FR-AUD-002 | The system shall write the AuditLog row inside the same database transaction as the change, so neither exists without the other. | Must | system | Architecture |
| FR-AUD-003 | The system shall reject UPDATE and DELETE on `AuditLog` with a database trigger and shall grant the application role INSERT and SELECT only. | Must | system | Integrity |
| FR-AUD-004 | The system shall strip passwords, hashes, tokens and attachment keys from the before and after JSON, and shall keep personal data out of snapshots: users are referred to by id, and email and phone are masked, so anonymising a leaver (FR-AUTH-019) leaves nothing to scrub in rows that are hashed. | Must | system | Integrity |
| FR-AUD-005 | The system shall log successful and failed logins, logouts, password changes, role changes and permission-denied events (403) with actor and route. | Must | system | NFR Security |
| FR-AUD-006 | The system shall log each delegation action with both the acting user and the delegator. | Must | system | Approvals 3 |
| FR-AUD-007 | The system shall provide an audit screen with filters by actor, entity type, entity id, action and date range, and a before-and-after diff view. | Should | `audit.read` | - |
| FR-AUD-008 | The system shall show the audit entries of one record on that record's timeline for users who can read the record, hiding IP and request id unless they hold `audit.read`. | Should | `assets.read` | Frontend |
| FR-AUD-009 | The system shall keep audit rows for 7 years (default, configurable) and shall not remove any earlier. The only removal path is the yearly `audit-purge` job, which runs as the database role `ims_retention`, first writes an anchor row for the new first sequence, and removes only rows older than the retention period read from the Setting table. | Must | system | Data and privacy |
| FR-AUD-010 | The system shall keep audit rows after a leaver is anonymised, replacing only the actor name display. | Should | system | Data and privacy |
| FR-AUD-011 | The system shall export a filtered audit view to CSV and log the export itself. The export is a `POST` with a reason, not a link. | Should | `audit.read` | - |
| FR-AUD-012 | The system shall expose no API to edit or delete audit rows. | Must | system | Security |
| FR-AUD-013 | The system shall require a `reason` (10 to 1,000 characters, not blank) for the sensitive actions marked "Reason required: Y" in 3.14.1: rejections (minimum length `approval.rejectMinChars`, default 10), write-offs, voids, reversals, transfers, short-closes, stock adjustments, overrides, disposal steps, status changes made by IT, cancellation of a request by a fulfiller (not by the requester), role and permission changes, setting changes and manual corrections. The API shall return 400 `VALIDATION_FAILED` without it, and the reason shall be stored in `AuditLog.reason`. | Must | system | Accountability |
| FR-AUD-014 | The system shall store `onBehalfOfId` when a delegate decides for an approver, and when a user with `requests.create.onbehalf` raises a walk-up request for someone else. `actorId` is always the person who pressed the button and `onBehalfOfId` is the person it was done for. | Must | system | Accountability |
| FR-AUD-015 | The system shall write rows done by scheduled jobs with `actorType` SYSTEM_JOB and `jobName` set, and rows done by the seed with `actorType` IMPORT and the source in `jobName`. `actorId` is null for these rows. A CSV import started by a user is that user's action: its rows carry the user as `actorId`, the import batch id in `after.importId` and one `correlationId` per import. | Must | system | Accountability |
| FR-AUD-016 | The system shall give every business action one `correlationId` (UUID) and write it on every AuditLog row that the action produces, so that rows of one action group together (for example a goods receipt that creates 40 assets, 40 history rows and one stock movement). | Must | system | Accountability |
| FR-AUD-017 | The system shall write a row with `outcome` DENIED and an action ending in `.denied` for each rejected business attempt: INSUFFICIENT_STOCK, NO_FREE_SEAT, SELF_APPROVAL, INVALID_TRANSITION, DISPOSAL_PENDING, and permission failures (`access.denied`). The row is written in its own short transaction after the refused action has rolled back (never while the same request still holds the chain head lock), so it survives the rollback. Repeated denied rows from one actor for the same action within one minute are merged into one row with a counter, and failed-login rows are throttled per email hash and IP in the same way. | Must | system | Accountability |
| FR-AUD-018 | The system shall write an audit row for sensitive reads and exports: asset cost and financial reports, audit log views and exports, views of another person's personal employee data, and every CSV or PDF export (with filters and row count). One row is written per search, view or export, not per record shown. | Must | system | Accountability |
| FR-AUD-019 | The system shall store the `sessionId` (the refresh token family id) on every audit row written for a signed-in user, so all actions of one login can be listed. | Must | system | Accountability |
| FR-AUD-020 | The system shall chain audit rows with a hash. Each row stores `sequence`, `prevHash` and `rowHash`, where `rowHash` is HMAC-SHA-256, with a key held outside the database (`AUDIT_HMAC_KEY` in the environment or secret store), of the canonical content of the exact stored values (including `createdAt`) plus `prevHash` (4.6.11). The daily head (sequence and hash) is also exported to a place the database administrator cannot write (FR-AUD-037). Verification proves the chain was not changed since that export; it does not prove what happened before the first row. The first row uses 64 zeros as `prevHash`. | Must | system | Tamper evidence |
| FR-AUD-021 | The system shall run the job `audit-verify` daily at 03:00 Asia/Karachi. It shall recompute the whole chain from the last anchor, record the result in a `JobRun`, and on any break (missing sequence, wrong `prevHash` or wrong `rowHash`) create a critical AUDIT_CHAIN_BROKEN notification for every System Admin and Super Admin. | Must | `jobs.run` | Tamper evidence |
| FR-AUD-022 | The system shall generate `createdAt` in the application (UTC, millisecond precision), pass it in the INSERT, compute `rowHash` over that exact stored value, never accept a client time for an audit row, and display it in Asia/Karachi. The database trigger does not compute the hash: it only checks that `prevHash` equals the value in `audit_chain_head` and that `sequence` is the next number. Server clocks shall be synchronised by NTP. | Must | system | Time accuracy |
| FR-AUD-023 | The system shall provide a per-user activity report (everything user U did, with filters by date, action and entity type) and a per-record history (everything that happened to one record, oldest first, with the actor, reason and before and after of each step). | Must | `audit.read` | Who did what |
| FR-AUD-024 | The system shall answer two custody questions: "who held asset X on date D" and "what did user U hold on date D". The answer is rebuilt from Assignment, Loan and LicenseSeat history plus audit rows, and shall include assets, pool loans and software seats. | Must | `audit.read` | Custody |
| FR-AUD-025 | The system shall enforce separation of duties: nobody approves their own request, stock adjustment, write-off or disposal, and nobody confirms their own change of a System Admin or Super Admin role. This applies to every role including the Super Admin. A refusal writes a `*.denied` row. | Must | system | Separation of duties |
| FR-AUD-026 | The system shall require a second, different person to confirm any change that grants or removes the SYSTEM_ADMIN or SUPER_ADMIN role (default, configurable by Setting `security.twoPersonAdminChange`). The proposer and the confirmer must each be an active holder of SUPER_ADMIN or SYSTEM_ADMIN, a change to SUPER_ADMIN can be proposed only by a holder of `superadmin.manage`, and the CEO can be the proposer or the confirmer but never both (BR-186). The same mechanism also confirms the admin password reset of FR-AUTH-029 and the changes of FR-CFG-032 (change type PASSWORD_RESET, SETTING, APPROVAL_RULE). The pending change is stored as a `PendingAdminChange` (with `roleCode` or change type) and expires after 48 hours. When fewer than two eligible people are active, the rule is skipped and the row says so. | Must | `users.manage` | Separation of duties |
| FR-AUD-027 | The system shall forbid shared and generic accounts: one account per person, a unique work email and employee code, no login for the `system` actor, and a seed check that fails on accounts such as `admin@` without an owner. Jobs use the system actor, not a user. | Must | `users.manage` | Accountability |
| FR-AUD-028 | The system shall mark every mutating route (POST, PUT, PATCH, DELETE) with an `@Audited(action)` decorator whose action is in the catalogue 3.14.1, and a CI test shall list the routes from the OpenAPI document and fail the build when a mutating route has no decorator or names an action that is not in the catalogue. The feature tests assert the audit rows of their own actions. | Must | system | Completeness |
| FR-AUD-029 | The system shall abort the whole business action and return 500 `INTERNAL_ERROR` when the audit row cannot be written. No change may be saved without its audit row. | Must | system | Completeness |
| FR-AUD-030 | The system shall restrict reading of the audit log to `audit.read`, `audit.read.financial` and `audit.export` holders (the SUPER_ADMIN role holds all three), and shall write an `audit.view` row for each search, record history, activity report, custody lookup and export. | Must | `audit.read` | Access control |
| FR-AUD-031 | The system shall keep the action names of 3.14.1 as a fixed list in code. A new mutating endpoint without a catalogue entry fails the coverage test (FR-AUD-028). | Must | system | Completeness |
| FR-AUD-032 | The system shall never accept impersonation: no user may act as another user, and the actor of a row is always taken from the verified access token, never from the request body. | Must | system | Accountability |
| FR-AUD-033 | The system shall show the chain status (last verified time, last sequence, result) on the verification screen and let a System Admin start a run on demand. A Super Admin can see the same screen. | Should | `jobs.run` | Tamper evidence |
| FR-AUD-034 | The system shall write an `approval.override` row for every executive override, with the reason, the Super Admin as `actorId`, the override Approval row and every skipped step in `after`, and one `correlationId` shared with the subject approval rows. The row is visible from the record history and from the Executive overrides report (R27). | Must | system | Super Admin, BR-179 to BR-182 |
| FR-AUD-035 | The system shall write `superadmin.role.grant` and `superadmin.role.revoke` rows when a confirmed change adds or removes the SUPER_ADMIN role, and `admin.change.request`, `admin.change.confirm` and `admin.change.reject` rows for each step of the two-person flow, each with proposer, confirmer, target user and reason. | Must | system | Super Admin, BR-186 |
| FR-AUD-036 | The system shall apply the hard limits to every role including SUPER_ADMIN: no endpoint edits or deletes audit rows (FR-AUD-012), no self-approval (FR-AUD-025), and no impersonation (FR-AUD-032). A test shall prove each with a Super Admin token. | Must | system | BR-184, BR-185 |
| FR-AUD-037 | The system shall export the audit chain head (sequence, `rowHash`, time) once a day after `audit-verify`, by email to every Super Admin and by appending it to a file outside the database volume (`AUDIT_ANCHOR_PATH`), and `audit-verify` shall compare the stored chain with the last exported head. A missing or changed head raises AUDIT_CHAIN_BROKEN. | Must | `jobs.run` | Tamper evidence |
| FR-AUD-038 | The system shall give every service one transaction path: `PrismaService.runInTx(fn)` backed by request-scoped storage (nestjs-cls), so that `AuditService` reads the same transaction client as the business code and no service passes `tx` by hand. Transactions use `maxWait` and `timeout` of 15 seconds and a connection pool of at least 10. | Must | system | Architecture |
| FR-AUD-039 | The system shall take the audit chain head lock as late as possible in the transaction (immediately before the first audit INSERT) and hold it to commit, set `lock_timeout` to 10 seconds, and on a lock or transaction timeout roll the whole business action back and return 503 `SERVICE_BUSY` with `Retry-After: 2`. No partial change and no audit gap remains. The refusal is not written inside the rolled-back transaction. | Must | system | Architecture |
| FR-AUD-040 | The system shall never read inside a transaction after a failed statement. Insert paths that can hit a unique rule use `INSERT ... ON CONFLICT DO NOTHING RETURNING` followed by a `SELECT`, or a `SAVEPOINT`. Writes that target a partial or expression unique index (settings, open license seats, open reservations, open assignments) use raw SQL `ON CONFLICT (columns) WHERE predicate`, each with a parallel test. Database errors are mapped to the API error codes by constraint name (for example `uq_assignments_open_per_asset` to 409 `CONFLICT` with the holder), in one mapper, and no custom SQLSTATE is relied on. | Must | system | Integrity, decision 11 |
| FR-AUD-041 | The system shall load the seed through the same services that the application uses, so every seeded record has its audit row and its place in the chain. Records that need a past or in-flight state that no service can produce (for example an approval already in progress) are inserted through a repository helper with `actorType` IMPORT, which still writes chained audit rows. The seed uses `SEED_MODE` set to small, full or none (default full in development and demo, small when `NODE_ENV=test`); production starts only with `none` and creates the first System Admin and Super Admin once, with random passwords printed once. | Must | system | Integrity, decision 10 |
| FR-AUD-042 | The system shall record every new action introduced in 3.1 to 3.13 (transfer, move, void, reverse, short-close, vendor return, import, reclaim, reassignment, session, unlock, reset) under the names in 3.14.1, with the reason where marked, so the audit trail covers the added features in the same way as the original ones. | Must | system | Completeness |

Alternative flows.

1. The change transaction rolls back: the audit row rolls back with it, so no audit entry for a change that did not happen.
2. A denied action (403) or a refused business attempt: a separate AuditLog row with a `.denied` action (`access.denied` for 403) and `outcome` DENIED is written outside the rolled-back transaction.
3. A direct SQL UPDATE on AuditLog: the trigger raises an exception and no row changes.
4. The audit row cannot be written: the business transaction rolls back and the caller gets 500 `INTERNAL_ERROR` (FR-AUD-029); a lock or transaction timeout gives 503 `SERVICE_BUSY` (FR-AUD-039).
5. Two actions write at the same moment: the single chain head row is locked, so one waits (up to the lock timeout) and sequence numbers stay strict (4.6.11).
6. The `audit-verify` job finds a break: AUDIT_CHAIN_BROKEN goes to all System Admins and the break stays visible on SCR-78 until the cause is recorded (BR-174).
7. Fewer than two eligible people exist (active holders of SYSTEM_ADMIN or SUPER_ADMIN): the two-person rule is skipped, the row records "single admin", and a warning shows on the users screen.
8. The proposer of a SUPER_ADMIN or SYSTEM_ADMIN change tries to confirm it, or the same CEO account is both proposer and confirmer: 403 `SELF_APPROVAL` and an `admin.change.confirm.denied` row.
9. A Super Admin tries to override a chain they started: 403 `SELF_APPROVAL` and an `approval.override.denied` row.

#### 3.14.1 Audit event catalogue

Every mutating endpoint writes at least one of these actions. Names are dotted verbs, fixed in code (FR-AUD-031). "Reason required" means the API refuses the call without a `reason` (FR-AUD-013). "Before/after" means the row holds the `before` and `after` JSON. A star in a name stands for the several actions listed in the notes column of the group.

##### Access and sessions

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| auth.login.success | A user signs in | N | N |
| auth.login.failed | A sign-in fails (email stored as a hash, never the password) | N | N |
| auth.logout | A user signs out or the session is revoked | N | N |
| auth.password.change | A user changes their own password | N | N |
| auth.password.reset | A reset link is requested or used | N | N |
| auth.password.reset.admin | An admin issues a temporary password (never stored in the row) | Y | N |
| auth.password.first_change | A user completes the forced first-login password change | N | N |
| auth.session.revoke | A user signs out another session, or an admin revokes all sessions of a user | Y for admin | N |
| auth.account.lock | An account locks (or, for an admin account, is delayed) after repeated failures | N | N |
| auth.account.unlock | An admin unlocks an account (`users.manage`) | Y | Y |
| access.denied | A request is refused with 403 | N | N |
| user.create | A user account is created | N | Y |
| user.update | Profile, manager, floor or desk changes | N | Y |
| user.deactivate | An account is deactivated | Y | Y |
| user.bulk_department | HR changes the department of selected users | Y | Y |
| user.employment.update | Employment type or contract end date changes, or a contract is extended | Y | Y |
| user.role.change | A role is added to or removed from a user (applied directly, or applied after a confirmed admin change) | Y | Y |
| superadmin.role.grant | The SUPER_ADMIN role is granted after confirmation (two-person rule) | Y | Y |
| superadmin.role.revoke | The SUPER_ADMIN role is removed after confirmation (two-person rule) | Y | Y |
| role.permission.change | A role's permission set or scope changes | Y | Y |
| admin.change.request | A SYSTEM_ADMIN or SUPER_ADMIN grant or removal, an admin password reset, an `approver.*` Setting change or an approval rule change is requested (two-person rule) | Y | Y |
| admin.change.confirm | A second eligible person (Super Admin or System Admin) confirms the pending change | N | Y |
| admin.change.reject | A second eligible person rejects it, or it expires | Y | Y |

##### Assets, custody and licenses

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| asset.create | An asset is registered or created by goods receipt or import | N | Y |
| asset.update | Descriptive fields change | N | Y |
| asset.cost.update | Purchase cost or in-service date changes (Finance override after the lock, BR-126) | Y | Y |
| asset.status.change | Status changes by IT or Admin outside a flow (found, lost, manual correction) | Y | Y |
| asset.correction | A manual correction of holder, location or condition | Y | Y |
| asset.move | An asset without a holder is moved to another location (also from scan-to-move, one row per asset) | Y | Y |
| asset.move.bulk | A bulk move or bulk status change of selected assets (summary row; one asset.move or asset.status.change row per asset) | Y | Y |
| asset.label.print | Labels are printed (Y for a reprint) | Y for reprint | Y |
| assignment.create | An asset is assigned | N | Y |
| assignment.return | An asset is returned with condition | N | Y |
| assignment.transfer | An asset passes from one holder to another person or location | Y | Y |
| assignment.void | A wrong assignment is voided | Y | Y |
| loan.checkout | A pool laptop is checked out | N | Y |
| loan.extend | A loan is extended | Y | Y |
| loan.return | A loan is returned | N | Y |
| loan.mark_lost | A loan is marked lost | Y | Y |
| license.seat.assign | A software seat is assigned | N | Y |
| license.seat.revoke | A seat is revoked | Y | Y |
| license.seat.lastused | The last used date of a seat is set or updated | N | Y |
| license.seat.reclaim.notice | A reclaim notice is sent for an unused seat | N | Y |
| license.seat.reclaim.reply | The holder or manager answers "still needed" | N | Y |
| license.* | License create, update, renew and archive (`license.create`, `license.update`, `license.renew`, `license.renew.approve`, `license.renew.reject`, `license.renew.auto`, `license.archive`) | Y for renew over limit, renew reject and archive | Y |
| attachment.upload, attachment.remove | A file is attached or removed | Y for remove | N |
| assetaudit.* | Physical audit open, scan, close (`assetaudit.open`, `assetaudit.scan`, `assetaudit.close`) | N | Y |

##### Requests, approvals and delegation

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| request.submit | A request is submitted (also on behalf of someone) | N | Y |
| request.cancel | A request is cancelled | Y when cancelled by a fulfiller from IN_FULFILMENT, N when the requester cancels | Y |
| request.fulfil | A request line is fulfilled | N | Y |
| request.estimate.update | IT or Finance changes a server-set line cost | Y | Y |
| approval.approve | An approver approves a step | N | Y |
| approval.approve.executive | A Super Admin approves the current step in place of the assigned approver | N | Y |
| approval.override | A Super Admin approves ahead and skips the remaining steps (executive override, steps become SKIPPED_BY_OVERRIDE) | Y | Y |
| approval.reject | An approver, or a Super Admin acting as executive, rejects a step | Y | Y |
| approval.escalate | A step is escalated by the job or by hand | N | Y |
| approval.supersede | An escalated step and its escalation step are resolved by the first decision (the other becomes SKIPPED) | N | Y |
| approval.reassign | A pending step moves to another approver because the approver left or was deactivated | N | Y |
| approval.skip | A step is skipped because of self-approval or a duplicate | N | Y |
| delegation.create, delegation.end | A delegation window is created, changed or ended (`delegation.create`, `delegation.end`) | Y | Y |

##### Stock

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| stock.receive | Stock is received outside a goods receipt | N | Y |
| stock.issue | One issue to a person or floor | N | Y |
| stock.bulk_issue | A bulk issue to a floor, naming the office boy | N | Y |
| stock.transfer | Stock moves between stock locations | N | Y |
| stock.reverse | A wrong receipt, issue, bulk issue or transfer is reversed by an opposite movement | Y | Y |
| stock.adjust.request | An adjustment is requested | Y | Y |
| stock.adjust.apply | An adjustment is applied, directly or after approval | Y | Y |
| stock.adjust.reject | An adjustment is rejected | Y | Y |
| stockcount.submit | A stock count is submitted | N | Y |
| stockcount.apply | Count differences are applied | Y | Y |

##### Maintenance, purchasing and disposal

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| ticket.create | A fault ticket is opened | N | Y |
| ticket.status.change | A ticket status changes, including IT changes of asset status through a ticket | Y for IT status changes | Y |
| ticket.reopen | A resolved or closed ticket is reopened | Y | Y |
| ticket.autoclose | A resolved ticket is closed by the daily job | N | Y |
| ticket.* | Assign, comment, resolve (`ticket.assign`, `ticket.comment`, `ticket.resolve`) | N | Y |
| purchase.* | Purchase request and order actions (`purchase.request.create`, `purchase.request.submit`, `purchase.approve`, `purchase.reject`, `purchase.order.issue`, `purchase.order.cancel`, `purchase.quote.add`, `purchase.quote.remove`, `purchase.quote.select`, `purchase.order.shortclose`, `purchase.order.shortclose.approve`, `purchase.order.shortclose.reject`) | Y for reject, cancel, quote removal, quote select (not lowest) and short-close | Y |
| receipt.post | A goods receipt is posted | N | Y |
| receipt.reverse | A goods receipt is reversed before any assignment | Y | Y |
| vendorreturn.* | Vendor return create, send, credit, replace and close (`vendorreturn.create`, `vendorreturn.update`, `vendorreturn.close`) | N | Y |
| disposal.propose | A disposal is proposed and `disposalPending` is set | Y | Y |
| disposal.approve | Finance approves; asset may move to RETIRED | N | Y |
| disposal.reject | Finance rejects; flag cleared | Y | Y |
| disposal.wipe | A data wipe is recorded | N | Y |
| disposal.complete | A disposal is completed; asset DISPOSED | Y | Y |
| writeoff.approve | A write-off of a lost asset is approved (WRITE_OFF subject) | Y | Y |
| writeoff.request | A loss is reported and the WRITE_OFF approval chain is created | Y | Y |
| writeoff.reject | A write-off is rejected | Y | Y |

##### People events

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| employee.joiner | A joiner event is created or applied | N | Y |
| employee.leaver | A leaver event is created or applied | N | Y |
| employee.mover | A mover event is created or applied | N | Y |
| employee.reassign.* | A departure reassignment is applied (`employee.reassign.report`, `employee.reassign.head`, `employee.reassign.ticket`, `employee.reassign.approval`, `employee.reassign.request`, `employee.reassign.reservation`) | Y | Y |
| employee.contract.expire | The daily job creates a LEAVER event at a contract end date | N | Y |
| clearance.signoff | IT or Admin signs off a clearance line or clears a leaver | N | Y |
| employee.anonymise | The anonymisation job processes users (one summary row) | N | N |

##### Configuration

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| setting.update | Any Setting value changes | Y | Y |
| customfield.* | Custom field create, update, archive (`customfield.create`, `customfield.update`, `customfield.archive`) | Y for archive | Y |
| approvalrule.* | Approval rule create, update, archive and step changes | Y | Y |
| kit.* | Kit create, update, archive and item changes | N | Y |
| master.* | Category, location, department, vendor, item model, request type and tag prefix changes | Y for archive | Y |
| import.dryrun | A CSV import dry run is run (entity, file hash, counts) | N | N |
| import.run | A CSV import is applied (entity, import batch id, counts; each created or updated record also writes its own create or update row) | N | N |
| demo.reset | The demo data reset runs (only when DEMO_MODE is on) | Y | N |

##### Sensitive reads, exports and jobs

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| export.csv | Any CSV export (report name, filters, row count) | N | N |
| report.view.sensitive | A cost, depreciation, book value, purchase or disposal report is opened | N | N |
| report.year_end_snapshot | The year-end snapshot (R33) is generated by the `year-end-snapshot` job or on demand (financial year, row count) | N | N |
| export.pdf | A PDF is produced (holdings sheet or purchase order) | N | N |
| attachment.view.invoice | An invoice or quote file is downloaded | N | N |
| employee.view.personal | HR, IT, System Admin or Super Admin opens another person's personal profile | N | N |
| audit.view | A search, record history, activity report or custody lookup is run | N | N |
| audit.export | The audit log is exported | Y | N |
| audit.verify | A chain verification run finishes (result and last sequence) | N | N |
| audit.anchor.export | The daily chain head is exported outside the database | N | N |
| audit.purge | The yearly retention job removes rows older than the retention period, after writing an anchor row | N | N |
| job.run | A scheduled or manual job run starts and ends (system actor or the user who ran it) | N | N |

##### Denied attempts

| Action | When it is written | Reason required | Before/after |
| --- | --- | --- | --- |
| stock.issue.denied | An issue is refused with INSUFFICIENT_STOCK | N | N |
| license.seat.assign.denied | A seat assignment is refused with NO_FREE_SEAT | N | N |
| approval.decide.denied | A decision is refused with SELF_APPROVAL | N | N |
| approval.override.denied | An override is refused with SELF_APPROVAL, INVALID_TRANSITION or a stale step | N | N |
| user.role.change.denied | A role change is refused: last Super Admin or System Admin, self-assignment of SUPER_ADMIN or SYSTEM_ADMIN, or a protected permission given to another role | N | N |
| asset.status.change.denied | A move is refused with INVALID_TRANSITION | N | N |
| assignment.create.denied, loan.checkout.denied, disposal.propose.denied | A move is refused with DISPOSAL_PENDING or an open disposal | N | N |
| admin.change.confirm.denied | The requester tried to confirm their own SYSTEM_ADMIN or SUPER_ADMIN change | N | N |
| user.create.denied | A user create or update asked for a role the caller may not grant | N | N |
| auth.password.reset.denied | A direct admin reset of a SYSTEM_ADMIN or SUPER_ADMIN account was refused | N | N |
| assignment.transfer.denied, assignment.void.denied, asset.move.denied | A transfer, void or move is refused with CONFLICT, INVALID_TRANSITION or DISPOSAL_PENDING | N | N |
| receipt.reverse.denied, stock.reverse.denied | A reversal is refused with RECEIPT_IN_USE or INSUFFICIENT_STOCK | N | N |
| employee.departure.denied | Completion or deactivation was refused with DEPARTURE_OPEN | N | N |
| *.denied | Any other refused business attempt gets its action name plus `.denied` and the error code in `after.errorCode` | N | N |

### Permission codes

All permission codes used in this section are defined in the single catalogue in section 5.5, with their descriptions, allowed scopes and default roles.
## 4. Data requirements

### 4.1 Overview

The data layer is a single PostgreSQL 16 database accessed through Prisma. It holds 64 entities (Prisma models). Three further tables, `audit_chain_head`, `audit_chain_anchor` and `audit_retention_config`, exist only in the raw SQL migration (4.6.11) and are not Prisma models. Each entity maps to a snake_case plural table. Prisma `@map` names every column in snake_case, while the Prisma model fields stay camelCase as written in this section. History is never overwritten. Assignments, stock movements, approvals, status changes and audit rows are append-only or closed by a timestamp. Rules that Prisma cannot express are added by a raw SQL migration (section 4.6) and the services rely on them. Mistakes are never edited away: a wrong assignment, receipt or stock movement is voided or reversed by a new linked record (4.1 convention "Void and compensation"). The data model has no entity for repair service contracts or annual maintenance contracts (AMC); they are an explicit exclusion (decision 14). Warranty is tracked only by `Asset.warrantyEnd`.

Conventions used by every entity:

| Convention | Rule |
| --- | --- |
| Primary key | `id String @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid`. Join tables with composite keys are marked in their section. |
| Timestamps | `createdAt DateTime @default(now()) @db.Timestamptz(6)` and `updatedAt DateTime @updatedAt @db.Timestamptz(6)`. Both are omitted from the field tables below to save space, except where an entity differs (AuditLog has no `updatedAt`). |
| Master data | Master data entities also carry `archivedAt DateTime? @db.Timestamptz(6)`. They are marked "Master data: yes" under the purpose sentence. Archived rows are hidden by default and never deleted when referenced. |
| Money | Amounts are `Decimal @db.Decimal(14,2)` with a sibling `currency String @db.Char(3) @default("PKR")`. No floating point anywhere. |
| Quantities | Consumable quantities are `Decimal @db.Decimal(12,3)` so that weights and volumes work. Seat and line counts are `Int`. |
| Time zone | All instants are stored as UTC `timestamptz`. Business dates (start date, renewal date, due date) are `DateTime @db.Date`. Display and job schedules use Asia/Karachi. |
| Foreign keys | `onDelete: Restrict` everywhere unless stated. Nothing cascades deletes, because history must survive. |
| Polymorphic links | `ownerType` or `subjectType` plus `subjectId` pairs (Approval, Attachment, Notification, AuditLog) have no database foreign key. Services validate them. |
| Optimistic locking | Entities edited concurrently by humans (Asset, Request, PurchaseRequest, PurchaseOrder, SoftwareLicense) carry `version Int @default(1)`, incremented on each update. |
| Void and compensation | Nothing is deleted or overwritten to fix a mistake. A wrong assignment is closed with `closeReason` VOIDED (`voidedAt`, `voidedById`, `voidReason`). A wrong goods receipt gets `status` REVERSED and negative RECEIVE-linked ADJUST movements. A wrong stock movement is cancelled by an opposite ADJUST movement that points back through `reversesMovementId`. The original row stays and the link is visible both ways. |
| Raw SQL writes | Prisma `@updatedAt` is applied by the client only. Every hand-written statement in 4.6 sets `updated_at = now()` itself. BigInt columns (`AuditLog.sequence`, `TagSequence.nextValue`) are returned as strings by a global serialiser and are never converted to JavaScript numbers. |

#### 4.1.1 Entity groups

| Group | Entities |
| --- | --- |
| Identity and access | User, Role, Permission, RolePermission, UserRole, RefreshToken, PasswordResetToken |
| Organisation | Department, Location, EmployeeEvent, ClearanceLine, LeaverReassignment |
| Catalogue and configuration | Category, CustomFieldDefinition, ItemModel, Vendor, Kit, KitItem |
| Assets and custody | Asset, AssetHistory, AssetAudit, AssetAuditScan, Assignment, AssetTransfer, Loan, LoanReservation |
| Software | SoftwareLicense, LicenseSeat, LicenseRenewal |
| Stock | StockLocation, StockLevel, StockMovement, StockAdjustment, StockCount, StockCountLine |
| Requests and approvals | RequestType, Request, RequestLine, Comment, ApprovalRule, ApprovalRuleStep, Approval, Delegation |
| Maintenance | MaintenanceTicket, MaintenanceSchedule |
| Purchasing | PurchaseRequest, PurchaseRequestLine, PurchaseQuote, PurchaseOrder, PurchaseOrderLine, GoodsReceipt, GoodsReceiptLine, VendorReturn |
| Disposal | Disposal |
| System | Attachment, Notification, AuditLog, PendingAdminChange, JobRun, Setting, TagSequence, ImportBatch, ImportRowError, YearEndSnapshot |

### 4.2 Entity relationship summary

Cardinality is read from the first entity to the other, for example "1 to many" means one row of the first entity relates to many rows of the other. All foreign keys listed are `onDelete: Restrict`.

| Entity | Relationship | Other entity | Cardinality | Notes |
| --- | --- | --- | --- | --- |
| User | belongs to | Department | many to 1 | `departmentId`, nullable until assigned |
| User | reports to | User | many to 1 | `managerId`, self reference |
| User | works on | Location | many to 1 | `floorLocationId`, a FLOOR location. Required, set directly, never derived |
| User | sits at | Location | many to 1 | `deskLocationId`, a DESK location. Optional and independent of the floor |
| Department | headed by | User | many to 1 | `headId`, nullable; a head is a manager |
| Department | child of | Department | many to 1 | `parentId`, optional hierarchy |
| Department | has default | Kit | many to 1 | `defaultKitId`, optional |
| UserRole | links | User | many to 1 | composite key (userId, roleId) |
| UserRole | links | Role | many to 1 | |
| UserRole | assigned by | User | many to 1 | `assignedById` |
| RolePermission | links | Role | many to 1 | composite key (roleId, permissionId) |
| RolePermission | links | Permission | many to 1 | carries `scope` |
| RefreshToken | belongs to | User | many to 1 | |
| RefreshToken | replaced by | RefreshToken | 1 to 1 | `replacedById`, rotation chain |
| PasswordResetToken | belongs to | User | many to 1 | |
| Location | child of | Location | many to 1 | `parentId`, tree Site > Building > Floor > Room > Desk |
| Category | child of | Category | many to 1 | `parentId` |
| Category | managed by | Role | many to 1 | `managedByRoleId`, drives IT versus non-IT access |
| CustomFieldDefinition | defined for | Category | many to 1 | `categoryId` |
| ItemModel | classified in | Category | many to 1 | |
| ItemModel | preferred vendor | Vendor | many to 1 | `preferredVendorId`, optional |
| Kit | extends | Kit | many to 1 | `baseKitId`, product kit extends the standard kit |
| Kit | linked to | Department | many to 1 | `departmentId`, optional |
| Kit | linked to | Role | many to 1 | `roleId`, optional |
| KitItem | belongs to | Kit | many to 1 | |
| KitItem | includes | ItemModel | many to 1 | `itemModelId`, exactly one of model or license |
| KitItem | includes | SoftwareLicense | many to 1 | `softwareLicenseId` |
| Asset | is a | ItemModel | many to 1 | |
| Asset | located in | Location | many to 1 | `locationId` |
| Asset | held by | User | many to 1 | `currentHolderId`, denormalised |
| Asset | bought from | Vendor | many to 1 | `vendorId` |
| Asset | created by | GoodsReceiptLine | many to 1 | `goodsReceiptLineId`, null for imported or seeded assets and after a reversal |
| Asset | ordered through | PurchaseOrderLine | many to 1 | `purchaseOrderLineId`, set for assets created or pre-created from a PO line |
| Assignment | of | Asset | many to 1 | an asset has many assignments over time, at most one open |
| Assignment | to | User | many to 1 | `userId`, null when assigned to a location |
| Assignment | to | Location | many to 1 | `locationId`, null when assigned to a user |
| Assignment | assigned by | User | many to 1 | `assignedById` |
| Assignment | received by | User | many to 1 | `receivedById`, at return |
| Assignment | from | Request | many to 1 | `requestId`, optional |
| Assignment | loaner for | MaintenanceTicket | many to 1 | `loanerForTicketId`, optional |
| Loan | of | Asset | many to 1 | at most one live loan per asset |
| Loan | borrowed by | User | many to 1 | `borrowerId` |
| Loan | issued by | User | many to 1 | `issuedById` |
| Loan | received by | User | many to 1 | `receivedById` |
| Loan | from | LoanReservation | 1 to 1 | `reservationId`, optional |
| Loan | from | Request | many to 1 | `requestId`, optional |
| LoanReservation | wanted by | User | many to 1 | `userId` |
| LoanReservation | for | ItemModel | many to 1 | `itemModelId`, the kind of pool item queued for |
| LoanReservation | from | Request | many to 1 | `requestId` |
| StockLocation | at | Location | many to 1 | `locationId`, a floor or room |
| StockLocation | responsible person | User | many to 1 | `responsiblePersonId`, optional |
| StockLevel | of | ItemModel | many to 1 | unique with stockLocationId |
| StockLevel | held at | StockLocation | many to 1 | |
| StockMovement | of | ItemModel | many to 1 | |
| StockMovement | at | StockLocation | many to 1 | |
| StockMovement | performed by | User | many to 1 | `performedById` |
| StockMovement | received by | User | many to 1 | `recipientUserId`, optional |
| StockMovement | pairs with | StockMovement | 1 to 1 | `counterpartId`, TRANSFER_OUT and TRANSFER_IN pair |
| StockMovement | from | GoodsReceiptLine | many to 1 | `goodsReceiptLineId`, RECEIVE only |
| StockMovement | from | StockCountLine | 1 to 1 | `stockCountLineId`, count corrections |
| StockMovement | from | Request | many to 1 | `requestId`, optional |
| StockMovement | approved by | Approval | many to 1 | `approvalId`, adjustments over threshold |
| StockCount | at | StockLocation | many to 1 | |
| StockCount | counted by | User | many to 1 | `countedById` |
| StockCountLine | belongs to | StockCount | many to 1 | |
| StockCountLine | counts | ItemModel | many to 1 | unique with stockCountId |
| SoftwareLicense | supplied by | Vendor | many to 1 | |
| SoftwareLicense | classified in | Category | many to 1 | kind LICENSE |
| SoftwareLicense | owned by | User | many to 1 | `ownerId` |
| SoftwareLicense | cost centre | Department | many to 1 | `costDepartmentId`, optional |
| LicenseSeat | of | SoftwareLicense | many to 1 | |
| LicenseSeat | held by | User | many to 1 | `userId`, null for a department-owned seat |
| LicenseSeat | held by | Department | many to 1 | `departmentId`, null for a user seat |
| LicenseSeat | assigned by | User | many to 1 | `assignedById` |
| LicenseSeat | revoked by | User | many to 1 | `revokedById` |
| LicenseSeat | from | Request | many to 1 | `requestId` |
| RequestType | has default rule | ApprovalRule | many to 1 | `approvalRuleId`, optional pin |
| Request | of type | RequestType | many to 1 | |
| Request | raised by | User | many to 1 | `requesterId` |
| Request | logged by | User | many to 1 | `createdById`, walk-up requests |
| Request | for | User | many to 1 | `beneficiaryId`, who receives the item |
| Request | about | Asset | many to 1 | `assetId`, for RETURN and FAULT |
| Request | part of | EmployeeEvent | many to 1 | `employeeEventId`, joiner, leaver or mover |
| RequestLine | belongs to | Request | many to 1 | |
| RequestLine | asks for | ItemModel | many to 1 | `itemModelId`, optional |
| RequestLine | asks for | SoftwareLicense | many to 1 | `softwareLicenseId`, optional |
| RequestLine | about | Asset | many to 1 | `assetId`, requested or returned asset |
| ApprovalRule | applies to | RequestType | many to 1 | `requestTypeId`, optional condition |
| ApprovalRule | applies to | Category | many to 1 | `categoryId`, optional condition, includes descendants |
| ApprovalRule | applies to | Department | many to 1 | `departmentId`, optional condition |
| ApprovalRuleStep | belongs to | ApprovalRule | many to 1 | |
| ApprovalRuleStep | names | Role | many to 1 | `roleId`, when approverType is ROLE |
| ApprovalRuleStep | names | User | many to 1 | `userId`, when approverType is USER |
| Approval | resolved to | User | many to 1 | `approverId` |
| Approval | decided by | User | many to 1 | `decidedById`, differs from approver when delegated |
| Approval | via | Delegation | many to 1 | `delegationId`, optional |
| Approval | came from | ApprovalRule | many to 1 | `ruleId`, audit of which rule built the step |
| Approval | escalated from | Approval | 1 to 1 | `escalatedFromId` |
| Delegation | given by | User | many to 1 | `delegatorId` |
| Delegation | given to | User | many to 1 | `delegateId` |
| MaintenanceTicket | about | Asset | many to 1 | |
| MaintenanceTicket | reported by | User | many to 1 | `reportedById` |
| MaintenanceTicket | assigned to | User | many to 1 | `assigneeId` |
| MaintenanceTicket | repaired by | Vendor | many to 1 | `vendorId`, optional |
| MaintenanceTicket | loaner | Asset | many to 1 | `loanerAssetId`, optional |
| MaintenanceTicket | raised by | MaintenanceSchedule | many to 1 | `scheduleId`, preventive tickets |
| MaintenanceTicket | from | Request | many to 1 | `requestId`, fault request |
| MaintenanceSchedule | for | Asset | many to 1 | `assetId`, or categoryId, exactly one |
| MaintenanceSchedule | for | Category | many to 1 | `categoryId` |
| MaintenanceSchedule | assigned to | User | many to 1 | `assigneeId` |
| MaintenanceSchedule | serviced by | Vendor | many to 1 | `vendorId` |
| PurchaseRequest | raised by | User | many to 1 | `requesterId` |
| PurchaseRequest | for | Department | many to 1 | `departmentId`, drives dept head step |
| PurchaseRequest | proposed vendor | Vendor | many to 1 | `vendorId` |
| PurchaseRequest | triggered by | StockLevel | many to 1 | `sourceStockLevelId`, one-click reorder |
| PurchaseRequest | from | Request | many to 1 | `requestId`, optional |
| PurchaseRequestLine | belongs to | PurchaseRequest | many to 1 | |
| PurchaseRequestLine | buys | ItemModel | many to 1 | `itemModelId`, optional |
| PurchaseRequestLine | buys | SoftwareLicense | many to 1 | `softwareLicenseId`, extra seats |
| PurchaseOrder | fulfils | PurchaseRequest | many to 1 | a request can be split into several orders |
| PurchaseOrder | placed with | Vendor | many to 1 | |
| PurchaseOrder | issued by | User | many to 1 | `issuedById` |
| PurchaseOrderLine | belongs to | PurchaseOrder | many to 1 | |
| PurchaseOrderLine | from | PurchaseRequestLine | many to 1 | `purchaseRequestLineId` |
| PurchaseOrderLine | buys | ItemModel | many to 1 | `itemModelId`, optional |
| PurchaseOrderLine | buys | SoftwareLicense | many to 1 | `softwareLicenseId`, optional |
| GoodsReceipt | against | PurchaseOrder | many to 1 | partial deliveries give several receipts |
| GoodsReceipt | received by | User | many to 1 | `receivedById` |
| GoodsReceipt | stocked into | StockLocation | many to 1 | `stockLocationId`, for consumable lines |
| GoodsReceiptLine | belongs to | GoodsReceipt | many to 1 | |
| GoodsReceiptLine | against | PurchaseOrderLine | many to 1 | |
| Disposal | of | Asset | many to 1 | at most one non-rejected disposal per asset |
| Asset | pending disposal | Disposal | many to 1 | `pendingDisposalId`, set while `disposalPending` is true |
| Disposal | proposed by | User | many to 1 | `proposedById` |
| Disposal | approved by | User | many to 1 | `approvedById` |
| Disposal | wiped by | User | many to 1 | `wipeDoneById` |
| Disposal | certificate | Attachment | many to 1 | `certificateAttachmentId` |
| EmployeeEvent | concerns | User | many to 1 | `userId` |
| EmployeeEvent | created by | User | many to 1 | `createdById`, an HR user |
| EmployeeEvent | from department | Department | many to 1 | `fromDepartmentId` |
| EmployeeEvent | to department | Department | many to 1 | `toDepartmentId` |
| EmployeeEvent | from manager | User | many to 1 | `fromManagerId` |
| EmployeeEvent | to manager | User | many to 1 | `toManagerId` |
| EmployeeEvent | to location | Location | many to 1 | `toDeskLocationId` |
| EmployeeEvent | uses | Kit | many to 1 | `kitId` |
| EmployeeEvent | IT sign-off | User | many to 1 | `itSignedById` |
| EmployeeEvent | Admin sign-off | User | many to 1 | `adminSignedById` |
| ClearanceLine | belongs to | EmployeeEvent | many to 1 | |
| ClearanceLine | covers | Asset | many to 1 | `assetId`, optional |
| ClearanceLine | covers | LicenseSeat | many to 1 | `licenseSeatId`, optional |
| ClearanceLine | covers | Loan | many to 1 | `loanId`, optional |
| ClearanceLine | closed by | User | many to 1 | `closedById` |
| Attachment | uploaded by | User | many to 1 | `uploadedById` |
| Notification | for | User | many to 1 | `userId` |
| AuditLog | done by | User | many to 1 | `actorId`, nullable for system jobs |
| AuditLog | on behalf of | User | many to 1 | `onBehalfOfId`, delegate case or walk-up request |
| PendingAdminChange | target and deciders | User | many to 1 | `targetUserId`, `requestedById`, `decidedById` |
| Approval | overridden by | User | many to 1 | `overriddenById`, set on an override row and on its SKIPPED_BY_OVERRIDE rows |
| Approval | skipped by | Approval | many to 1 | `overrideApprovalId`, the override row |
| Request | overridden by | User | many to 1 | `overriddenById` |
| Setting | override for | Category | many to 1 | `categoryId`, optional per-category override |
| Setting | updated by | User | many to 1 | `updatedById` |
| StockMovement | from | StockAdjustment | many to 1 | `stockAdjustmentId`, ADJUST movements only |
| StockAdjustment | of | ItemModel | many to 1 | |
| StockAdjustment | at | StockLocation | many to 1 | |
| StockAdjustment | requested by | User | many to 1 | `requestedById` |
| StockAdjustment | decided by | User | many to 1 | `decidedById`, optional |
| StockAdjustment | from | StockCountLine | 1 to 1 | `stockCountLineId`, count corrections |
| StockAdjustment | approved through | Approval | 1 to many | by polymorphic link: `Approval.subjectType` STOCK_ADJUSTMENT and `subjectId` |
| Comment | on | Request | many to 1 | `requestId`, optional |
| Comment | on | MaintenanceTicket | many to 1 | `ticketId`, optional; exactly one of requestId and ticketId |
| Comment | written by | User | many to 1 | `authorId` |
| AssetHistory | of | Asset | many to 1 | |
| AssetHistory | done by | User | many to 1 | `actorId`, nullable for system jobs |
| AssetHistory | moved from and to | Location | many to 1 | `fromLocationId`, `toLocationId` |
| AssetHistory | held by | User | many to 1 | `fromHolderId`, `toHolderId` |
| AssetAudit | covers | Location | many to 1 | `locationId`, a floor or room |
| AssetAudit | run by | User | many to 1 | `startedById`, `closedById` |
| AssetAuditScan | belongs to | AssetAudit | many to 1 | |
| AssetAuditScan | finds | Asset | many to 1 | `assetId`, null when the tag is unregistered |
| AssetAuditScan | found at | Location | many to 1 | `scannedLocationId` |
| AssetAuditScan | scanned by | User | many to 1 | `scannedById` |
| JobRun | triggered by | User | many to 1 | `triggeredById`, null for scheduled runs |
| User | unlocked by | User | many to 1 | `unlockedById`, set by `POST /users/{id}/unlock` |
| User | temporary password issued by | User | many to 1 | `tempPasswordIssuedById` |
| RefreshToken | revoked by | User | many to 1 | `revokedById`, admin or self sign-out |
| PasswordResetToken | issued by | User | many to 1 | `issuedById`, null for a self-service request |
| Assignment | voided by | User | many to 1 | `voidedById` |
| Assignment | closed by | AssetTransfer | many to 1 | `closedByTransferId`, set when `closeReason` is TRANSFERRED |
| Assignment | opened by | AssetTransfer | many to 1 | `openedByTransferId`, the transfer that created this row |
| AssetTransfer | of | Asset | many to 1 | `assetId` |
| AssetTransfer | from and to | User | many to 1 | `fromUserId`, `toUserId`, nullable for location moves |
| AssetTransfer | from and to | Location | many to 1 | `fromLocationId`, `toLocationId` |
| AssetTransfer | done by | User | many to 1 | `performedById` |
| AssetTransfer | from | Request | many to 1 | `requestId`, TRANSFER requests |
| StockMovement | reverses | StockMovement | 1 to 1 | `reversesMovementId`, at most one reversal per movement |
| StockAdjustment | reverses | StockMovement | many to 1 | `reversesMovementId`, set on RECEIPT_ERROR and ISSUE_ERROR corrections |
| GoodsReceipt | reversed by | User | many to 1 | `reversedById` |
| GoodsReceiptLine | returned through | VendorReturn | 1 to many | `VendorReturn.goodsReceiptLineId` |
| VendorReturn | of | GoodsReceiptLine | many to 1 | `goodsReceiptLineId` |
| VendorReturn | to | Vendor | many to 1 | `vendorId` |
| VendorReturn | created by | User | many to 1 | `createdById` |
| VendorReturn | debit note file | Attachment | many to 1 | `debitNoteAttachmentId`, optional |
| PurchaseOrder | closed short by | User | many to 1 | `closedShortById` |
| PurchaseOrder | short close approved through | Approval | 1 to many | by polymorphic link: `Approval.subjectType` PO_SHORT_CLOSE and `subjectId` |
| PurchaseQuote | for | PurchaseRequest | many to 1 | `purchaseRequestId`, at most 3 per request |
| PurchaseQuote | from | Vendor | many to 1 | `vendorId` |
| PurchaseQuote | document | Attachment | many to 1 | `attachmentId` |
| PurchaseRequest | selected | PurchaseQuote | many to 1 | `selectedQuoteId` |
| LicenseRenewal | renews | SoftwareLicense | many to 1 | `licenseId` |
| LicenseRenewal | requested by | User | many to 1 | `requestedById` |
| LicenseRenewal | approved through | Approval | 1 to many | by polymorphic link: `Approval.subjectType` LICENSE_RENEWAL and `subjectId` |
| LeaverReassignment | belongs to | EmployeeEvent | many to 1 | `employeeEventId` |
| LeaverReassignment | from and to | User | many to 1 | `fromUserId` (the leaver), `toUserId` (the new owner) |
| LeaverReassignment | done by | User | many to 1 | `doneById` |
| ImportBatch | uploaded by | User | many to 1 | `uploadedById`, `appliedById` |
| ImportBatch | source file | Attachment | many to 1 | `attachmentId` |
| ImportRowError | belongs to | ImportBatch | many to 1 | `importBatchId` |
| ImportBatch | follows | ImportBatch | many to 1 | `sourceBatchId`, the dry run an apply was made from |
| YearEndSnapshot | generated by | User | many to 1 | `generatedById` |

```mermaid
erDiagram
    USER ||--o{ USER_ROLE : has
    ROLE ||--o{ USER_ROLE : grants
    ROLE ||--o{ ROLE_PERMISSION : holds
    PERMISSION ||--o{ ROLE_PERMISSION : in
    USER ||--o{ REFRESH_TOKEN : owns
    USER ||--o{ PASSWORD_RESET_TOKEN : owns
    DEPARTMENT ||--o{ USER : employs
    USER ||--o{ USER : manages
    USER ||--o| DEPARTMENT : heads
    LOCATION ||--o{ LOCATION : contains
    LOCATION ||--o{ USER : desk
    CATEGORY ||--o{ CATEGORY : parent
    CATEGORY ||--o{ CUSTOM_FIELD_DEFINITION : defines
    CATEGORY ||--o{ ITEM_MODEL : classifies
    ROLE ||--o{ CATEGORY : manages
    VENDOR ||--o{ ITEM_MODEL : preferred
    ITEM_MODEL ||--o{ ASSET : instances
    LOCATION ||--o{ ASSET : holds
    USER ||--o{ ASSET : holds
    VENDOR ||--o{ ASSET : supplied
    ASSET ||--o{ ASSIGNMENT : history
    USER ||--o{ ASSIGNMENT : receives
    LOCATION ||--o{ ASSIGNMENT : receives
    ASSET ||--o{ LOAN : history
    USER ||--o{ LOAN : borrows
    LOAN_RESERVATION ||--o| LOAN : becomes
    USER ||--o{ LOAN_RESERVATION : queues
    ITEM_MODEL ||--o{ LOAN_RESERVATION : wanted
    LOCATION ||--o{ STOCK_LOCATION : backs
    STOCK_LOCATION ||--o{ STOCK_LEVEL : holds
    ITEM_MODEL ||--o{ STOCK_LEVEL : tracked
    STOCK_LOCATION ||--o{ STOCK_MOVEMENT : ledger
    ITEM_MODEL ||--o{ STOCK_MOVEMENT : ledger
    STOCK_LOCATION ||--o{ STOCK_COUNT : counted
    STOCK_COUNT ||--o{ STOCK_COUNT_LINE : lines
    ITEM_MODEL ||--o{ STOCK_COUNT_LINE : counted
    STOCK_COUNT_LINE ||--o| STOCK_MOVEMENT : corrects
    VENDOR ||--o{ SOFTWARE_LICENSE : sells
    USER ||--o{ SOFTWARE_LICENSE : owns
    SOFTWARE_LICENSE ||--o{ LICENSE_SEAT : seats
    USER ||--o{ LICENSE_SEAT : holds
    DEPARTMENT ||--o{ LICENSE_SEAT : holds
    KIT ||--o{ KIT_ITEM : contains
    KIT ||--o{ KIT : extends
    ITEM_MODEL ||--o{ KIT_ITEM : in
    SOFTWARE_LICENSE ||--o{ KIT_ITEM : in
    DEPARTMENT ||--o{ KIT : default
    REQUEST_TYPE ||--o{ REQUEST : typed
    USER ||--o{ REQUEST : raises
    REQUEST ||--o{ REQUEST_LINE : lines
    ITEM_MODEL ||--o{ REQUEST_LINE : asked
    SOFTWARE_LICENSE ||--o{ REQUEST_LINE : asked
    ASSET ||--o{ REQUEST_LINE : about
    ASSET ||--o{ REQUEST : about
    APPROVAL_RULE ||--o{ APPROVAL_RULE_STEP : steps
    REQUEST_TYPE ||--o{ APPROVAL_RULE : matches
    CATEGORY ||--o{ APPROVAL_RULE : matches
    DEPARTMENT ||--o{ APPROVAL_RULE : matches
    APPROVAL_RULE ||--o{ APPROVAL : built
    USER ||--o{ APPROVAL : approves
    USER ||--o{ DELEGATION : delegates
    DELEGATION ||--o{ APPROVAL : used
    ASSET ||--o{ MAINTENANCE_TICKET : faults
    USER ||--o{ MAINTENANCE_TICKET : reports
    VENDOR ||--o{ MAINTENANCE_TICKET : repairs
    MAINTENANCE_SCHEDULE ||--o{ MAINTENANCE_TICKET : raises
    ASSET ||--o{ MAINTENANCE_SCHEDULE : planned
    CATEGORY ||--o{ MAINTENANCE_SCHEDULE : planned
    USER ||--o{ PURCHASE_REQUEST : raises
    DEPARTMENT ||--o{ PURCHASE_REQUEST : for
    STOCK_LEVEL ||--o{ PURCHASE_REQUEST : triggers
    PURCHASE_REQUEST ||--o{ PURCHASE_REQUEST_LINE : lines
    PURCHASE_REQUEST ||--o{ PURCHASE_ORDER : ordered
    VENDOR ||--o{ PURCHASE_ORDER : receives
    PURCHASE_ORDER ||--o{ PURCHASE_ORDER_LINE : lines
    PURCHASE_REQUEST_LINE ||--o{ PURCHASE_ORDER_LINE : becomes
    PURCHASE_ORDER ||--o{ GOODS_RECEIPT : delivered
    GOODS_RECEIPT ||--o{ GOODS_RECEIPT_LINE : lines
    PURCHASE_ORDER_LINE ||--o{ GOODS_RECEIPT_LINE : received
    GOODS_RECEIPT_LINE ||--o{ ASSET : creates
    GOODS_RECEIPT_LINE ||--o{ STOCK_MOVEMENT : adds
    ASSET ||--o{ DISPOSAL : ends
    ATTACHMENT ||--o{ DISPOSAL : certificate
    USER ||--o{ EMPLOYEE_EVENT : subject
    EMPLOYEE_EVENT ||--o{ CLEARANCE_LINE : checklist
    EMPLOYEE_EVENT ||--o{ REQUEST : spawns
    ASSET ||--o{ CLEARANCE_LINE : covers
    LICENSE_SEAT ||--o{ CLEARANCE_LINE : covers
    LOAN ||--o{ CLEARANCE_LINE : covers
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ ATTACHMENT : uploads
    USER ||--o{ AUDIT_LOG : acts
    CATEGORY ||--o{ SETTING : overrides
    STOCK_LOCATION ||--o{ STOCK_ADJUSTMENT : adjusted
    ITEM_MODEL ||--o{ STOCK_ADJUSTMENT : adjusted
    STOCK_ADJUSTMENT ||--o| STOCK_MOVEMENT : applies
    STOCK_COUNT_LINE ||--o| STOCK_ADJUSTMENT : corrects
    REQUEST ||--o{ COMMENT : thread
    MAINTENANCE_TICKET ||--o{ COMMENT : thread
    USER ||--o{ COMMENT : writes
    ASSET ||--o{ ASSET_HISTORY : history
    LOCATION ||--o{ ASSET_AUDIT : audited
    ASSET_AUDIT ||--o{ ASSET_AUDIT_SCAN : scans
    ASSET ||--o{ ASSET_AUDIT_SCAN : found
    USER ||--o{ JOB_RUN : triggers
    USER ||--o{ LEAVER_REASSIGNMENT : leaves
    EMPLOYEE_EVENT ||--o{ LEAVER_REASSIGNMENT : checklist
    ASSET ||--o{ ASSET_TRANSFER : moves
    ASSET_TRANSFER ||--o{ ASSIGNMENT : closes_or_opens
    STOCK_MOVEMENT ||--o| STOCK_MOVEMENT : reversed_by
    STOCK_MOVEMENT ||--o{ STOCK_ADJUSTMENT : corrected_by
    GOODS_RECEIPT_LINE ||--o{ VENDOR_RETURN : rejected
    VENDOR ||--o{ VENDOR_RETURN : receives
    PURCHASE_REQUEST ||--o{ PURCHASE_QUOTE : compared
    VENDOR ||--o{ PURCHASE_QUOTE : quotes
    SOFTWARE_LICENSE ||--o{ LICENSE_RENEWAL : renewed
    USER ||--o{ IMPORT_BATCH : uploads
    IMPORT_BATCH ||--o{ IMPORT_ROW_ERROR : rejects
    USER ||--o{ YEAR_END_SNAPSHOT : generates
```

`TagSequence` has no relationships. It is keyed by tag prefix, which is copied as text from `Category.tagPrefix`.

### 4.3 Data dictionary

Type notation: `String @db.Uuid` is a UUID column. `Decimal(14,2)` is `Decimal @db.Decimal(14,2)`. `Date` is `DateTime @db.Date`. `DateTime` is `timestamptz`. "FK" means a foreign key to the named entity, `onDelete: Restrict`. "Idx" lists a non-unique index defined in 4.7. Every entity also has `id`, `createdAt` and `updatedAt` as described in 4.1, so they are not repeated.

#### User

One row per person who can appear in the system, whether or not they can log in. Leavers stay as rows with status INACTIVE. Master data: no, because users are deactivated and anonymised rather than archived.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| employeeCode | String @db.VarChar(20) | Yes | none | Unique. Assigned by HR, for example E0042. |
| name | String @db.VarChar(120) | Yes | none | Anonymised to "Former employee <code>" after 3 years. |
| email | String @db.Citext | Yes | none | Unique, case-insensitive. Login identifier. Anonymised for leavers. |
| passwordHash | String? @db.VarChar(255) | No | null | argon2id. Null if the account cannot log in. Never returned by the API. |
| status | EmployeeStatus | Yes | ACTIVE | ACTIVE, NOTICE (leaver flow started), INACTIVE (cannot log in). |
| departmentId | String? @db.Uuid | No | null | FK Department. |
| managerId | String? @db.Uuid | No | null | FK User (self). Must not equal id. A cycle is rejected by the service. |
| floorLocationId | String @db.Uuid | Yes | none | FK Location of type FLOOR. The floor the employee works on, set by HR. It is its own field and is never derived from the desk, because desks can move between floors and an employee can work on a different floor from their desk. Drives floor pantry reports and floor-level filters. Changed by a MOVER event or a direct HR edit, both audited. |
| deskLocationId | String? @db.Uuid | No | null | FK Location, a DESK. Optional. If the desk sits on a different floor from `floorLocationId`, the employee screen shows a notice but saves (hot-desking and cross-floor seating are allowed). |
| jobTitle | String? @db.VarChar(120) | No | null | |
| phone | String? @db.VarChar(30) | No | null | Anonymised for leavers. |
| joinedAt | Date | Yes | none | Start date. |
| leftAt | Date? | No | null | Last working day. Set when the LEAVER event is created (the planned date) and confirmed when it is completed. Login is refused from 00:00 Asia/Karachi on the day after `leftAt` by a check at login time; the `employee-events` job at 00:30 then sets status INACTIVE and revokes sessions. |
| employmentType | EmploymentType | Yes | EMPLOYEE | EMPLOYEE, INTERN, CONTRACTOR or CONSULTANT. New enum. Non-employees get no permanent kit by default and are flagged on every list. Changing it is audited. |
| contractEndsAt | Date? | No | null | Required when `employmentType` is not EMPLOYEE, null otherwise (CHECK `ck_users_contract`). HR is alerted `contract.alertDays` (14) before. On this date the `contract-expiry` job opens a LEAVER event if none exists. |
| contractAlertSentAt | DateTime? | No | null | Set when the CONTRACT_ENDING alert is sent. Makes the job idempotent. Cleared when `contractEndsAt` changes. |
| lastLoginAt | DateTime? | No | null | |
| failedLoginCount | Int | Yes | 0 | Reset on success. Supports lockout (NFR-SEC). |
| lockedUntil | DateTime? | No | null | Set after 10 failed logins in 30 minutes (NFR-SEC-07). Cleared by the expiry of the lock or by `POST /users/{id}/unlock`. |
| lockedAt | DateTime? | No | null | When the current lock started. Cleared on unlock. |
| unlockedAt | DateTime? | No | null | When an admin last unlocked the account. |
| unlockedById | String? @db.Uuid | No | null | FK User. The admin who unlocked it (`users.manage`). The audit row `auth.account.unlock` holds the reason. |
| mustChangePassword | Boolean | Yes | false | True for every new account (generated temporary password) and every admin reset. While true the API allows only change-password, logout and `GET /auth/me` (decision 13). Set to false by a successful change. |
| passwordChangedAt | DateTime? | No | null | Last time the user chose a password. Null until the first change. |
| tempPasswordIssuedAt | DateTime? | No | null | When a one-time temporary password was generated. The password itself is never stored in clear: only the argon2id hash is in `passwordHash`. It is shown once on screen to the authorised HR or admin user, or emailed when mail is configured. |
| tempPasswordIssuedById | String? @db.Uuid | No | null | FK User. Who generated it. |
| tempPasswordExpiresAt | DateTime? | No | null | Issue time plus Setting `security.tempPasswordHours` (72). After this the temporary password is refused and the account needs a new reset. |
| tokenVersion | Int | Yes | 0 | Incremented on deactivation, password change, role change and "sign out everywhere". The access guard compares it with the token and rejects older tokens within 60 seconds (R-14). |
| anonymisedAt | DateTime? | No | null | Set by the anonymisation job (4.8). |
| notificationPrefs | Json | Yes | `{}` | Per-type opt-out of non-critical notifications, for example `{"LICENSE_UNUSED": false}` (FR-NTF-017). Critical types ignore it. |

Unique keys: `employeeCode`, `email`. Idx: `departmentId`, `managerId`, `status`, `(employmentType, contractEndsAt)`.

A user created by `POST /users` or by a JOINER event gets a generated temporary password and `mustChangePassword` true, unless the account cannot log in. `roleIds` on `POST /users` may contain only roles the caller may grant; SYSTEM_ADMIN and SUPER_ADMIN are never set this way, they go through `PendingAdminChange` (decision 12). HR-created users get EMPLOYEE only. A user whose manager or department head is INACTIVE is a data error: the leaver flow (LeaverReassignment, below) moves the reports first.

#### Role

A named set of permissions. The eight default roles (including SUPER_ADMIN, version 1.2) are seeded and editable. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| code | String @db.VarChar(40) | Yes | none | Unique among active rows. Upper snake case, for example IT_ASSET_MANAGER. |
| name | String @db.VarChar(80) | Yes | none | Display name. |
| description | String? @db.Text | No | null | |
| isSystem | Boolean | Yes | false | True for the eight seeded roles. They can be edited but not deleted. The protected permissions of BR-176 stay locked to SUPER_ADMIN. |
| archivedAt | DateTime? | No | null | A role with holders can be archived but then stops granting permissions. |

#### Permission

A fixed permission code that guards one API action. Rows are created by the seed and by migrations. Management cannot add or remove them. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| code | String @db.VarChar(60) | Yes | none | Unique. Format `<resource>.<action>`, for example assets.update. |
| resource | String @db.VarChar(40) | Yes | none | First part of the code. |
| action | String @db.VarChar(40) | Yes | none | Second part of the code. |
| description | String @db.VarChar(200) | Yes | none | Shown in the role editor. |
| supportsScope | Boolean | Yes | false | True where OWN, TEAM and ALL scopes make sense. |

#### RolePermission

Join entity between Role and Permission. Composite primary key (roleId, permissionId); there is no separate `id`.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| roleId | String @db.Uuid | Yes | none | FK Role. Part of primary key. |
| permissionId | String @db.Uuid | Yes | none | FK Permission. Part of primary key. |
| scope | PermissionScope | Yes | ALL | OWN, TEAM or ALL. Ignored when `supportsScope` is false. New enum. |

Guard: the service refuses to remove `settings.manage` or `users.manage` from the last role that grants them to an active user. The service also refuses to add `approvals.override`, `approvals.decide.any` or `superadmin.manage` to any role other than SUPER_ADMIN, and to remove them from the last role that grants them to an active user (BR-176).

#### UserRole

Join entity between User and Role. Composite primary key (userId, roleId).

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| userId | String @db.Uuid | Yes | none | FK User. Part of primary key. |
| roleId | String @db.Uuid | Yes | none | FK Role. Part of primary key. |
| assignedById | String? @db.Uuid | No | null | FK User. Null for seeded rows. |
| assignedAt | DateTime | Yes | now() | |

Guard: the last active holder of SYSTEM_ADMIN, and the last active holder of SUPER_ADMIN, cannot be removed (checked in the service inside the transaction). A grant or removal of either role is applied only through a confirmed `PendingAdminChange` (BR-186). A user cannot be given SUPER_ADMIN or SYSTEM_ADMIN by themselves (BR-188).

#### RefreshToken

One row per issued refresh token. Supports rotation and reuse detection. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| userId | String @db.Uuid | Yes | none | FK User. |
| tokenHash | String @db.Char(64) | Yes | none | Unique. SHA-256 of the opaque token. The raw token is never stored. |
| familyId | String @db.Uuid | Yes | none | Shared by all tokens from one login. Reuse of a revoked token revokes the family. |
| expiresAt | DateTime | Yes | none | Issue time plus 7 days. |
| revokedAt | DateTime? | No | null | |
| revokedReason | RevokeReason? | No | null | LOGOUT, ROTATED, REUSE_DETECTED, PASSWORD_CHANGE, ADMIN_SIGNOUT, USER_SIGNOUT, DEACTIVATED. New enum. Required when `revokedAt` is set. |
| revokedById | String? @db.Uuid | No | null | FK User. Set for ADMIN_SIGNOUT and USER_SIGNOUT of another session. |
| replacedById | String? @db.Uuid | No | null | FK RefreshToken (self). The next token in the chain. |
| replacedAt | DateTime? | No | null | When rotation happened. A second use of the predecessor within `auth.refreshGraceSeconds` (10) returns the same new pair instead of revoking the family (R-12). |
| lastActivityAt | DateTime | Yes | now() | Updated on each refresh. Refresh is refused when idle longer than `session.idleMinutes` (R-14). |
| userAgent | String? @db.VarChar(255) | No | null | Shown in "my sessions". |
| ip | String? @db.Inet | No | null | Shown in "my sessions". |

Idx: `userId`, `familyId`. The family id is the session id of "my sessions" (`GET /auth/sessions`); a user can revoke another family, and `users.manage` can revoke all families of a user. Expired rows are deleted by a daily job after 30 days (the only hard delete besides tokens below).

#### PasswordResetToken

Single-use password reset link. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| userId | String @db.Uuid | Yes | none | FK User. |
| tokenHash | String @db.Char(64) | Yes | none | Unique. SHA-256 of the emailed token. |
| expiresAt | DateTime | Yes | none | 30 minutes after creation (default, configurable). |
| usedAt | DateTime? | No | null | Set when consumed. A used token is invalid. |
| requestedIp | String? @db.Inet | No | null | |
| purpose | ResetPurpose | Yes | SELF_SERVICE | SELF_SERVICE (forgot password), ADMIN_RESET, NEW_USER. New enum. |
| issuedById | String? @db.Uuid | No | null | FK User. The admin who issued an ADMIN_RESET or NEW_USER link. Null for SELF_SERVICE. |
| deliveredVia | DeliveryChannel | Yes | EMAIL | EMAIL or ON_SCREEN. New enum. ON_SCREEN means the link or temporary password was shown once to the authorised admin because `MAIL_DRIVER=log`. |
| revealedAt | DateTime? | No | null | When it was shown on screen. It can be shown once. |

No token is ever issued for an account that holds SYSTEM_ADMIN or SUPER_ADMIN through the admin reset path; those use the two-person flow (decision 12). The link is never written to a log in production.

#### Department

An organisational unit. Product teams are flagged because they receive the product kit. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| code | String @db.VarChar(20) | Yes | none | Unique among active rows. |
| name | String @db.VarChar(100) | Yes | none | Unique among active rows (case-insensitive). |
| headId | String? @db.Uuid | No | null | FK User. The department head, resolved by approver type DEPT_HEAD. Must be an ACTIVE or NOTICE user. When the head has a LEAVER event, a LeaverReassignment of kind DEPARTMENT_HEAD must name the successor before the user can become INACTIVE. |
| parentId | String? @db.Uuid | No | null | FK Department (self). |
| isProductTeam | Boolean | Yes | false | True for Engineering, Product, Design and QA in the seed. |
| defaultKitId | String? @db.Uuid | No | null | FK Kit. Used to build the joiner request. |
| archivedAt | DateTime? | No | null | Cannot archive while active users belong to it. |

#### Location

One node of the location tree: Site, Building, Floor, Room, Desk or Area. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| parentId | String? @db.Uuid | No | null | FK Location (self). Null only for the root SITE. |
| type | LocationType | Yes | none | SITE, BUILDING, FLOOR, ROOM, DESK, AREA. New enum. |
| name | String @db.VarChar(100) | Yes | none | Unique among active siblings (case-insensitive). |
| code | String? @db.VarChar(30) | No | null | Short code used on labels, for example F2-R3-D14. |
| site | String @db.VarChar(60) | Yes | "HQ" | Supports a second office later. Copied from the parent. |
| floorNumber | Int? | No | null | Set on FLOOR and inherited by descendants for filtering. |
| path | String @db.Text | Yes | none | Materialised path of ids, for example `/siteId/buildingId/floorId`. Maintained by the service. Used for subtree queries. |
| archivedAt | DateTime? | No | null | Cannot archive while assets, users or stock locations still reference it. |

#### Category

A node of the category tree. It says whether its items are assets, consumables or licenses and carries depreciation and tag settings. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| parentId | String? @db.Uuid | No | null | FK Category (self). Children inherit `kind`. |
| name | String @db.VarChar(100) | Yes | none | Unique among active siblings (case-insensitive). |
| kind | CategoryKind | Yes | none | ASSET, CONSUMABLE or LICENSE. Immutable once items exist. |
| tagPrefix | String? @db.VarChar(6) | No | null | Required for ASSET kind. Uppercase letters and digits, 2 to 6 characters. Unique among active rows. Immutable once an asset has a tag. |
| usefulLifeMonths | Int? | No | null | Required for ASSET kind. Must be > 0. |
| depreciationMethod | DepreciationMethod | Yes | STRAIGHT_LINE | New enum with one value in v1. |
| salvagePercent | Decimal(5,2) | Yes | 0 | 0 to 100. Default salvage value as a share of cost. |
| requiresDataWipe | Boolean | Yes | false | True for PCs, laptops, phones and drives. Enforced at disposal (BR-130) and as a wipe tick before reuse (BR-043, BR-051). |
| isLoanPoolEligible | Boolean | Yes | false | True for laptops and Macs in the seed, and settable on any category (for example projectors, cameras, dongles). Only assets of such categories can have `isLoanPool` true (BR-029). |
| isDeskBound | Boolean | Yes | false | True for desk, chair, monitors and tower PC. Such items stay with the desk in a mover event (BR-067). |
| managedByRoleId | String? @db.Uuid | No | null | FK Role. The role that manages assets in this category (IT_ASSET_MANAGER or ADMIN_STORE). Inherited from the parent when null. |
| sortOrder | Int | Yes | 0 | |
| archivedAt | DateTime? | No | null | Refused while active items exist (AC-30). |

#### CustomFieldDefinition

Definition of one custom field for a category. Values live in the `customFields` JSONB column of the target entity. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| categoryId | String @db.Uuid | Yes | none | FK Category. Descendant categories inherit the definition. |
| target | CustomFieldTarget | Yes | ASSET | ASSET, ITEM_MODEL or LICENSE. New enum. |
| key | String @db.VarChar(40) | Yes | none | Lower snake case, `^[a-z][a-z0-9_]*$`. Immutable. Unique per (categoryId, target) among active rows. |
| label | String @db.VarChar(80) | Yes | none | |
| type | CustomFieldType | Yes | none | TEXT, NUMBER, DATE, DROPDOWN, BOOLEAN. Immutable once any value exists (AC-29). |
| options | Json? | No | null | Array of strings. Required when type is DROPDOWN. Options in use cannot be removed, only archived. |
| required | Boolean | Yes | false | Checked on create and update of the target. |
| helpText | String? @db.VarChar(200) | No | null | |
| sortOrder | Int | Yes | 0 | |
| archivedAt | DateTime? | No | null | Archived fields keep their stored values and stay readable. |

#### ItemModel

A kind of thing, such as "Dell P2422H monitor" or "Lipton tea bags". It is what employees request and what stock is counted by. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| categoryId | String @db.Uuid | Yes | none | FK Category. |
| manufacturer | String? @db.VarChar(80) | No | null | |
| name | String @db.VarChar(150) | Yes | none | Unique per (categoryId, manufacturer) among active rows. |
| modelNumber | String? @db.VarChar(60) | No | null | |
| sku | String? @db.VarChar(60) | No | null | Unique among active rows when present. |
| unit | String @db.VarChar(20) | Yes | "pcs" | For consumables: pcs, box, kg, litre, pack. |
| isSerialised | Boolean | Yes | false | True if each unit has a serial number. With `Asset` kind this implies individual tracking. |
| specs | Json | Yes | `{}` | Free technical specification, for example `{"size": "24 inch"}`. Not validated. Validated attributes go in `customFields`. |
| isRequestable | Boolean | Yes | true | False hides the model from the employee catalogue (FR-MDS-006). |
| reorderPoint | Decimal(12,3)? | No | null | Consumables only. Default for every StockLocation. Must be >= 0. |
| reorderQuantity | Decimal(12,3)? | No | null | Suggested quantity for the one-click purchase request. |
| defaultUnitCost | Decimal(14,2)? | No | null | The server copies it into `RequestLine.estimatedUnitCost` (R-15). |
| lastUnitPrice | Decimal(14,2)? | No | null | Unit cost of the latest goods receipt line for this model. Updated at receipt. |
| lastUnitPriceAt | Date? | No | null | Date of that receipt. |
| packSize | Int | Yes | 1 | Issue units per purchase unit. CHECK > 0. A box of 12 has `packSize` 12: receive in boxes, issue in pieces. Stock is always held in issue units. |
| purchaseUnit | String? @db.VarChar(20) | No | null | Name of the purchase unit, for example box. Null when `packSize` is 1. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| preferredVendorId | String? @db.Uuid | No | null | FK Vendor. |
| isLoanPoolModel | Boolean | Yes | false | True for laptops and Macs that go to the shared pool. New assets of this model default to `isLoanPool` true. |
| customFields | Json | Yes | `{}` | JSONB object validated against CustomFieldDefinition (target ITEM_MODEL). GIN indexed. |
| archivedAt | DateTime? | No | null | |

#### Vendor

A supplier, software seller or outside repair shop. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| name | String @db.VarChar(150) | Yes | none | Unique among active rows (case-insensitive). |
| contactName | String? @db.VarChar(100) | No | null | |
| phone | String? @db.VarChar(30) | No | null | |
| email | String? @db.VarChar(150) | No | null | |
| address | String? @db.Text | No | null | |
| taxNumber | String? @db.VarChar(30) | No | null | NTN, for invoices and withholding tax. Format checked, not verified online. |
| strn | String? @db.VarChar(30) | No | null | Sales tax registration number. |
| withholdingRate | Decimal(5,2) | Yes | 0 | Default withholding tax percent deducted from payment to this vendor. 0 to 100. Copied to the PO and receipt, where it can be changed with a reason. |
| paymentTerms | String? @db.VarChar(100) | No | null | Copied to new purchase orders. |
| isRepairShop | Boolean | Yes | false | Offered in the maintenance ticket vendor picker. |
| notes | String? @db.Text | No | null | |
| archivedAt | DateTime? | No | null | |

#### Kit

A named bundle of item models and licenses used to build joiner and mover requests. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| name | String @db.VarChar(100) | Yes | none | Unique among active rows. |
| description | String? @db.Text | No | null | |
| baseKitId | String? @db.Uuid | No | null | FK Kit (self). Items of the base kit are included, so the product kit only lists the extras. Cycles are rejected. |
| departmentId | String? @db.Uuid | No | null | FK Department. Kit applies to joiners of this department. |
| roleId | String? @db.Uuid | No | null | FK Role. Optional alternative link. |
| preApproved | Boolean | Yes | true | If true, the joiner request skips the approval chain. |
| employmentTypes | EmploymentType[] | Yes | all four values | Employment types the kit applies to. The seeded kits list EMPLOYEE only, so an intern, contractor or consultant gets no permanent kit unless HR picks one. |
| archivedAt | DateTime? | No | null | |

#### KitItem

One line of a kit. Exactly one of `itemModelId` or `softwareLicenseId` is set.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| kitId | String @db.Uuid | Yes | none | FK Kit. |
| itemModelId | String? @db.Uuid | No | null | FK ItemModel. |
| softwareLicenseId | String? @db.Uuid | No | null | FK SoftwareLicense. One seat per unit of quantity. |
| quantity | Int | Yes | 1 | CHECK > 0. |
| deskBound | Boolean | Yes | false | True for desk, chair, monitors and tower. They stay at the desk during a mover event. |

Unique key: (kitId, itemModelId, softwareLicenseId) with nulls treated as equal via two partial unique indexes. CHECK exactly one reference is not null.

#### Asset

One physical, individually tracked item. Assets are never archived or deleted. They end as DISPOSED. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| tag | String @db.VarChar(20) | Yes | generated | Unique. Format OFT-<PREFIX>-<5 digits>. Generated from TagSequence in the create transaction. Immutable. |
| serial | String? @db.VarChar(80) | No | null | Manufacturer serial. Unique per (itemModelId, serial) when present. |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. |
| status | AssetStatus | Yes | IN_STOCK | Denormalised lifecycle state. Written only by AssetLifecycleService in the same transaction as the event that causes it (Assignment, Loan, MaintenanceTicket, Disposal, GoodsReceipt). ORDERED is used for pre-created assets. |
| condition | AssetCondition | Yes | NEW | Updated on return and inspection. |
| locationId | String? @db.Uuid | No | null | FK Location. Where the asset physically is. Required unless status is LOST or DISPOSED. |
| currentHolderId | String? @db.Uuid | No | null | FK User. Denormalised. Equals the user of the open Assignment, or the borrower of the live Loan, else null. Written in the same transaction as the Assignment or Loan row. A nightly reconciliation query (4.6.9) must return zero rows. |
| isLoanPool | Boolean | Yes | false | True if the asset belongs to the shared laptop pool. Pool assets are loaned, not assigned. Allowed only when the category has `isLoanPoolEligible`. |
| lossReviewPending | Boolean | Yes | false | True when a loan reached +14 days overdue and IT has not yet confirmed the loss (BR-040). The asset stays ON_LOAN while true. Cleared when IT resolves it as found or confirms the loss (asset LOST). |
| disposalPending | Boolean | Yes | false | True from the moment a Disposal is proposed until it is REJECTED or COMPLETED (BR-161). Blocks assign, loan and a second disposal. Does not change `status`. |
| pendingDisposalId | String? @db.Uuid | No | null | FK Disposal. The open Disposal while `disposalPending` is true, else null. CHECK: `disposalPending = (pendingDisposalId IS NOT NULL)`. |
| purchaseDate | Date? | No | null | |
| purchaseCost | Decimal(14,2) | Yes | 0 | CHECK >= 0. Excludes tax. Cost field: returned by the API only to callers holding `assets.cost.read`, masked for everyone else including HR with only `assets.read` (decision 9). |
| taxAmount | Decimal(14,2) | Yes | 0 | CHECK >= 0. Sales tax paid. Cost field, same masking as `purchaseCost`. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| vendorId | String? @db.Uuid | No | null | FK Vendor. |
| invoiceRef | String? @db.VarChar(60) | No | null | |
| warrantyEnd | Date? | No | null | Drives the WARRANTY_ENDING alert. |
| inServiceDate | Date? | No | null | Start of depreciation. Set at first assignment or loan if null. |
| salvageValue | Decimal(14,2) | Yes | 0 | CHECK >= 0 and <= purchaseCost. Defaults from category `salvagePercent`. Cost field, same masking. Book value and depreciation figures are calculated from the cost fields and are masked the same way. |
| usefulLifeMonthsOverride | Int? | No | null | Overrides category life. CHECK > 0. |
| purchaseOrderLineId | String? @db.Uuid | No | null | FK PurchaseOrderLine. Set for assets created or pre-created from a PO line, so a corrected receipt can find the ORDERED assets of the line and reuse their tags. |
| goodsReceiptLineId | String? @db.Uuid | No | null | FK GoodsReceiptLine. Null for seeded and imported assets, and cleared when a receipt is reversed. |
| statusChangedAt | DateTime | Yes | now() | Updated with every status change. Used for ageing reports. |
| labelPrintedAt | DateTime? | No | null | Last time a label was printed. Null means "needs label" (filter on the asset list). |
| labelPrintCount | Int | Yes | 0 | Number of prints. CHECK >= 0. A reprint of a damaged label increments it. |
| notes | String? @db.Text | No | null | |
| customFields | Json | Yes | `{}` | JSONB object validated against CustomFieldDefinition (target ASSET) for the model's category chain. GIN indexed. Fields used for filtering, cost or depreciation are real columns, not JSON. |
| version | Int | Yes | 1 | Optimistic lock. |

Book value and depreciation are calculated, not stored. Unique keys: `tag`; (`itemModelId`, `serial`) where serial is not null.

#### AssetHistory

One append-only row for every change of status, holder, location or condition of an asset. It feeds the asset timeline. Written by AssetLifecycleService in the same transaction as the change. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String @db.Uuid | Yes | none | FK Asset. |
| eventType | AssetHistoryType | Yes | none | CREATED, STATUS_CHANGE, HOLDER_CHANGE, LOCATION_CHANGE, CONDITION_CHANGE. New enum. |
| fromStatus | AssetStatus? | No | null | Set on STATUS_CHANGE. |
| toStatus | AssetStatus? | No | null | Set on CREATED and STATUS_CHANGE. |
| fromHolderId | String? @db.Uuid | No | null | FK User. |
| toHolderId | String? @db.Uuid | No | null | FK User. |
| fromLocationId | String? @db.Uuid | No | null | FK Location. |
| toLocationId | String? @db.Uuid | No | null | FK Location. |
| fromCondition | AssetCondition? | No | null | |
| toCondition | AssetCondition? | No | null | |
| actorId | String? @db.Uuid | No | null | FK User. Null for system jobs. |
| reason | String? @db.VarChar(500) | No | null | Required for status changes made by hand (BR-114). |
| refType | String? @db.VarChar(40) | No | null | Source record type: Assignment, AssetTransfer, Loan, MaintenanceTicket, Disposal, GoodsReceipt, GoodsReceiptLine, AssetAudit. |
| refId | String? @db.Uuid | No | null | Polymorphic. No foreign key. |
| occurredAt | DateTime | Yes | now() | |

Idx: `(assetId, occurredAt DESC)`. A trigger blocks UPDATE and DELETE (4.6.10). There is no `updatedAt`.

#### AssetAudit

A physical audit session for one floor or room (FR-AST-022). Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| locationId | String @db.Uuid | Yes | none | FK Location. A FLOOR or ROOM. Assets in this subtree are expected. |
| status | AssetAuditStatus | Yes | OPEN | OPEN or CLOSED. New enum. One OPEN audit per location (partial unique index). |
| startedById | String @db.Uuid | Yes | none | FK User. |
| startedAt | DateTime | Yes | now() | |
| closedById | String? @db.Uuid | No | null | FK User. |
| closedAt | DateTime? | No | null | |
| expectedCount | Int | Yes | 0 | Assets expected in the location when the audit opened. |
| countedCount | Int | Yes | 0 | Scans received. |
| foundCount | Int | Yes | 0 | Scans with result FOUND_OK. |
| accuracyPercent | Decimal(5,2)? | No | null | `foundCount / countedCount * 100`, set at close (success measure: 98% or better). |
| note | String? @db.Text | No | null | |

Missing items are not stored. They are the expected assets with no scan row, computed at close and shown in the report.

#### AssetAuditScan

One scanned tag in an audit.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetAuditId | String @db.Uuid | Yes | none | FK AssetAudit. |
| scannedTag | String @db.VarChar(20) | Yes | none | The tag as scanned. |
| assetId | String? @db.Uuid | No | null | FK Asset. Null when the tag is not in the register. |
| scannedLocationId | String? @db.Uuid | No | null | FK Location. Where the scanner stood, if chosen. |
| result | AuditScanResult | Yes | none | FOUND_OK, WRONG_PLACE, UNREGISTERED. New enum. |
| scannedById | String @db.Uuid | Yes | none | FK User. |
| scannedAt | DateTime | Yes | now() | Server time of the scan. |

Unique key: (`assetAuditId`, `scannedTag`). A repeat scan returns the first result.

#### Assignment

One period during which an asset was permanently assigned to a user or placed at a location. Append-only history; a row is closed by setting `returnedAt`. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String @db.Uuid | Yes | none | FK Asset. |
| userId | String? @db.Uuid | No | null | FK User. Exactly one of userId and locationId is set. |
| locationId | String? @db.Uuid | No | null | FK Location. For items such as ACs assigned to a room. |
| assignedById | String @db.Uuid | Yes | none | FK User. |
| assignedAt | DateTime | Yes | now() | |
| expectedReturnAt | Date? | No | null | Optional for permanent assignments. |
| returnedAt | DateTime? | No | null | Null means the assignment is open. Set for every way of closing, not only a physical return: the field is the close time. Partial unique index allows one open row per asset (AC-04). |
| closeReason | AssignmentCloseReason? | No | null | RETURNED, TRANSFERRED, VOIDED or LOST. New enum. Null while open and required when `returnedAt` is set. |
| receivedById | String? @db.Uuid | No | null | FK User. The IT or Admin user who took the item back. Set for RETURNED. |
| conditionOut | AssetCondition | Yes | none | Condition at handover. |
| conditionIn | AssetCondition? | No | null | Required when `closeReason` is RETURNED. Optional for TRANSFERRED, VOIDED and LOST. |
| dataWipeMethod | DataWipeMethod? | No | null | Wipe done at return. Required when `closeReason` is RETURNED and the category has `requiresDataWipe`; the asset cannot reach IN_STOCK without it (C-22). |
| wipedById | String? @db.Uuid | No | null | FK User. Who wiped. Required with `dataWipeMethod` other than NOT_APPLICABLE. |
| wipedAt | DateTime? | No | null | |
| voidedAt | DateTime? | No | null | Set when the assignment was recorded by mistake and voided. Allowed only before the holder acknowledges, or within Setting `assignment.voidWindowHours` (24) of `assignedAt` (permission `assets.assign`, reason required). The row stays with `closeReason` VOIDED and is not counted as a period the person held the asset. |
| voidedById | String? @db.Uuid | No | null | FK User. |
| voidReason | String? @db.VarChar(500) | No | null | Required when voided. |
| openedByTransferId | String? @db.Uuid | No | null | FK AssetTransfer. Set on the new row a transfer opened. |
| closedByTransferId | String? @db.Uuid | No | null | FK AssetTransfer. Set on the old row a transfer closed (`closeReason` TRANSFERRED). |
| acknowledgedAt | DateTime? | No | null | When the holder confirmed receipt in the app. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| loanerForTicketId | String? @db.Uuid | No | null | FK MaintenanceTicket. Set when the assignment is a loaner during a repair. |
| note | String? @db.Text | No | null | |

CHECKs are in 4.6.8 (`ck_assignments_return`, `ck_assignments_void`). Voiding an assignment sets the asset back to IN_STOCK, clears `currentHolderId` and cancels the holder's acknowledgement task, all in the same transaction. Nothing earlier is reopened. A transfer (`AssetTransfer`) closes the old row with `closeReason` TRANSFERRED and opens the new row in one transaction.

#### AssetTransfer

The record of one hand-over of an asset from one person to another, from a person to a location, or a move of an unassigned asset between floors, rooms or desks. It links the closed and the opened Assignment and gives the move a reason. Append-only. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String @db.Uuid | Yes | none | FK Asset. |
| kind | TransferKind | Yes | none | HOLDER_TRANSFER (person to person or person to location, closes and opens an Assignment) or LOCATION_MOVE (an unassigned asset changes `locationId`). New enum. |
| fromUserId | String? @db.Uuid | No | null | FK User. The old holder, for HOLDER_TRANSFER. |
| toUserId | String? @db.Uuid | No | null | FK User. The new holder. Exactly one of `toUserId` and `toLocationId` is set for HOLDER_TRANSFER. Must be an active user. |
| fromLocationId | String? @db.Uuid | No | null | FK Location. The asset's location before the move. |
| toLocationId | String? @db.Uuid | No | null | FK Location. Required for LOCATION_MOVE. |
| reason | String @db.VarChar(500) | Yes | none | Required, 10 to 500 characters (BR-163). |
| performedById | String @db.Uuid | Yes | none | FK User. Needs `assets.assign` for HOLDER_TRANSFER and `assets.update` for LOCATION_MOVE. |
| requestId | String? @db.Uuid | No | null | FK Request. Set when a TRANSFER request caused it. |
| bulkBatchId | String? @db.Uuid | No | null | Shared by all rows made in one bulk move or scan-to-move session (up to 200 assets). |
| occurredAt | DateTime | Yes | now() | |

A HOLDER_TRANSFER writes, in one transaction: the old Assignment closed with `closeReason` TRANSFERRED and `closedByTransferId`, a new Assignment with `openedByTransferId` and a new acknowledgement task, `currentHolderId` changed, and two AssetHistory rows. The asset must be ASSIGNED, not `disposalPending`, and not `isLoanPool`. A LOCATION_MOVE changes `Asset.locationId` and writes an AssetHistory LOCATION_CHANGE row. Idx: `(assetId, occurredAt DESC)`, `(bulkBatchId)`. A trigger blocks UPDATE and DELETE (4.6.10).

#### Loan

One checkout of a shared-pool asset. A loan is separate from an Assignment. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String @db.Uuid | Yes | none | FK Asset. Asset must have `isLoanPool` true. |
| borrowerId | String @db.Uuid | Yes | none | FK User. Accountable until check-in. |
| status | LoanStatus | Yes | ACTIVE | RESERVED, ACTIVE, EXTENDED, RETURNED, OVERDUE, LOST, CANCELLED. Partial unique index allows one live loan per asset (RESERVED, ACTIVE, EXTENDED, OVERDUE). CANCELLED is a reservation hold that was never collected. LOST at +14 days overdue is a flag pending IT review; the asset stays ON_LOAN until IT confirms (BR-040). |
| loanedAt | DateTime | Yes | now() | Checkout time. For RESERVED loans, the planned handover time. |
| dueAt | Date? | No | null | Loan period (5 working days) from `loanedAt`, working days from Setting `loan.periodWorkingDays`. Null while RESERVED, set at collection. Required once ACTIVE. |
| extensionCount | Int | Yes | 0 | Hard stop CHECK 0 to 3 in the database. The working limit is the Setting `loan.maxExtensions` (default 1), enforced by the service. |
| extendedUntil | Date? | No | null | New due date after extension. |
| returnedAt | DateTime? | No | null | Required when status is RETURNED. |
| conditionOut | AssetCondition? | No | null | Set at collection. Null while RESERVED. Required once ACTIVE. |
| conditionIn | AssetCondition? | No | null | Required when status is RETURNED. |
| dataWipeMethod | DataWipeMethod? | No | null | Wipe done at check-in. Required for categories with `requiresDataWipe` before the asset becomes IN_STOCK. |
| wipedById | String? @db.Uuid | No | null | FK User. |
| wipedAt | DateTime? | No | null | |
| lossConfirmedById | String? @db.Uuid | No | null | FK User. The IT user who confirmed the loss through `POST /loans/{id}/resolve-lost`. |
| lossConfirmedAt | DateTime? | No | null | |
| issuedById | String @db.Uuid | Yes | none | FK User. |
| receivedById | String? @db.Uuid | No | null | FK User. |
| overdueStage | Int | Yes | 0 | Highest overdue ladder step already actioned: 0, 1, 3, 7 or 14, counted in working days (Setting `calendar.*`). Makes the daily job idempotent. |
| reservationId | String? @db.Uuid | No | null | FK LoanReservation. Unique when present. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| note | String? @db.Text | No | null | |

CHECK `due_at IS NULL OR due_at >= loaned_at::date`. Other CHECKs are in 4.6.8.

#### LoanReservation

A place in the queue for a pool item when none is free. First come, first served. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| userId | String @db.Uuid | Yes | none | FK User. |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. Any free pool asset of this model satisfies it. |
| status | ReservationStatus | Yes | WAITING | WAITING (in the queue), OFFERED (an asset is held for the person, a RESERVED Loan exists), FULFILLED (the Loan became ACTIVE at collection), CANCELLED, EXPIRED. New enum. |
| queuedAt | DateTime | Yes | now() | Queue order is `queuedAt` ascending. |
| neededFrom | Date? | No | null | Start of the wanted period. Shown in the per-model reservation calendar. |
| neededUntil | Date? | No | null | End of the wanted period. CHECK >= `neededFrom` when both are set. |
| expiresAt | DateTime? | No | null | An OFFERED but uncollected hold expires after 2 working days (default, configurable, Setting `loan.holdWorkingDays`). |
| requestId | String? @db.Uuid | No | null | FK Request. |
| note | String? @db.Text | No | null | |

Unique: one WAITING reservation per (userId, itemModelId), by partial index.

#### StockLocation

A place where consumable quantities are held: the central store or a floor pantry. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| name | String @db.VarChar(100) | Yes | none | Unique among active rows. |
| kind | StockLocationKind | Yes | none | STORE or PANTRY. New enum. |
| locationId | String? @db.Uuid | No | null | FK Location. The floor or room. A PANTRY must link to a FLOOR or ROOM. |
| responsiblePersonId | String? @db.Uuid | No | null | FK User. Store keeper or pantry contact, if the person has an account. |
| responsibleName | String? @db.VarChar(100) | No | null | Free text name of the office boy when he has no account. Copied into StockMovement.recipientName. |
| archivedAt | DateTime? | No | null | |

#### StockLevel

Current quantity of one consumable at one stock location. A cache of the ledger, kept exact by writing both in one transaction.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. Category kind must be CONSUMABLE. |
| stockLocationId | String @db.Uuid | Yes | none | FK StockLocation. |
| quantity | Decimal(12,3) | Yes | 0 | CHECK >= 0. Equals the sum of StockMovement.quantity for the pair. |
| reorderPoint | Decimal(12,3)? | No | null | Overrides ItemModel.reorderPoint for this location. Null means inherit. |
| lowStockNotifiedAt | DateTime? | No | null | Set when a LOW_STOCK alert is sent. Cleared when quantity rises above the reorder point. Prevents repeat alerts. |

Unique key: (`itemModelId`, `stockLocationId`).

#### StockMovement

One row of the append-only stock ledger. Updates and deletes are blocked by trigger.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. |
| stockLocationId | String @db.Uuid | Yes | none | FK StockLocation. |
| type | StockMovementType | Yes | none | RECEIVE, ISSUE, BULK_ISSUE, TRANSFER_OUT, TRANSFER_IN, ADJUST, RETURN. |
| quantity | Decimal(12,3) | Yes | none | Signed change to the location's quantity. CHECK <> 0. Sign must match type: RECEIVE, TRANSFER_IN, RETURN positive; ISSUE, BULK_ISSUE, TRANSFER_OUT negative; ADJUST either. |
| balanceAfter | Decimal(12,3) | Yes | none | Quantity after this movement. Helps audit and reconciliation. |
| unitCost | Decimal(14,2)? | No | null | Required for RECEIVE. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| reasonCode | AdjustmentReason? | No | null | Required when type is ADJUST. RECEIPT_ERROR or ISSUE_ERROR when `reversesMovementId` is set. |
| reference | String? @db.VarChar(120) | No | null | Free text, such as an invoice or a docket number. |
| counterpartId | String? @db.Uuid | No | null | FK StockMovement (self). Links TRANSFER_OUT to TRANSFER_IN. |
| reversesMovementId | String? @db.Uuid | No | null | FK StockMovement (self). Set on the ADJUST movement that cancels an earlier wrong movement. Unique when present, so a movement is reversed at most once. The original row is not touched. Allowed within Setting `stock.reverseWindowDays` (30) and not for a movement that is itself a reversal. |
| goodsReceiptLineId | String? @db.Uuid | No | null | FK GoodsReceiptLine. |
| stockCountLineId | String? @db.Uuid | No | null | FK StockCountLine. |
| stockAdjustmentId | String? @db.Uuid | No | null | FK StockAdjustment. Set on ADJUST movements. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| approvalId | String? @db.Uuid | No | null | FK Approval. Required when an ADJUST exceeded the approval threshold. |
| performedById | String @db.Uuid | Yes | none | FK User. |
| recipientUserId | String? @db.Uuid | No | null | FK User. |
| recipientName | String? @db.VarChar(100) | No | null | Names the office boy for BULK_ISSUE (AC-15). |
| occurredAt | DateTime | Yes | now() | Business time of the movement. |
| note | String? @db.Text | No | null | |

#### StockCount

A periodic physical count of one stock location (monthly by default).

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| stockLocationId | String @db.Uuid | Yes | none | FK StockLocation. |
| periodMonth | Date | Yes | first of current month | The month being counted (monthly count, BR-087). One non-cancelled count per location and month. |
| status | StockCountStatus | Yes | OPEN | OPEN, SUBMITTED (counted quantities final, StockAdjustments created), APPLIED (all adjustments applied), CANCELLED. New enum. |
| countedById | String @db.Uuid | Yes | none | FK User. |
| startedAt | DateTime | Yes | now() | |
| submittedAt | DateTime? | No | null | |
| appliedAt | DateTime? | No | null | When correcting ADJUST movements were written. |
| note | String? @db.Text | No | null | |

One OPEN count per stock location, by partial unique index.

#### StockCountLine

The expected and counted quantity of one item in a count.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| stockCountId | String @db.Uuid | Yes | none | FK StockCount. |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. |
| expectedQty | Decimal(12,3) | Yes | none | Snapshot of StockLevel.quantity when the count started. |
| countedQty | Decimal(12,3)? | No | null | CHECK >= 0 when set. |
| variance | Decimal(12,3)? | No | null | Generated: countedQty - expectedQty. |
| reasonCode | AdjustmentReason? | No | null | Required when variance is not zero at apply time. |
| note | String? @db.Text | No | null | |

Unique key: (`stockCountId`, `itemModelId`).

#### StockAdjustment

A requested change of stock outside normal issue and receipt: a count correction, damage, expiry or wastage. It holds the approval state; the ADJUST movement is written only when the adjustment is applied. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as ADJ-000123. Autoincrement, unique. |
| stockLocationId | String @db.Uuid | Yes | none | FK StockLocation. |
| itemModelId | String @db.Uuid | Yes | none | FK ItemModel. |
| delta | Decimal(12,3) | Yes | none | Signed quantity change. CHECK <> 0. |
| reasonCode | AdjustmentReason | Yes | none | COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR, THEFT or VENDOR_RETURN (BR-085). THEFT needs a note naming the report or reference. |
| reversesMovementId | String? @db.Uuid | No | null | FK StockMovement. Set when the adjustment cancels one earlier movement (reason RECEIPT_ERROR or ISSUE_ERROR). Delta must equal minus the original quantity. Unique when present. |
| valueAmount | Decimal(14,2) | Yes | 0 | Absolute value of the change at the weighted average unit cost. Compared with Setting `stock.adjustApprovalAmount`. |
| percentOfLevel | Decimal(7,2) | Yes | 0 | Absolute change as a percent of the level at request time. Compared with `stock.adjustApprovalPercent`. |
| status | StockAdjustmentStatus | Yes | PENDING_APPROVAL | PENDING_APPROVAL, APPLIED, REJECTED, CANCELLED. Set to APPLIED at creation when both limits are respected. New enum. |
| requestedById | String @db.Uuid | Yes | none | FK User. |
| decidedById | String? @db.Uuid | No | null | FK User. The approver who applied or rejected it. |
| decidedAt | DateTime? | No | null | |
| appliedAt | DateTime? | No | null | When the ADJUST movement was written. |
| stockCountLineId | String? @db.Uuid | No | null | FK StockCountLine. Set for count corrections. Unique when present. |
| rejectionReason | String? @db.Text | No | null | Required when status is REJECTED. |
| note | String? @db.Text | No | null | |

An Attachment (proof or certificate) is required for reasons EXPIRED and DAMAGED when the value is above `stock.adjustApprovalAmount`. The approval chain is stored as Approval rows with `subjectType` STOCK_ADJUSTMENT and `subjectId` equal to this row's id. At approval the service locks the StockLevel row, re-checks that a negative delta still fits (`INSUFFICIENT_STOCK` otherwise), writes the ADJUST StockMovement with `stockAdjustmentId` and `approvalId`, and sets APPLIED, all in one transaction.

#### SoftwareLicense

A software product or subscription with a number of seats. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| name | String @db.VarChar(120) | Yes | none | Product name, for example Claude Code. Unique among active rows. |
| vendorId | String? @db.Uuid | No | null | FK Vendor. |
| categoryId | String @db.Uuid | Yes | none | FK Category with kind LICENSE. |
| licenseType | LicenseType | Yes | PER_SEAT | PER_SEAT, PER_ACCOUNT, USAGE_BASED, SERVER. |
| seatsBought | Int | Yes | none | CHECK >= 0. For PER_ACCOUNT and SERVER, 1 or the number of servers. |
| seatsAssigned | Int | Yes | 0 | Denormalised count of open LicenseSeat rows. CHECK >= 0 and <= seatsBought. Updated under row lock in the same transaction as the seat (4.6.3). |
| costPerSeat | Decimal(14,2) | Yes | none | Per billing cycle, in `currency`. CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | PKR or USD. |
| exchangeRateToPkr | Decimal(12,6) | Yes | 1 | CHECK > 0. Equals 1 when currency is PKR. The rate used for reports. |
| exchangeRateDate | Date? | No | null | Date the rate was set. Required when currency is USD. At renewal the rate is copied again from Setting `fx.usdToPkr` into the LicenseRenewal row and then here. |
| billingCycle | BillingCycle | Yes | MONTHLY | MONTHLY, YEARLY, ONE_TIME. |
| startDate | Date | Yes | none | |
| renewalDate | Date? | No | null | Required unless ONE_TIME. Drives LICENSE_RENEWAL alerts at 30 and 7 days. |
| autoRenew | Boolean | Yes | true | |
| status | LicenseStatus | Yes | ACTIVE | ACTIVE or EXPIRED. New enum. Set to EXPIRED by the daily `license-renewals` job when the renewal date passes with no recorded renewal and `autoRenew` is false. New seats cannot be assigned while EXPIRED. With `autoRenew` true the job rolls the renewal date forward and records an automatic renewal instead. |
| ownerId | String? @db.Uuid | No | null | FK User. Receives renewal alerts. |
| costDepartmentId | String? @db.Uuid | No | null | FK Department. Optional fixed cost centre; otherwise cost follows the seat holder's department. |
| adminAccount | String? @db.VarChar(150) | No | null | Vendor account email. Not a password. |
| notes | String? @db.Text | No | null | |
| customFields | Json | Yes | `{}` | JSONB object validated against CustomFieldDefinition (target LICENSE), for example VPS IP address and region. GIN indexed. |
| version | Int | Yes | 1 | Optimistic lock. |
| archivedAt | DateTime? | No | null | Refused while open seats exist. |

Monthly cost per seat in PKR is calculated: `costPerSeat * exchangeRateToPkr`, divided by 12 for YEARLY. Annual cost for the renewal approval limit is `costPerSeat * seatsBought * exchangeRateToPkr`, times 12 for MONTHLY, converted to PKR before it is compared with `license.renewalApprovalAmount`.

#### LicenseSeat

One seat assignment, current or historic. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| licenseId | String @db.Uuid | Yes | none | FK SoftwareLicense. |
| userId | String? @db.Uuid | No | null | FK User. Exactly one of userId and departmentId is set. |
| departmentId | String? @db.Uuid | No | null | FK Department. For a team-owned server. |
| assignedById | String @db.Uuid | Yes | none | FK User. |
| assignedAt | DateTime | Yes | now() | |
| revokedAt | DateTime? | No | null | Null means the seat is in use. |
| revokedById | String? @db.Uuid | No | null | FK User. Required when revokedAt is set. |
| accessGrantedAt | DateTime? | No | null | IT ticks that access was granted in the vendor tool (manual step). |
| accessRemovedAt | DateTime? | No | null | IT ticks that access was removed in the vendor tool. Required before clearance counts the seat as revoked. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| lastUsedAt | DateTime? | No | null | When the seat was last used in the vendor tool. Entered by IT by hand or loaded from a usage CSV. Null means unknown, and `assignedAt` is used for the reclaim test. |
| lastUsedSource | SeatUsageSource? | No | null | MANUAL or CSV. New enum. Required when `lastUsedAt` is set. |
| reclaimNoticeAt | DateTime? | No | null | When IT sent a reclaim notice for the seat (SEAT_RECLAIM_NOTICE to the holder and the line manager). Only one open notice per seat. |
| reclaimRepliedAt | DateTime? | No | null | When the holder or the line manager answered "I still need it". The reply resets the usage date (`lastUsedAt` set to the reply time, source MANUAL) and closes the notice. |
| reclaimReply | String? @db.VarChar(300) | No | null | Optional note with the reply. |
| reclaimTaskAt | DateTime? | No | null | Set by the `license-reclaim` job when `license.reclaimNoticeDays` (7) passed with no answer. A revoke task is then created for IT with the reason "reclaimed, unused". The seat is freed only when IT revokes it. |
| note | String? @db.Text | No | null | |

Partial unique index: one open seat per (licenseId, userId) and per (licenseId, departmentId). Idx: `(license_id, last_used_at) WHERE revoked_at IS NULL`. Reclaim candidates are seats with an old usage date and every open seat held by an INACTIVE user.

#### LicenseRenewal

One renewal of a software license, with the price and exchange rate used. It carries the approval state when the annual cost passes the limit. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| licenseId | String @db.Uuid | Yes | none | FK SoftwareLicense. |
| status | RenewalStatus | Yes | PENDING_APPROVAL | PENDING_APPROVAL, APPROVED, REJECTED, CANCELLED, APPLIED. New enum. Set directly to APPLIED when no approval is needed. |
| previousRenewalDate | Date? | No | null | The renewal date before this renewal. |
| newRenewalDate | Date | Yes | none | The next renewal date after it. |
| seatsBought | Int | Yes | none | Seat count after renewal. CHECK >= 0. Cannot be below `seatsAssigned` at apply time. |
| costPerSeat | Decimal(14,2) | Yes | none | In `currency`. CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| exchangeRateToPkr | Decimal(12,6) | Yes | 1 | The rate used. Defaults from Setting `fx.usdToPkr` for USD. CHECK > 0. |
| exchangeRateDate | Date | Yes | none | Date of that rate. Shown on the renewal record. |
| annualCostPkr | Decimal(14,2) | Yes | none | Annual cost converted to PKR. Compared with `license.renewalApprovalAmount`. CHECK >= 0. |
| requiresApproval | Boolean | Yes | false | True when `annualCostPkr` is at or above the limit. |
| requestedById | String @db.Uuid | Yes | none | FK User. Needs `licenses.renew`. |
| decidedById | String? @db.Uuid | No | null | FK User. The Finance head or delegate. |
| decidedAt | DateTime? | No | null | |
| rejectionReason | String? @db.Text | No | null | Required when REJECTED (10 to 1,000 characters). |
| appliedAt | DateTime? | No | null | When the new date, seats, price and rate were written to the SoftwareLicense. |
| autoRenewed | Boolean | Yes | false | True for a renewal recorded by the job without a person. It is flagged "auto-renewed, review" until Finance or IT sets `reviewedAt`. |
| reviewedAt | DateTime? | No | null | |
| reviewedById | String? @db.Uuid | No | null | FK User. |
| note | String? @db.Text | No | null | |

The approval chain is Approval rows with `subjectType` LICENSE_RENEWAL and `subjectId` equal to this row's id (seeded rule: Finance head). One PENDING_APPROVAL renewal per license, by partial unique index.

#### RequestType

A configurable type of request with its form fields. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| code | String @db.VarChar(40) | Yes | none | Unique among active rows, for example NEW_ITEM, DESK_MOVE. |
| name | String @db.VarChar(100) | Yes | none | |
| kind | RequestKind | Yes | none | Selects the fulfilment behaviour in code. |
| approvalSubject | ApprovalSubject | Yes | REQUEST | Subject used to match ApprovalRule rows. |
| formSchema | Json | Yes | `[]` | Array of field definitions (key, label, type, required, options) rendered on the request form. Maximum 5 fields on the employee form (default). |
| requiresApproval | Boolean | Yes | true | False for pre-approved flows such as the joiner kit. |
| approvalRuleId | String? @db.Uuid | No | null | FK ApprovalRule. Optional pin that bypasses condition matching. |
| allowUrgent | Boolean | Yes | true | |
| description | String? @db.Text | No | null | |
| archivedAt | DateTime? | No | null | |

#### Request

A request raised by or for an employee. All request kinds share this table.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Human number shown as REQ-000123. `@default(autoincrement())`, unique. |
| requestTypeId | String @db.Uuid | Yes | none | FK RequestType. |
| kind | RequestKind | Yes | none | Copied from the type at creation. |
| status | RequestStatus | Yes | DRAFT | See 4.5.2. |
| requesterId | String @db.Uuid | Yes | none | FK User. The person whose manager chain is used. |
| beneficiaryId | String? @db.Uuid | No | null | FK User. Who receives the item, when different from the requester. |
| createdById | String @db.Uuid | Yes | none | FK User. Differs from the requester for walk-up requests logged by IT. |
| reason | String @db.Text | Yes | none | Required on submit. |
| urgent | Boolean | Yes | false | |
| urgentReason | String? @db.Text | No | null | Required when urgent. |
| fulfilledBeforeApproval | Boolean | Yes | false | True when IT used the urgent path (under PKR 50,000). |
| assetId | String? @db.Uuid | No | null | FK Asset. For RETURN, FAULT and REPLACEMENT. |
| employeeEventId | String? @db.Uuid | No | null | FK EmployeeEvent. |
| estimatedValue | Decimal(14,2) | Yes | 0 | Sum of line estimates, computed on the server from the lines (never accepted from the client). Used by amount conditions. CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| currentStep | Int | Yes | 0 | Order of the approval step now awaiting a decision. 0 when none. |
| formData | Json | Yes | `{}` | Answers to RequestType.formSchema. |
| rejectionReason | String? @db.Text | No | null | Required when status is REJECTED. |
| submittedAt | DateTime? | No | null | |
| decidedAt | DateTime? | No | null | When the final approval decision was recorded. |
| completedAt | DateTime? | No | null | |
| cancelledAt | DateTime? | No | null | |
| cancelledById | String? @db.Uuid | No | null | FK User. The requester, or the fulfiller who cancelled a request in IN_FULFILMENT. |
| cancelReason | String? @db.VarChar(1000) | No | null | Required (10 to 1,000 characters) when the cancel is made from IN_FULFILMENT by a holder of `requests.fulfil`. The requester cannot cancel at that stage. |
| overriddenById | String? @db.Uuid | No | null | FK User. The Super Admin who used an executive override on this request. Null when none. |
| overrideReason | String? @db.Text | No | null | The override reason, copied from the override Approval row. |
| overriddenAt | DateTime? | No | null | When the override happened. |
| version | Int | Yes | 1 | Optimistic lock. |

Unique key: `number`. The approval chain lives in Approval rows and is never recalculated after submit.

#### RequestLine

One requested item, seat, or returned asset on a request.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| requestId | String @db.Uuid | Yes | none | FK Request. |
| itemModelId | String? @db.Uuid | No | null | FK ItemModel. |
| softwareLicenseId | String? @db.Uuid | No | null | FK SoftwareLicense. |
| assetId | String? @db.Uuid | No | null | FK Asset. The asset being returned, or the asset reserved or issued. |
| quantity | Decimal(12,3) | Yes | 1 | CHECK > 0. Whole number for assets and seats. |
| estimatedUnitCost | Decimal(14,2) | Yes | 0 | CHECK >= 0. Set by the server from `ItemModel.defaultUnitCost` (or the last receipt cost). Only IT or Finance may change it, and each change writes an audit row, so a requester cannot enter 0 to pass the urgent limit (R-15). |
| fulfilledQuantity | Decimal(12,3) | Yes | 0 | CHECK >= 0 and <= quantity. |
| returnStatus | ReturnLineStatus? | No | null | Used on RETURN lines: OPEN, RETURNED, RETURNED_DAMAGED, MISSING, WAIVED, ESCALATED_HR. |
| note | String? @db.Text | No | null | |

CHECK that at least one of the three references is set.

#### Comment

One message in the thread of a request or a maintenance ticket. Append-only. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| requestId | String? @db.Uuid | No | null | FK Request. Exactly one of requestId and ticketId is set (CHECK). |
| ticketId | String? @db.Uuid | No | null | FK MaintenanceTicket. |
| authorId | String @db.Uuid | Yes | none | FK User. |
| body | String @db.VarChar(2000) | Yes | none | Plain text, 1 to 2,000 characters. Rendered escaped. |
| createdAt | DateTime | Yes | now() | Comments are not edited or deleted. A mistake is corrected by a new comment. |

Idx: `(requestId, createdAt)` and `(ticketId, createdAt)`. Posting a comment creates REQUEST_COMMENT or TICKET_UPDATED notifications for the other participants.

#### ApprovalRule

A rule that decides who must approve a subject. A base rule sets the chain; additive rules append steps. Master data: yes.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| name | String @db.VarChar(120) | Yes | none | Unique among active rows. |
| subject | ApprovalSubject | Yes | none | REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL or PO_SHORT_CLOSE. |
| requestTypeId | String? @db.Uuid | No | null | FK RequestType. Null matches all types. |
| categoryId | String? @db.Uuid | No | null | FK Category. Matches the category and its descendants. Null matches all. |
| departmentId | String? @db.Uuid | No | null | FK Department. Null matches all. |
| minAmount | Decimal(14,2)? | No | null | Inclusive lower bound in PKR. |
| maxAmount | Decimal(14,2)? | No | null | Exclusive upper bound in PKR. CHECK > minAmount when both set. |
| isAdditive | Boolean | Yes | false | True: steps are appended to the base chain (for example the CTO step). False: the highest `priority` match is the base. |
| priority | Int | Yes | 100 | Higher wins among base rules. Ties broken by narrower condition count, then by name. |
| active | Boolean | Yes | true | |
| archivedAt | DateTime? | No | null | |

#### ApprovalRuleStep

One ordered step of a rule.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| ruleId | String @db.Uuid | Yes | none | FK ApprovalRule. |
| stepOrder | Int | Yes | none | Starts at 1. Unique per rule. |
| approverType | ApproverType | Yes | none | LINE_MANAGER, DEPT_HEAD, ROLE, USER, POSITION. |
| roleId | String? @db.Uuid | No | null | FK Role. Required when approverType is ROLE. |
| userId | String? @db.Uuid | No | null | FK User. Required when approverType is USER. |
| positionKey | PositionKey? | No | null | FINANCE_HEAD, CTO or CEO. Required when approverType is POSITION. New enum. Resolved from Setting `approver.*`. |

Unique key: (`ruleId`, `stepOrder`). CHECK that the reference matches `approverType`.

#### Approval

One step of a decision chain for a request, purchase, disposal, adjustment or write-off. Created in full at submit and never recalculated.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| subjectType | ApprovalSubject | Yes | none | Polymorphic. |
| subjectId | String @db.Uuid | Yes | none | Polymorphic id of the Request, PurchaseRequest, Disposal and so on. No foreign key. |
| stepOrder | Int | Yes | none | Starts at 1. Steps are strictly sequential. |
| attempt | Int | Yes | 1 | Incremented when an escalation adds a replacement row at the same step. |
| ruleId | String? @db.Uuid | No | null | FK ApprovalRule. The rule that produced the step. |
| approverType | ApproverType | Yes | none | Snapshot from the rule step. |
| approverId | String @db.Uuid | Yes | none | FK User. Resolved at submit time. |
| status | ApprovalStatus | Yes | PENDING | PENDING, APPROVED, REJECTED, SKIPPED, SKIPPED_BY_OVERRIDE, ESCALATED, CANCELLED. Only rows at the current step are actionable: PENDING and ESCALATED rows are both live (decision 7). SKIPPED_BY_OVERRIDE means a Super Admin executive override passed over the step (BR-179, BR-181). |
| decidedById | String? @db.Uuid | No | null | FK User. The actual decider, which is the delegate when delegated, or the Super Admin for an executive decision or override. Null on SKIPPED_BY_OVERRIDE rows. |
| delegationId | String? @db.Uuid | No | null | FK Delegation. |
| comment | String? @db.Text | No | null | Required when status is REJECTED. |
| skipReason | String? @db.VarChar(60) | No | null | Why a row was not decided. On SKIPPED rows: SELF_APPROVAL, FALLBACK, UNKNOWN_APPROVER or NOT_REQUIRED. On SKIPPED rows also SUPERSEDED (the other live row of the same step was decided first). On CANCELLED rows: SUBJECT_CANCELLED. |
| escalatedFromId | String? @db.Uuid | No | null | FK Approval. |
| amountSnapshot | Decimal(14,2)? | No | null | The amount that selected the rule. |
| activatedAt | DateTime? | No | null | When the step became current. Used for reminder and escalation timers. |
| remindedAt | DateTime? | No | null | |
| escalatedAt | DateTime? | No | null | |
| decidedAt | DateTime? | No | null | Required for APPROVED and REJECTED. |
| isExecutiveDecision | Boolean | Yes | false | True when a Super Admin (`approvals.decide.any`) decided a step assigned to someone else (BR-178). `approverId` keeps the assigned approver. |
| isOverride | Boolean | Yes | false | True on the single row that records an executive override: status APPROVED, `approverId` and `decidedById` are the Super Admin, `stepOrder` is one above the highest existing step. |
| overriddenById | String? @db.Uuid | No | null | FK User. The Super Admin who overrode. Set on the override row and on every SKIPPED_BY_OVERRIDE row. |
| overrideApprovalId | String? @db.Uuid | No | null | FK Approval. On a SKIPPED_BY_OVERRIDE row, the override row that skipped it. |
| overrideReason | String? @db.Text | No | null | Mandatory on the override row, 10 to 1,000 characters (BR-180). Skipped rows read it through `overrideApprovalId`. |

Unique key: (`subjectType`, `subjectId`, `stepOrder`, `attempt`). Approving updates the row with `WHERE status IN ('PENDING','ESCALATED')` and checks one row changed, which blocks a double click. When one live row of a step is decided, the other live row of the same step is set to SKIPPED with `skipReason` SUPERSEDED in the same statement. The fallback approver (Setting `approver.fallback`) must hold the approve code of every subject it can receive: `requests.approve`, `purchases.approve`, `disposals.approve` and `stock.approve` (decision 8; no separate decide code exists, the subject approve codes are used). An override updates every open step of the subject to SKIPPED_BY_OVERRIDE in one statement and inserts the override row (4.5.3). The nullable columns `overriddenById`, `overrideReason` and `overriddenAt` are also kept on the subject (Request below, and the same three columns on PurchaseRequest, Disposal and StockAdjustment) so that lists and history can show an override without joining Approval rows.

#### Delegation

A time-boxed handover of approval authority. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| delegatorId | String @db.Uuid | Yes | none | FK User. |
| delegateId | String @db.Uuid | Yes | none | FK User. Must differ from delegatorId. |
| startsAt | DateTime | Yes | none | |
| endsAt | DateTime | Yes | none | CHECK > startsAt. |
| reason | String? @db.VarChar(200) | No | null | |
| revokedAt | DateTime? | No | null | Ends the delegation early. |

The delegate acts only while `startsAt <= now < endsAt` and `revokedAt` is null. The audit log records both names.

#### MaintenanceTicket

A fault or preventive task against one asset.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as TKT-000123. Autoincrement, unique. |
| assetId | String @db.Uuid | Yes | none | FK Asset. |
| type | TicketType | Yes | CORRECTIVE | CORRECTIVE or PREVENTIVE. |
| status | TicketStatus | Yes | OPEN | OPEN, IN_PROGRESS, WAITING_VENDOR, RESOLVED, CLOSED, CANCELLED. |
| priority | Priority | Yes | MEDIUM | LOW, MEDIUM, HIGH, URGENT. |
| title | String @db.VarChar(150) | Yes | none | |
| issue | String @db.Text | Yes | none | Description of the problem. |
| reportedById | String @db.Uuid | Yes | none | FK User. |
| assigneeId | String? @db.Uuid | No | null | FK User. |
| vendorId | String? @db.Uuid | No | null | FK Vendor. Set when sent out. |
| warrantyClaim | Boolean | Yes | false | |
| warrantyClaimRef | String? @db.VarChar(80) | No | null | |
| diagnosis | String? @db.Text | No | null | |
| resolution | String? @db.Text | No | null | Required when moving to RESOLVED. |
| partsCost | Decimal(14,2) | Yes | 0 | CHECK >= 0. |
| labourCost | Decimal(14,2) | Yes | 0 | CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| downtimeHours | Decimal(8,2)? | No | null | |
| loanerAssetId | String? @db.Uuid | No | null | FK Asset. The loaner issued to the holder. |
| assetStatusBefore | AssetStatus | Yes | none | Status when the ticket opened. Used to restore the asset (to ASSIGNED or IN_STOCK). |
| recommendRetire | Boolean | Yes | false | Set at RESOLVED when total cost > 50% of book value or the asset is past useful life. While true and unanswered the asset stays IN_REPAIR (4.5.5). |
| retireDeclinedAt | DateTime? | No | null | Set when IT decides to keep the asset in service. `recommendRetire` is then cleared and the asset status is restored. |
| retireDeclinedById | String? @db.Uuid | No | null | FK User. |
| retireDeclinedReason | String? @db.VarChar(500) | No | null | Required with `retireDeclinedAt`. |
| scheduleId | String? @db.Uuid | No | null | FK MaintenanceSchedule. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| openedAt | DateTime | Yes | now() | |
| resolvedAt | DateTime? | No | null | |
| closedAt | DateTime? | No | null | |
| cancelReason | String? @db.VarChar(500) | No | null | Required when status is CANCELLED. |

Total cost is calculated as `partsCost + labourCost`. Auto-close and reopen windows come from Settings `ticket.autoCloseDays` (3) and `ticket.reopenDays` (7).

#### MaintenanceSchedule

A recurring preventive task for one asset or a whole category.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String? @db.Uuid | No | null | FK Asset. Exactly one of assetId and categoryId. |
| categoryId | String? @db.Uuid | No | null | FK Category. |
| title | String @db.VarChar(150) | Yes | none | |
| checklist | String? @db.Text | No | null | Steps the technician follows, copied to each preventive ticket. |
| intervalDays | Int | Yes | none | CHECK > 0. |
| nextDueDate | Date | Yes | none | |
| lastRunDate | Date? | No | null | |
| leadDays | Int | Yes | 3 | Ticket is raised this many days before the due date. |
| priority | Priority | Yes | LOW | |
| assigneeId | String? @db.Uuid | No | null | FK User. |
| vendorId | String? @db.Uuid | No | null | FK Vendor. |
| active | Boolean | Yes | true | |

#### PurchaseRequest

A request to buy items or extra license seats.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as PR-000123. Autoincrement, unique. |
| status | PurchaseRequestStatus | Yes | DRAFT | DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, ORDERED, PARTIALLY_RECEIVED, RECEIVED, SHORT_CLOSED, CANCELLED. SHORT_CLOSED is reached only through a PO short close (4.5.7). |
| requesterId | String @db.Uuid | Yes | none | FK User. |
| departmentId | String @db.Uuid | Yes | none | FK Department. Its head is the first approver. |
| vendorId | String? @db.Uuid | No | null | FK Vendor. Proposed vendor. |
| justification | String @db.Text | Yes | none | |
| subtotalEstimate | Decimal(14,2) | Yes | 0 | Sum of line amounts before sales tax. CHECK >= 0. |
| taxEstimate | Decimal(14,2) | Yes | 0 | Sum of line sales tax. CHECK >= 0. |
| totalEstimate | Decimal(14,2) | Yes | 0 | Gross total: `subtotalEstimate + taxEstimate`. CHECK >= 0 and equals the sum. The approval band is chosen on this gross amount. |
| selectedQuoteId | String? @db.Uuid | No | null | FK PurchaseQuote. The chosen quote. Required at submit when `totalEstimate` is at or above Setting `purchase.quotesRequiredAbove`, unless `quoteExceptionReason` is set. |
| quoteExceptionReason | String? @db.VarChar(500) | No | null | Why fewer than 3 quotes were attached (sole supplier, urgent). Approvers see it. Shown in report R36. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| isItOrSoftware | Boolean | Yes | false | Derived from line categories at submit. Triggers the additive CTO rule. |
| sourceStockLevelId | String? @db.Uuid | No | null | FK StockLevel. Set by the one-click reorder. |
| requestId | String? @db.Uuid | No | null | FK Request. |
| submittedAt | DateTime? | No | null | |
| decidedAt | DateTime? | No | null | |
| rejectionReason | String? @db.Text | No | null | |
| version | Int | Yes | 1 | Optimistic lock. |

#### PurchaseRequestLine

One line of a purchase request.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| purchaseRequestId | String @db.Uuid | Yes | none | FK PurchaseRequest. |
| itemModelId | String? @db.Uuid | No | null | FK ItemModel. |
| softwareLicenseId | String? @db.Uuid | No | null | FK SoftwareLicense. Extra seats. |
| description | String @db.VarChar(200) | Yes | none | |
| quantity | Decimal(12,3) | Yes | none | CHECK > 0. |
| estimatedUnitCost | Decimal(14,2) | Yes | none | CHECK >= 0. |
| taxRate | Decimal(5,2) | Yes | 0 | Sales tax percent, 0 to 100. Defaults from Setting `tax.defaultSalesTaxPercent`. |

Line amount is `quantity * estimatedUnitCost`, line tax is `amount * taxRate / 100`, line total is their sum. PurchaseRequest and PurchaseOrder totals show net, sales tax and gross, and approval bands use gross.

#### PurchaseQuote

One vendor quotation attached to a purchase request. At most 3 per request, so the common "three quotes above a limit" rule can be shown. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| purchaseRequestId | String @db.Uuid | Yes | none | FK PurchaseRequest. The request must be DRAFT. |
| vendorId | String @db.Uuid | Yes | none | FK Vendor. |
| quoteRef | String @db.VarChar(60) | Yes | none | The vendor's quotation number. |
| quoteDate | Date | Yes | none | |
| validUntil | Date? | No | null | |
| amount | Decimal(14,2) | Yes | none | Gross quoted total. CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| attachmentId | String? @db.Uuid | No | null | FK Attachment (kind QUOTE). The quote document. Required unless `quoteExceptionReason` is set on the request. |
| isSelected | Boolean | Yes | false | At most one selected quote per request, by partial unique index. Mirrored in `PurchaseRequest.selectedQuoteId`. |
| note | String? @db.VarChar(500) | No | null | |

Unique key: (`purchaseRequestId`, `vendorId`, `quoteRef`). A trigger refuses a fourth quote for one request (4.6.10).

#### PurchaseOrder

An order issued to a vendor against an approved purchase request.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as PO-000123. Autoincrement, unique. |
| purchaseRequestId | String @db.Uuid | Yes | none | FK PurchaseRequest. The service refuses unless the request is APPROVED (AC-20). |
| vendorId | String @db.Uuid | Yes | none | FK Vendor. |
| status | PurchaseOrderStatus | Yes | DRAFT | DRAFT, ISSUED, PARTIALLY_RECEIVED, RECEIVED, SHORT_CLOSED, CANCELLED. SHORT_CLOSED means the vendor will not deliver the rest and the PO was closed on purpose (4.5.7). |
| issuedById | String? @db.Uuid | No | null | FK User. Set on ISSUED. |
| issuedAt | DateTime? | No | null | |
| expectedDelivery | Date? | No | null | |
| subtotal | Decimal(14,2) | Yes | 0 | Net before sales tax. CHECK >= 0. |
| taxAmount | Decimal(14,2) | Yes | 0 | Sales tax. CHECK >= 0. |
| total | Decimal(14,2) | Yes | 0 | Gross. CHECK >= 0 and equals subtotal + taxAmount. |
| withholdingTaxRate | Decimal(5,2) | Yes | 0 | Percent withheld from the vendor payment. Defaults from `Vendor.withholdingRate`. 0 to 100. |
| withholdingTaxAmount | Decimal(14,2) | Yes | 0 | Expected amount withheld, calculated on the net subtotal. CHECK >= 0. |
| netPayable | Decimal(14,2) | Yes | 0 | `total - withholdingTaxAmount`. CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| paymentTerms | String? @db.VarChar(100) | No | null | |
| closedShortAt | DateTime? | No | null | When the PO was closed short. |
| closedShortById | String? @db.Uuid | No | null | FK User. |
| closedShortReason | String? @db.VarChar(1000) | No | null | Required with `closedShortAt`, 10 to 1,000 characters. |
| closedShortValue | Decimal(14,2)? | No | null | Value of the quantity abandoned. When it is above Setting `purchase.shortCloseApprovalAmount` an approval (subject PO_SHORT_CLOSE, Finance head) is needed before the status changes. |
| version | Int | Yes | 1 | Optimistic lock (If-Match). |
| notes | String? @db.Text | No | null | |

#### PurchaseOrderLine

One ordered line and its running received quantity.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| purchaseOrderId | String @db.Uuid | Yes | none | FK PurchaseOrder. |
| purchaseRequestLineId | String @db.Uuid | Yes | none | FK PurchaseRequestLine. |
| itemModelId | String? @db.Uuid | No | null | FK ItemModel. |
| softwareLicenseId | String? @db.Uuid | No | null | FK SoftwareLicense. |
| description | String @db.VarChar(200) | Yes | none | |
| quantityOrdered | Decimal(12,3) | Yes | none | CHECK > 0. |
| quantityReceived | Decimal(12,3) | Yes | 0 | Cumulative accepted quantity from goods receipts, reduced again when a receipt is reversed. CHECK >= 0 and <= quantityOrdered (AC-19). |
| quantityShortClosed | Decimal(12,3) | Yes | 0 | Quantity abandoned by a short close. CHECK >= 0 and `quantityReceived + quantityShortClosed <= quantityOrdered`. |
| unitPrice | Decimal(14,2) | Yes | none | CHECK >= 0. |
| taxRate | Decimal(5,2) | Yes | 0 | |

#### GoodsReceipt

A delivery event against a purchase order. Creates assets and stock in one transaction.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as GR-000123. Autoincrement, unique. |
| purchaseOrderId | String @db.Uuid | Yes | none | FK PurchaseOrder. |
| receivedById | String @db.Uuid | Yes | none | FK User. |
| receivedAt | DateTime | Yes | now() | |
| stockLocationId | String? @db.Uuid | No | null | FK StockLocation. Where consumables are added. Required if any consumable line exists. |
| invoiceRef | String? @db.VarChar(60) | No | null | Copied to created assets. |
| invoiceDate | Date? | No | null | |
| invoiceSubtotal | Decimal(14,2)? | No | null | Net amount on the vendor invoice. CHECK >= 0. |
| invoiceTaxAmount | Decimal(14,2)? | No | null | Sales tax on the invoice. CHECK >= 0. |
| withholdingTaxAmount | Decimal(14,2) | Yes | 0 | Withholding tax deducted from payment for this receipt. Optional, recorded by Finance. CHECK >= 0. |
| status | GoodsReceiptStatus | Yes | POSTED | POSTED or REVERSED. New enum. |
| reversedAt | DateTime? | No | null | When the receipt was reversed. |
| reversedById | String? @db.Uuid | No | null | FK User. Needs `purchases.receive`. |
| reversalReason | String? @db.VarChar(500) | No | null | Required with `reversedAt`. |
| flaggedForReview | Boolean | Yes | false | True when a quantity above the order was refused or a mismatch needs review (AC-19). |
| note | String? @db.Text | No | null | |

A receipt can be reversed only while none of the assets it created has an Assignment, Loan, ticket or Disposal, and while stock it added has not been issued. The reversal, in one transaction, sets `status` REVERSED, writes opposite ADJUST movements (reason RECEIPT_ERROR) linked to the original RECEIVE rows, returns the created assets to ORDERED, removes unassigned license seats the receipt added, reduces `PurchaseOrderLine.quantityReceived` and recomputes the PO and PurchaseRequest status. A blocked reversal returns 409 `RECEIPT_IN_USE`.

#### GoodsReceiptLine

One received line. Asset lines list one serial per unit.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| goodsReceiptId | String @db.Uuid | Yes | none | FK GoodsReceipt. |
| purchaseOrderLineId | String @db.Uuid | Yes | none | FK PurchaseOrderLine. |
| quantityReceived | Decimal(12,3) | Yes | none | CHECK > 0. Accepted quantity. The sum across receipts must not exceed `quantityOrdered` (enforced on PurchaseOrderLine, 4.6.7). |
| quantityRejected | Decimal(12,3) | Yes | 0 | CHECK >= 0. Damaged or wrong goods, not added to stock. A value above 0 creates a VendorReturn in the same transaction. |
| rejectionReason | String? @db.VarChar(300) | No | null | Required when `quantityRejected` > 0. |
| unitCost | Decimal(14,2) | Yes | none | CHECK >= 0. Copied to assets and RECEIVE movements. |
| warrantyEnd | Date? | No | null | Copied to created assets. |
| serials | Json | Yes | `[]` | Array of serial strings, length 0 or equal to the whole-number `quantityReceived`. |
| locationId | String? @db.Uuid | No | null | FK Location. Initial location of created assets. |
| note | String? @db.Text | No | null | |

#### VendorReturn

Goods sent back to a vendor because they were rejected at receipt. It tracks the return and the debit note. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| number | Int | Yes | generated | Shown as VR-000123. Autoincrement, unique. |
| goodsReceiptLineId | String @db.Uuid | Yes | none | FK GoodsReceiptLine. |
| vendorId | String @db.Uuid | Yes | none | FK Vendor. Copied from the PO. |
| quantity | Decimal(12,3) | Yes | none | CHECK > 0. The sum of returns for a line must not exceed its `quantityRejected` (service check). |
| reason | String @db.VarChar(300) | Yes | none | Copied from `rejectionReason`. |
| status | VendorReturnStatus | Yes | OPEN | OPEN (goods still here), SENT (handed back), CREDITED (credit or debit note received), REPLACED (vendor sent replacement goods), CLOSED (closed without credit, or cancelled when the receipt was reversed). New enum. |
| debitNoteRef | String? @db.VarChar(60) | No | null | The vendor's credit note or our debit note number. Required for CREDITED. |
| creditAmount | Decimal(14,2)? | No | null | Amount credited. CHECK >= 0. Required for CREDITED. |
| debitNoteAttachmentId | String? @db.Uuid | No | null | FK Attachment. |
| createdById | String @db.Uuid | Yes | none | FK User. |
| sentAt | DateTime? | No | null | |
| creditedAt | DateTime? | No | null | |
| note | String? @db.Text | No | null | |

Idx: `(status) WHERE status IN ('OPEN','SENT')`. Open returns are listed on the purchasing screen and raise a VENDOR_RETURN_OPEN reminder.

#### Disposal

The record that removes an asset from the register. One per disposed asset, kept forever.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| assetId | String @db.Uuid | Yes | none | FK Asset. At most one row whose status is not REJECTED, by partial unique index. |
| status | DisposalStatus | Yes | PROPOSED | PROPOSED, APPROVED, REJECTED, COMPLETED. A Disposal of method WRITE_OFF is created in PROPOSED at the loss report (with its approval chain, subject WRITE_OFF). Every other method is created at the disposal proposal (approval chain with subject DISPOSAL). If a LOST asset is found, the pending write-off is set to REJECTED with the reason "asset found". |
| method | DisposalMethod | Yes | none | RESALE, DONATION, SCRAP or WRITE_OFF. |
| reason | String @db.Text | Yes | none | End of life, beyond repair, obsolete, lost and so on. |
| proposedById | String @db.Uuid | Yes | none | FK User. |
| approvedById | String? @db.Uuid | No | null | FK User. The Finance head or delegate who gave the last approval. For method WRITE_OFF the line manager approves first (step 1) and the Finance head second (step 2), for any value (decision 3). |
| policeReportRef | String? @db.VarChar(60) | No | null | Required for a write-off of a stolen asset. |
| approvedAt | DateTime? | No | null | |
| rejectionReason | String? @db.Text | No | null | |
| dataWipeMethod | DataWipeMethod | Yes | NOT_APPLICABLE | CLEAR, PURGE, DESTROY, NOT_APPLICABLE. Cannot be NOT_APPLICABLE when the category has `requiresDataWipe`. |
| wipeDoneById | String? @db.Uuid | No | null | FK User. Required to complete when a wipe applies. |
| wipeDoneAt | DateTime? | No | null | |
| counterparty | String? @db.VarChar(150) | No | null | Buyer, charity or e-waste dealer. |
| proceeds | Decimal(14,2) | Yes | 0 | CHECK >= 0. |
| currency | String @db.Char(3) | Yes | "PKR" | |
| bookValueAtDisposal | Decimal(14,2)? | No | null | Calculated and frozen at completion. |
| certificateAttachmentId | String? @db.Uuid | No | null | FK Attachment. Receipt or e-waste certificate. |
| completedAt | DateTime? | No | null | |

#### EmployeeEvent

A joiner, leaver or mover event with an effective date. HR creates it.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| type | EmployeeEventType | Yes | none | JOINER, LEAVER, MOVER. |
| status | EmployeeEventStatus | Yes | PLANNED | PLANNED, IN_PROGRESS, COMPLETED, CANCELLED. New enum. |
| userId | String @db.Uuid | Yes | none | FK User. |
| effectiveDate | Date | Yes | none | Start date, last working day, or move date. |
| createdById | String? @db.Uuid | No | null | FK User, an HR user. Null when the `contract-expiry` job opened a LEAVER event because `User.contractEndsAt` arrived. |
| fromDepartmentId | String? @db.Uuid | No | null | FK Department. MOVER. |
| toDepartmentId | String? @db.Uuid | No | null | FK Department. JOINER and MOVER. |
| fromManagerId | String? @db.Uuid | No | null | FK User. |
| toManagerId | String? @db.Uuid | No | null | FK User. |
| fromFloorLocationId | String? @db.Uuid | No | null | FK Location (FLOOR). MOVER. |
| toFloorLocationId | String? @db.Uuid | No | null | FK Location (FLOOR). Required for JOINER; optional for MOVER. |
| toDeskLocationId | String? @db.Uuid | No | null | FK Location (DESK). Optional, independent of the floor. |
| kitId | String? @db.Uuid | No | null | FK Kit. Resolved from the department if not chosen. |
| itSignedById | String? @db.Uuid | No | null | FK User. LEAVER clearance sign-off. |
| itSignedAt | DateTime? | No | null | |
| adminSignedById | String? @db.Uuid | No | null | FK User. |
| adminSignedAt | DateTime? | No | null | |
| appliedAt | DateTime? | No | null | When the effective-date job applied the change. |
| completedAt | DateTime? | No | null | |
| note | String? @db.Text | No | null | |

One non-cancelled LEAVER event per user, by partial unique index. A LEAVER event cannot be COMPLETED while a ClearanceLine is open or a LeaverReassignment is OPEN.

#### ClearanceLine

One item on a leaver clearance or mover review checklist.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| employeeEventId | String @db.Uuid | Yes | none | FK EmployeeEvent. |
| kind | ClearanceLineKind | Yes | none | ASSET, LICENSE_SEAT, LOAN. New enum. |
| assetId | String? @db.Uuid | No | null | FK Asset. |
| licenseSeatId | String? @db.Uuid | No | null | FK LicenseSeat. |
| loanId | String? @db.Uuid | No | null | FK Loan. |
| status | ReturnLineStatus | Yes | OPEN | |
| closedById | String? @db.Uuid | No | null | FK User. |
| closedAt | DateTime? | No | null | |
| note | String? @db.Text | No | null | Required for MISSING, WAIVED and ESCALATED_HR. |

Exactly one reference is set, matching `kind`. A seat line closes only when the seat has `accessRemovedAt` set.

#### LeaverReassignment

One thing a leaving person owns or leads that must move to someone else before the user can become INACTIVE. It is a checklist next to ClearanceLine, created when a LEAVER event is created. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| employeeEventId | String @db.Uuid | Yes | none | FK EmployeeEvent (type LEAVER). |
| kind | ReassignmentKind | Yes | none | DIRECT_REPORT_MANAGER (a direct report needs a new `managerId`), DEPARTMENT_HEAD (`Department.headId`), TICKET_ASSIGNEE (open MaintenanceTicket), LICENSE_OWNER (`SoftwareLicense.ownerId`), STOCK_CONTACT (`StockLocation.responsiblePersonId`), APPROVAL_STEP (a pending Approval, moved by BR-013/BR-014), OPEN_REQUEST (a request raised by the leaver, cancelled), RESERVATION (a LoanReservation, cancelled). New enum. |
| entityType | String @db.VarChar(40) | Yes | none | The record concerned, for example User, Department, MaintenanceTicket. |
| entityId | String @db.Uuid | Yes | none | Polymorphic. No foreign key. |
| fromUserId | String @db.Uuid | Yes | none | FK User. The leaver. |
| toUserId | String? @db.Uuid | No | null | FK User. The new owner. Required for the move kinds when DONE, null for OPEN_REQUEST and RESERVATION. Must be active and not the leaver. |
| status | ReassignmentStatus | Yes | OPEN | OPEN, DONE, NOT_NEEDED. New enum. NOT_NEEDED needs a note. |
| doneById | String? @db.Uuid | No | null | FK User. HR or the person with the matching permission. |
| doneAt | DateTime? | No | null | |
| note | String? @db.VarChar(500) | No | null | |

Unique key: (`employeeEventId`, `kind`, `entityType`, `entityId`). Marking a line DONE performs the change on the target record in the same transaction (for example `User.managerId`) and writes the audit rows. The user cannot become INACTIVE while any line is OPEN.

#### Attachment

A file stored outside the web root and linked to any record.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| ownerType | String @db.VarChar(40) | Yes | none | One of a typed registry: Asset, SoftwareLicense, Vendor, Request, PurchaseRequest, PurchaseQuote, PurchaseOrder, GoodsReceipt, VendorReturn, MaintenanceTicket, Disposal, StockAdjustment, ImportBatch. The API names them in upper case (for example PURCHASE_ORDER; LICENSE and TICKET stand for SoftwareLicense and MaintenanceTicket). The parent's scope check runs on upload and on download. |
| kind | AttachmentKind | Yes | OTHER | INVOICE, QUOTE, CERTIFICATE, CONTRACT, PHOTO, PROOF, OTHER. New enum. INVOICE, QUOTE and CERTIFICATE can be read only with `assets.cost.read`, `reports.finance` or `purchases.read` for purchase records (R-16). |
| ownerId | String @db.Uuid | Yes | none | Polymorphic. No foreign key. |
| fileName | String @db.VarChar(255) | Yes | none | Original name. Returned only in the download header. The file is stored under `storageKey`. |
| mimeType | String @db.VarChar(100) | Yes | none | One of application/pdf, image/png, image/jpeg, image/webp, checked by content (file signature), not by extension. CSV and XLSX are not attachments (R-17). Import CSV files are kept only as ImportBatch sources and are never served back. |
| sizeBytes | Int | Yes | none | CHECK between 1 and 10485760 (10 MB). |
| storageKey | String @db.VarChar(120) | Yes | none | Unique. Random name on the storage volume. |
| sha256 | String @db.Char(64) | Yes | none | |
| uploadedById | String @db.Uuid | Yes | none | FK User. |

At most Setting `attach.maxPerOwner` (20) attachments per owner. When `ATTACH_SCAN=on` a virus scan hook runs before the row is committed.

#### Notification

An in-app alert for one user. This is the inbox behind the bell. Email is sent only when mail is configured (`MAIL_DRIVER`); the inbox always works.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| userId | String @db.Uuid | Yes | none | FK User. |
| type | NotificationType | Yes | none | See 4.4. |
| title | String @db.VarChar(150) | Yes | none | |
| message | String @db.VarChar(500) | Yes | none | |
| link | String? @db.VarChar(255) | No | null | Relative web path. |
| entityType | String? @db.VarChar(40) | No | null | |
| entityId | String? @db.Uuid | No | null | |
| dedupeKey | String @db.VarChar(160) | Yes | none | Made from type, entity and date, for example `LOW_STOCK:<id>:2026-12-17`. Unique per user so a re-run job never duplicates. |
| seenAt | DateTime? | No | null | Set when the bell list was opened and the item was shown. Clears the unread badge count only. |
| readAt | DateTime? | No | null | Set when the user opens the item or marks it read. Cleared by "mark unread". Drives the unread filter and retention. |
| dismissedAt | DateTime? | No | null | Set when the user removes it from the inbox. A dismissed row is hidden but kept until retention deletes it. |
| emailedAt | DateTime? | No | null | Set when an email copy was sent. Null when mail is off. |

Unique key: (`userId`, `dedupeKey`). Inserts use `ON CONFLICT DO NOTHING`. Idx for the inbox: `(userId, createdAt DESC) WHERE dismissed_at IS NULL`.

#### AuditLog

Append-only, hash-chained record of every change, refused attempt and sensitive read. Written by AuditService inside the same transaction as the change (denied attempts in their own transaction). A trigger blocks UPDATE and DELETE. Rows answer who did what, when, why and from where.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| sequence | BigInt | Yes | none | Unique, strictly increasing, no gaps. Taken from the dedicated counter `audit_chain_head.last_sequence` plus 1 under the chain lock (4.6.11). Defines chain order. The API returns it as a string. |
| createdAt | DateTime @db.Timestamptz(3) | Yes | none (no default) | The event time, generated by the application (AuditService) in UTC with millisecond precision and passed in the INSERT. The column has millisecond precision so the stored value equals the hashed value exactly. Never sent by an API client. There is no `updatedAt` (decision 10). |
| actorType | AuditActorType | Yes | USER | USER, SYSTEM_JOB or IMPORT. |
| actorId | String? @db.Uuid | No | null | FK User. Null for SYSTEM_JOB and IMPORT. Always taken from the verified token. |
| actorName | String @db.VarChar(120) | Yes | none | Snapshot, so history survives anonymisation decisions. For leavers it is replaced by the anonymisation job through a privileged path (4.8). Not part of the row hash. |
| jobName | String? @db.VarChar(60) | No | null | Job key (for example `low-stock`) for SYSTEM_JOB, or the import source (for example `seed`, `csv-assets`) for IMPORT. Required when `actorType` is not USER. |
| onBehalfOfId | String? @db.Uuid | No | null | FK User. Set when a delegate acted for an approver, or when a walk-up request was raised for someone else. |
| sessionId | String? @db.VarChar(64) | No | null | The refresh token family id of the login. Null for jobs and imports. |
| correlationId | String @db.Uuid | Yes | generated | One id per business action. All rows of the action share it. |
| action | String @db.VarChar(60) | Yes | none | Dotted verb from the catalogue in 3.14.1, for example asset.assign, approval.approve, setting.update, stock.issue.denied. |
| outcome | AuditOutcome | Yes | SUCCESS | SUCCESS, or DENIED for refused attempts (action ends in `.denied`). |
| entityType | String @db.VarChar(40) | Yes | none | |
| entityId | String? @db.Uuid | No | null | |
| reason | String? @db.Text | No | null | Why. The API requires it for the actions marked "Reason required" in 3.14.1 (10 to 1,000 characters). |
| before | Json? | No | null | State before. Passwords, hashes and tokens are removed. Personal data is kept out: user snapshots hold ids and `employeeCode`, with name masked to initials, email to `a***@domain` and phone dropped (R-20), so anonymisation never needs to edit hashed columns. |
| after | Json? | No | null | State after, masked the same way. For DENIED rows it holds `errorCode` and the refused input without secrets. |
| ip | String? @db.Inet | No | null | From the trusted proxy header. |
| userAgent | String? @db.VarChar(255) | No | null | |
| requestId | String? @db.VarChar(64) | No | null | Correlation id from the request log. One request can hold one correlation id, one action can span several requests only for jobs. |
| prevHash | String @db.Char(64) | Yes | none | `rowHash` of the previous row. 64 zeros for the first row. |
| rowHash | String @db.Char(64) | Yes | none | Keyed hash (HMAC-SHA-256, key `AUDIT_HMAC_KEY` held outside the database) of `prevHash` plus the canonical row content, computed over the exact values stored (4.6.11). |

Indexes: `(actor_id, created_at DESC)`, `(entity_type, entity_id, created_at DESC)`, `(correlation_id)`, `(action, created_at DESC)`, unique `(sequence)`, and BRIN `(created_at)`.

#### PendingAdminChange

A sensitive administrative change that waits for a second person: a grant or removal of the SYSTEM_ADMIN or SUPER_ADMIN role, an admin password reset of an admin account, a change of an `approver.*` setting, or a change of an approval rule (FR-AUD-026, BR-186). Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| targetUserId | String @db.Uuid | Yes | none | FK User whose role would change. |
| changeType | PendingChangeType | Yes | ROLE | ROLE (grant or remove SYSTEM_ADMIN or SUPER_ADMIN), PASSWORD_RESET (admin reset of an admin account), SETTING (change of an `approver.*` setting), APPROVAL_RULE (create, edit or archive an approval rule). New enum. |
| roleCode | String? @db.VarChar(40) | No | null | SYSTEM_ADMIN or SUPER_ADMIN. Required when `changeType` is ROLE, null otherwise. |
| change | String? @db.VarChar(20) | No | null | GRANT or REVOKE of the role in `roleCode`. Required when `changeType` is ROLE. |
| payload | Json? | No | null | The change to apply on confirmation for SETTING and APPROVAL_RULE (key and new value, or the rule body) and the target for PASSWORD_RESET. Secrets are never stored. A PASSWORD_RESET result is delivered only by email. |
| reason | String @db.Text | Yes | none | Why. 10 to 1,000 characters. |
| requestedById | String @db.Uuid | Yes | none | FK User. |
| status | PendingChangeStatus | Yes | PENDING | PENDING, CONFIRMED, REJECTED, EXPIRED. |
| decidedById | String? @db.Uuid | No | null | FK User. CHECK: different from `requestedById`. Must be an active holder of SUPER_ADMIN or SYSTEM_ADMIN. A SUPER_ADMIN change can be requested only by a holder of `superadmin.manage`. |
| decidedAt | DateTime? | No | null | |
| expiresAt | DateTime | Yes | now() + 48 hours | The job `admin-change-expiry` expires it. |

#### JobRun

One execution of a scheduled or manually triggered job. Written by the job runner at start and updated at the end. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| jobName | String @db.VarChar(60) | Yes | none | Job key from section 5.4, for example `low-stock`. |
| startedAt | DateTime | Yes | now() | |
| finishedAt | DateTime? | No | null | Null while RUNNING. |
| status | JobRunStatus | Yes | RUNNING | RUNNING, SUCCESS, FAILED, SKIPPED (another instance held the advisory lock). New enum. |
| itemsProcessed | Int | Yes | 0 | Records examined. |
| itemsCreated | Int | Yes | 0 | Notifications or rows created. |
| itemsSkipped | Int | Yes | 0 | Records skipped because already done (idempotency). |
| error | String? @db.Text | No | null | First error message and record id. One failing record does not stop the job (FR-NTF-015). |
| triggeredBy | JobTrigger | Yes | SCHEDULE | SCHEDULE or MANUAL. New enum. |
| triggeredById | String? @db.Uuid | No | null | FK User. Set for MANUAL runs. |
| asOf | Date? | No | null | The `asOf` date passed for time travel. Accepted only when `NODE_ENV` is development, test or demo, and never for destructive jobs (`anonymise-leavers`, `notification-purge`, `token-cleanup`, `audit-purge`, `loan-ladder`) (R-21). |
| details | Json? | No | null | Small result payload. `backup-check` stores the last backup timestamp and free disk space for uploads here, which feed the admin status page. |

Idx: `(jobName, startedAt DESC)`. Kept 12 months (Setting `retention.jobRunMonths`).

#### Setting

A key and JSON value that holds a policy, threshold or named approver. Optionally overridden per category. Master data: no, but every change is audited.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| key | String @db.VarChar(80) | Yes | none | Dotted key, for example `asset.threshold`, `approver.cto`, `loan.periodWorkingDays`. |
| categoryId | String? @db.Uuid | No | null | FK Category. Null is the company-wide default. |
| value | Json | Yes | none | Validated against the key's schema in code. |
| valueType | String @db.VarChar(20) | Yes | none | number, money, boolean, string, userId, json. |
| group | String @db.VarChar(40) | Yes | none | Settings screen section. |
| description | String? @db.VarChar(250) | No | null | |
| updatedById | String? @db.Uuid | No | null | FK User. |

Unique keys: `key` where `categoryId` is null, and (`key`, `categoryId`) where it is not null (two partial unique indexes).

**Setting keys.** Every key the application reads. Type is the `valueType`. All keys can also be overridden per category through `categoryId` where that makes sense (for example `asset.threshold`, `loan.periodWorkingDays`, `alert.warrantyDays`). "Public" keys are returned by `GET /api/v1/settings/public`. Services read these keys and never hold the numbers as constants (NFR-MNT-10).

| Key | Type | Default | Description | Public |
| --- | --- | --- | --- | --- |
| `approver.financeHead` | userId | demo Finance head | Finance head approver position (POSITION FINANCE_HEAD). | No |
| `approver.cto` | userId | demo CTO | CTO approver position. | No |
| `approver.ceo` | userId | demo CEO | CEO approver position. | No |
| `approver.fallback` | userId | demo Finance head | Fallback approver when no rule matches or an approver is unavailable (BR-013). Must hold `requests.approve`, `purchases.approve`, `disposals.approve` and `stock.approve`. | No |
| `asset.threshold` | money | 10000 | Value above which an item is an asset, or it has a serial (BR-109). PKR. | Yes |
| `approval.reminderDays` | number | 2 | Working days before the first approval reminder (BR-011). | No |
| `approval.escalationDays` | number | 4 | Working days before escalation (BR-012). | No |
| `approval.rejectMinChars` | number | 10 | Minimum length of a rejection reason (BR-016). Equal to `audit.reasonMinLength` by default. | No |
| `delegation.maxDays` | number | 90 | Longest delegation window in days. | No |
| `urgent.maxValue` | money | 50000 | Urgent requests under this value may be fulfilled before approval (BR-025). PKR. | No |
| `urgent.flagCount` | number | 3 | Urgent requests in the window above which a requester is highlighted (BR-028). | No |
| `urgent.flagDays` | number | 30 | Window in days for `urgent.flagCount`. | No |
| `loan.periodWorkingDays` | number | 5 | Loan period in working days (BR-030). | Yes |
| `loan.maxExtensions` | number | 1 | Extensions allowed per loan (BR-031). | No |
| `loan.extensionWorkingDays` | number | 5 | Length of one extension in working days. | No |
| `loan.overdueLadder` | json | [1,3,7,14] | Overdue working days (via `calendar.*`) that trigger borrower, manager, Admin and lost-review actions (BR-037 to BR-040). | No |
| `loan.holdWorkingDays` | number | 2 | Days a returned pool asset is held for the first person in the queue (BR-033). | No |
| `loan.maxActivePerUser` | number | 1 | Active loans one person may hold (BR-035). | No |
| `loan.ackReminderDays` | number | 2 | Working days before a handover acknowledgement reminder (BR-044, BR-048). | No |
| `stock.adjustApprovalAmount` | money | 5000 | Adjustment value above which approval is needed (BR-086). PKR. | No |
| `stock.adjustApprovalPercent` | number | 10 | Adjustment percent of stock above which approval is needed. | No |
| `stock.expiryAlertDays` | number | 30 | Days before expiry that expiring stock is listed (BR-094). | No |
| `alert.warrantyDays` | number | 30 | Days before warranty end for the alert (BR-116). | No |
| `alert.renewalDays` | json | [30,7] | Days before renewal for license alerts (BR-104). | No |
| `license.renewalApprovalAmount` | money | 500000 | Annual license cost, converted to PKR, at or above which a renewal needs the Finance head (FR-LIC-016). | No |
| `license.reclaimDays` | number | 60 | Days without use after which a seat is listed as a reclaim candidate. | No |
| `license.reclaimNoticeDays` | number | 7 | Days the holder has to answer a reclaim notice before IT gets a revoke task. | No |
| `repair.replaceRatio` | number | 0.5 | Repair cost to book value ratio above which retirement is recommended. | No |
| `loss.reportHours` | number | 24 | Hours within which a loss or damage report is on time (BR-074). | No |
| `loss.hrReviewCount` | number | 2 | Losses by one employee in the window that go to HR review (BR-078). | No |
| `loss.hrReviewMonths` | number | 12 | Window in months for `loss.hrReviewCount`. | No |
| `clearance.reminderDaysBefore` | number | 5 | Working days before the last working day for the first clearance alert (BR-063). | No |
| `clearance.signoffRoles` | json | ["IT_ASSET_MANAGER","ADMIN_STORE"] | Roles that sign off clearance (BR-058). | No |
| `retention.auditYears` | number | 7 | Years the audit log is kept (BR-154). | No |
| `security.twoPersonAdminChange` | boolean | true | A change to the SYSTEM_ADMIN or SUPER_ADMIN role needs a second, different person to confirm (BR-165, BR-186). | No |
| `audit.reasonMinLength` | number | 10 | Minimum characters of a mandatory reason (BR-163). | No |
| `audit.breakResponseWorkingDays` | number | 1 | Working days to explain a broken audit chain (BR-174). | No |
| `retention.leaverAnonymiseYears` | number | 3 | Years after the last working day before anonymisation (BR-152). | No |
| `retention.notificationReadDays` | number | 180 | Days after reading before a notification is deleted. Unread ones go after 365 days. | No |
| `retention.jobRunMonths` | number | 12 | Months a JobRun row is kept. | No |
| `fx.usdToPkr` | number | 280 | Default USD to PKR rate offered on new USD licenses (BR-106). | No |
| `calendar.weekend` | json | ["SAT","SUN"] | Non-working weekdays. | Yes |
| `calendar.holidays` | json | [] | List of holiday dates (YYYY-MM-DD) excluded from working days. | Yes |
| `kit.default` | string | standard kit id | Id of the kit used when a joiner has no department or role kit (FR-CFG-021). | No |
| `tag.format` | string | OFT-{PREFIX}-{SEQ5} | Asset tag pattern (BR-111). The prefix is per category. | No |
| `depreciation.halfMonthCutoffDay` | number | 15 | In-service day of month on or before which that month counts as month 1 (BR-120). | No |
| `po.priceTolerancePercent` | number | 5 | Allowed PO total over the approved total before re-approval (FR-PUR-008). | No |
| `report.exportMaxRows` | number | 50000 | Largest CSV export in rows. | No |
| `security.loginMaxPerEmail` | number | 5 | Login attempts per 15 minutes per email (NFR-SEC-06). | No |
| `security.loginMaxPerIp` | number | 20 | Login attempts per 15 minutes per IP. | No |
| `security.lockoutFailures` | number | 10 | Failed logins in 30 minutes that lock the account. | No |
| `security.lockoutMinutes` | number | 15 | Length of the lockout. | No |
| `security.resetTokenMinutes` | number | 30 | Life of a password reset link (NFR-SEC-09). | No |
| `session.idleMinutes` | number | 30 | Idle time before re-login. Refresh is refused when the session is idle longer than this (NFR-SEC-27). | Yes |
| `api.rateLimitPerMinute` | number | 300 | Requests per minute per user on all other routes. | No |
| `security.tempPasswordHours` | number | 72 | Life of a generated temporary password. | No |
| `auth.refreshGraceSeconds` | number | 10 | Window in which a second use of the just-rotated refresh token returns the same new pair. | No |
| `assignment.voidWindowHours` | number | 24 | Hours after which an acknowledged assignment can no longer be voided. | No |
| `stock.reverseWindowDays` | number | 30 | Days within which a stock movement can be reversed. | No |
| `ticket.autoCloseDays` | number | 3 | Days after RESOLVED before a ticket closes by itself. | No |
| `ticket.reopenDays` | number | 7 | Days after RESOLVED or CLOSED within which a ticket can be reopened. | No |
| `purchase.quotesRequiredAbove` | money | 100000 | Gross purchase total at or above which 3 quotes (or a waiver reason) are required. PKR. | No |
| `purchase.shortCloseApprovalAmount` | money | 50000 | Value of unreceived goods above which closing a PO short needs the Finance head. PKR. | No |
| `tax.defaultSalesTaxPercent` | number | 18 | Sales tax percent offered on new purchase lines. | No |
| `contract.alertDays` | number | 14 | Days before `contractEndsAt` that HR is alerted. | No |
| `import.maxRows` | number | 5000 | Largest CSV import in rows. | No |
| `import.retentionDays` | number | 14 | Days a dry-run batch, its error rows and an undelivered credentials file are kept. | No |
| `import.dryRunExpiryHours` | number | 24 | Hours a validated dry run can still be applied. | No |
| `attach.maxPerOwner` | number | 20 | Attachments per owner record. | No |
| `ntf.showBanner` | boolean | true | Show the overdue-approvals banner on dashboards. | No |
| `retention.notificationUnreadDays` | number | 365 | Days after creation that a notification that was never read is purged. | No |
| `ui.locale` | string | en | Interface language. Only `en` is accepted in version 1 (NFR-LOC-01). | No |


#### TagSequence

One counter per tag prefix. Used to issue asset tags without gaps or duplicates.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| prefix | String @db.VarChar(6) | Yes | none | Unique. Equals `Category.tagPrefix`. |
| nextValue | BigInt | Yes | 1 | The next number to issue. CHECK >= 1. Returned as a string by the API serialiser. |

#### ImportBatch

One CSV import run: a dry run, or the apply that follows a clean dry run. Used for users, vendors, locations, licenses, opening stock balances and assets. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| entity | ImportKind | Yes | none | USERS, VENDORS, LOCATIONS, LICENSES, OPENING_STOCK, ASSETS. New enum. |
| dryRun | Boolean | Yes | true | True for a validation run that writes nothing, false for the run that applied. Each run is its own row; an apply row names its dry run in `sourceBatchId`. |
| sourceBatchId | String? @db.Uuid | No | null | FK ImportBatch (self). The dry run an apply row was made from. |
| status | ImportStatus | Yes | VALIDATED | VALIDATED (dry run done, nothing written), APPLIED, FAILED (apply aborted and rolled back), CANCELLED, EXPIRED (dry run older than `import.dryRunExpiryHours`). New enum. |
| fileName | String @db.VarChar(255) | Yes | none | Original file name. |
| fileHash | String @db.Char(64) | Yes | none | SHA-256 of the uploaded file. An APPLIED file with the same hash and entity is refused as a duplicate. |
| attachmentId | String? @db.Uuid | No | null | FK Attachment. The stored source file. Never served back. |
| credentialsFileKey | String? @db.VarChar(120) | No | null | USERS only. Storage key of the one-time credentials CSV with the generated temporary passwords. It can be downloaded once and is then deleted. The `import-cleanup` job deletes an undelivered one after `import.retentionDays`. |
| totalRows | Int | Yes | 0 | Data rows read. CHECK between 0 and `import.maxRows`. |
| toCreate | Int | Yes | 0 | Rows that would create a record (dry run) or did (apply). |
| toUpdate | Int | Yes | 0 | Rows that would update a record, for entities matched by a key such as vendor name or employee code. |
| rejected | Int | Yes | 0 | Rows with at least one ImportRowError. The apply is refused (422 `IMPORT_HAS_ERRORS`) when this is above 0: all or nothing. |
| uploadedById | String @db.Uuid | Yes | none | FK User. Needs the permission of the entity (for example `users.manage`, `licenses.manage`, `stock.issue`). |
| appliedById | String? @db.Uuid | No | null | FK User. |
| appliedAt | DateTime? | No | null | |
| correlationId | String? @db.Uuid | No | null | The audit correlation id of the apply. Every created row has an audit row with actorType IMPORT and `jobName` `csv-<entity>`. |
| note | String? @db.VarChar(500) | No | null | |

Opening stock rows become RECEIVE movements with reference "opening balance". Users in a USERS import get a generated temporary password and `mustChangePassword` true, and a manager is matched by `employeeCode`. Idx: `(entity, status, createdAt DESC)`, `(fileHash)`. The `import-cleanup` job (5.4) deletes dry-run batches and their ImportRowError rows after Setting `import.retentionDays` (14). Applied batches keep their counts.

#### ImportRowError

One problem found in one row of an import dry run. Deleted with its dry-run batch by `import-cleanup`. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| importBatchId | String @db.Uuid | Yes | none | FK ImportBatch. |
| rowNumber | Int | Yes | none | Row in the file, counting the header as row 1. CHECK >= 2. |
| column | String? @db.VarChar(60) | No | null | The column name, null for a whole-row problem. |
| code | String @db.VarChar(40) | Yes | none | Short code such as REQUIRED, DUPLICATE, UNKNOWN_REFERENCE, INVALID_FORMAT, OUT_OF_RANGE, CYCLE. |
| message | String @db.VarChar(300) | Yes | none | Plain English text shown in the error report. |
| value | String? @db.VarChar(200) | No | null | The offending cell value, cut to 200 characters. Never a password. |

Idx: `(importBatchId, rowNumber)`. The error report can be downloaded while the batch exists.

#### YearEndSnapshot

A frozen copy of the register figures at the end of a financial year (July to June), so later edits cannot change what was reported. Append-only. Master data: no.

| Field | Type | Required | Default | Constraints / notes |
| --- | --- | --- | --- | --- |
| fiscalYearStart | Date | Yes | none | First day of the financial year, for example 2025-07-01. Unique. |
| fiscalYearEnd | Date | Yes | none | Last day, for example 2026-06-30. CHECK > `fiscalYearStart`. |
| generatedById | String @db.Uuid | Yes | none | FK User. Needs `reports.finance`. |
| assetCount | Int | Yes | 0 | Assets not DISPOSED at year end. |
| totalCost | Decimal(14,2) | Yes | 0 | Purchase cost of those assets. Spend is attributed by purchase date. |
| totalBookValue | Decimal(14,2) | Yes | 0 | Book value at year end. Depreciation is attributed by in-service date. |
| depreciationForYear | Decimal(14,2) | Yes | 0 | Depreciation charged inside the year. |
| purchaseSpend | Decimal(14,2) | Yes | 0 | Goods receipt value in the year. |
| licenseSpend | Decimal(14,2) | Yes | 0 | License cost in the year, converted to PKR. |
| payload | Json | Yes | `{}` | Per category and per department rows behind the totals. |
| sha256 | String @db.Char(64) | Yes | none | Hash of `payload`, shown on the printed report. |

A trigger blocks UPDATE and DELETE (4.6.10). The audit row `report.year_end_snapshot` records who generated it.

### 4.4 Enumerations

Prisma enums become Postgres enum types. Values are in upper snake case. Enums marked **new** are not in the shared conventions file and were added by this section. Values added to an existing enum (AdjustmentReason, ApprovalSubject, LoanStatus, PurchaseOrderStatus, NotificationType) are listed in its row.

| Enum | Values | Used by |
| --- | --- | --- |
| AssetStatus | ORDERED, IN_STOCK, ASSIGNED, ON_LOAN, IN_REPAIR, LOST, RETIRED, DISPOSED | Asset.status, MaintenanceTicket.assetStatusBefore |
| AssetCondition | NEW, GOOD, FAIR, DAMAGED, MISSING_PARTS | Asset.condition, Assignment, Loan |
| CategoryKind | ASSET, CONSUMABLE, LICENSE | Category.kind |
| CustomFieldType | TEXT, NUMBER, DATE, DROPDOWN, BOOLEAN | CustomFieldDefinition.type |
| RequestKind | NEW_ITEM, REPLACEMENT, RETURN, FAULT, CONSUMABLE, LICENSE, LOAN, TRANSFER | RequestType.kind, Request.kind |
| RequestStatus | DRAFT, SUBMITTED, PENDING_APPROVAL, APPROVED, REJECTED, IN_FULFILMENT, COMPLETED, CANCELLED | Request.status |
| ApprovalStatus | PENDING, APPROVED, REJECTED, SKIPPED, SKIPPED_BY_OVERRIDE, ESCALATED, CANCELLED | Approval.status |
| ApproverType | LINE_MANAGER, DEPT_HEAD, ROLE, USER, POSITION | ApprovalRuleStep, Approval |
| ApprovalSubject | REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL, PO_SHORT_CLOSE | RequestType, ApprovalRule, Approval |
| LoanStatus | RESERVED, ACTIVE, EXTENDED, RETURNED, OVERDUE, LOST, CANCELLED | Loan.status |
| ReturnLineStatus | OPEN, RETURNED, RETURNED_DAMAGED, MISSING, WAIVED, ESCALATED_HR | ClearanceLine.status, RequestLine.returnStatus |
| StockMovementType | RECEIVE, ISSUE, BULK_ISSUE, TRANSFER_OUT, TRANSFER_IN, ADJUST, RETURN | StockMovement.type |
| AdjustmentReason | COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR, THEFT, VENDOR_RETURN | StockMovement.reasonCode, StockCountLine.reasonCode, StockAdjustment.reasonCode |
| LicenseType | PER_SEAT, PER_ACCOUNT, USAGE_BASED, SERVER | SoftwareLicense.licenseType |
| BillingCycle | MONTHLY, YEARLY, ONE_TIME | SoftwareLicense.billingCycle |
| TicketType | CORRECTIVE, PREVENTIVE | MaintenanceTicket.type |
| TicketStatus | OPEN, IN_PROGRESS, WAITING_VENDOR, RESOLVED, CLOSED, CANCELLED | MaintenanceTicket.status |
| Priority | LOW, MEDIUM, HIGH, URGENT | MaintenanceTicket, MaintenanceSchedule |
| PurchaseRequestStatus | DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, ORDERED, PARTIALLY_RECEIVED, RECEIVED, SHORT_CLOSED, CANCELLED | PurchaseRequest.status |
| PurchaseOrderStatus | DRAFT, ISSUED, PARTIALLY_RECEIVED, RECEIVED, SHORT_CLOSED, CANCELLED | PurchaseOrder.status |
| DisposalMethod | RESALE, DONATION, SCRAP, WRITE_OFF | Disposal.method |
| DisposalStatus | PROPOSED, APPROVED, REJECTED, COMPLETED | Disposal.status |
| DataWipeMethod | CLEAR, PURGE, DESTROY, NOT_APPLICABLE | Disposal.dataWipeMethod |
| EmployeeEventType | JOINER, LEAVER, MOVER | EmployeeEvent.type |
| EmployeeStatus | ACTIVE, NOTICE, INACTIVE | User.status |
| NotificationType | APPROVAL_NEEDED, REQUEST_DECIDED, LOW_STOCK, WARRANTY_ENDING, LICENSE_RENEWAL, LOAN_DUE, LOAN_OVERDUE, TICKET_UPDATED, CLEARANCE_PENDING, ESCALATION, plus new values below | Notification.type |
| PermissionScope (new) | OWN, TEAM, ALL | RolePermission.scope |
| LocationType (new) | SITE, BUILDING, FLOOR, ROOM, DESK, AREA | Location.type |
| DepreciationMethod (new) | STRAIGHT_LINE | Category.depreciationMethod |
| CustomFieldTarget (new) | ASSET, ITEM_MODEL, LICENSE | CustomFieldDefinition.target |
| StockLocationKind (new) | STORE, PANTRY | StockLocation.kind |
| StockCountStatus (new) | OPEN, SUBMITTED, APPLIED, CANCELLED | StockCount.status |
| ReservationStatus (new) | WAITING, OFFERED, FULFILLED, CANCELLED, EXPIRED | LoanReservation.status |
| PositionKey (new) | FINANCE_HEAD, CTO, CEO | ApprovalRuleStep.positionKey |
| EmployeeEventStatus (new) | PLANNED, IN_PROGRESS, COMPLETED, CANCELLED | EmployeeEvent.status |
| ClearanceLineKind (new) | ASSET, LICENSE_SEAT, LOAN | ClearanceLine.kind |
| NotificationType additions (new values) | REQUEST_FULFILLED, REQUEST_COMMENT, URGENT_REQUEST, APPROVAL_REMINDER, DELEGATION_STARTED, ASSET_ASSIGNED, ASSET_RETURNED, LOAN_OVERDUE_MANAGER, LOAN_OVERDUE_ADMIN, LOAN_LOST_REVIEW, RESERVATION_AVAILABLE, STOCK_ADJUST_PENDING, LICENSE_UNUSED, TICKET_ASSIGNED, MAINTENANCE_DUE, RETIRE_RECOMMENDED, JOINER_UPCOMING, MOVER_APPLIED, PURCHASE_DECIDED, GOODS_RECEIVED, RECEIPT_EXCESS, DISPOSAL_PENDING, LOSS_REVIEW_HR, ACCOUNT_SECURITY, JOB_FAILED, BACKUP_FAILED, AUDIT_CHAIN_BROKEN, APPROVAL_OVERRIDDEN, CONTRACT_ENDING, SEAT_RECLAIM_NOTICE, TRANSFER_RECEIVED, ASSIGNMENT_VOIDED, VENDOR_RETURN_OPEN, PO_SHORT_CLOSED, PASSWORD_RESET_BY_ADMIN, ACCOUNT_UNLOCKED, ACCOUNT_LOCKED, DEPARTURE_REASSIGNED, DAILY_DIGEST, ADMIN_CHANGE_PENDING, IMPORT_FINISHED, REASSIGNMENT_NEEDED | Notification.type |
| JobRunStatus (new) | RUNNING, SUCCESS, FAILED, SKIPPED | JobRun.status |
| JobTrigger (new) | SCHEDULE, MANUAL | JobRun.triggeredBy |
| StockAdjustmentStatus (new) | PENDING_APPROVAL, APPLIED, REJECTED, CANCELLED | StockAdjustment.status |
| AssetHistoryType (new) | CREATED, STATUS_CHANGE, HOLDER_CHANGE, LOCATION_CHANGE, CONDITION_CHANGE | AssetHistory.eventType |
| AssetAuditStatus (new) | OPEN, CLOSED | AssetAudit.status |
| AuditScanResult (new) | FOUND_OK, WRONG_PLACE, UNREGISTERED | AssetAuditScan.result |
| AuditActorType (new) | USER, SYSTEM_JOB, IMPORT | AuditLog.actorType |
| AuditOutcome (new) | SUCCESS, DENIED | AuditLog.outcome |
| PendingChangeStatus (new) | PENDING, CONFIRMED, REJECTED, EXPIRED | PendingAdminChange.status |
| PendingChangeType (new) | ROLE, PASSWORD_RESET, SETTING, APPROVAL_RULE | PendingAdminChange.changeType |
| EmploymentType (new) | EMPLOYEE, INTERN, CONTRACTOR, CONSULTANT | User.employmentType |
| ResetPurpose (new) | SELF_SERVICE, ADMIN_RESET, NEW_USER | PasswordResetToken.purpose |
| DeliveryChannel (new) | EMAIL, ON_SCREEN | PasswordResetToken.deliveredVia |
| RevokeReason (new) | LOGOUT, ROTATED, REUSE_DETECTED, PASSWORD_CHANGE, ADMIN_SIGNOUT, USER_SIGNOUT, DEACTIVATED | RefreshToken.revokedReason |
| AssignmentCloseReason (new) | RETURNED, TRANSFERRED, VOIDED, LOST | Assignment.closeReason |
| TransferKind (new) | HOLDER_TRANSFER, LOCATION_MOVE | AssetTransfer.kind |
| GoodsReceiptStatus (new) | POSTED, REVERSED | GoodsReceipt.status |
| VendorReturnStatus (new) | OPEN, SENT, CREDITED, REPLACED, CLOSED | VendorReturn.status |
| SeatUsageSource (new) | MANUAL, CSV | LicenseSeat.lastUsedSource |
| RenewalStatus (new) | PENDING_APPROVAL, APPROVED, REJECTED, CANCELLED, APPLIED | LicenseRenewal.status |
| LicenseStatus (new) | ACTIVE, EXPIRED | SoftwareLicense.status |
| ReassignmentKind (new) | DIRECT_REPORT_MANAGER, DEPARTMENT_HEAD, TICKET_ASSIGNEE, LICENSE_OWNER, STOCK_CONTACT, APPROVAL_STEP, OPEN_REQUEST, RESERVATION | LeaverReassignment.kind |
| ReassignmentStatus (new) | OPEN, DONE, NOT_NEEDED | LeaverReassignment.status |
| AttachmentKind (new) | INVOICE, QUOTE, CERTIFICATE, CONTRACT, PHOTO, PROOF, OTHER | Attachment.kind |
| ImportKind (new) | USERS, VENDORS, LOCATIONS, LICENSES, OPENING_STOCK, ASSETS | ImportBatch.entity |
| ImportStatus (new) | VALIDATED, APPLIED, FAILED, CANCELLED, EXPIRED | ImportBatch.status |

Fixed lifecycle statuses are enums on purpose. Management can change configuration data (categories, roles, rules) but not these values, because reports and audits depend on them.

### 4.5 State machines

Every transition is validated by one transition map per entity in code, unit tested. An illegal move returns 409 `INVALID_TRANSITION` and changes nothing (AC-22). Every transition writes an AuditLog row in the same transaction. "Audit" in the tables below means that row and is not repeated unless it carries something special.

#### 4.5.1 Asset (AssetStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Create manually or goods receipt | IN_STOCK | `assets.create`, or `purchases.receive` for receipt | Tag issued from TagSequence. Audit. |
| (none) | Create from approved purchase before delivery | ORDERED | Optional pre-creation from a PO line | Tag issued. |
| ORDERED | Goods receipt confirms delivery | IN_STOCK | `purchases.receive`. Serial captured | Cost, vendor, invoice and warranty copied from the receipt line. |
| IN_STOCK | Assign | ASSIGNED | `assets.assign`. No open Assignment. Asset not `isLoanPool`. Holder is an active user | New Assignment row. `currentHolderId` set. `inServiceDate` set if null. Holder notified to acknowledge. |
| IN_STOCK | Loan checkout | ON_LOAN | `loans.manage`. `isLoanPool` true. No live Loan | New Loan row. `currentHolderId` set to borrower. |
| IN_STOCK | Open fault ticket | IN_REPAIR | `tickets.manage` or `requests.create` for the fault | Ticket stores `assetStatusBefore`. |
| IN_STOCK | Disposal approved by Finance | RETIRED | `disposals.approve`. Disposal APPROVED for a RESALE, DONATION or SCRAP method | Proposal itself changed nothing. `disposalPending` stays true until completion. |
| IN_STOCK | Report lost or stolen | LOST | `assets.update`. Police report ref if theft | At this point a Disposal of method WRITE_OFF is created in PROPOSED with its approval chain (subject WRITE_OFF): line manager, then Finance head, for any value (decision 3). `disposalPending` set. First approver notified. |
| ASSIGNED | Return and inspect | IN_STOCK | `assets.assign`. Condition recorded as GOOD, FAIR or NEW. Wipe method recorded if the category has `requiresDataWipe` | Assignment closed with `returnedAt`, `closeReason` RETURNED and `conditionIn`. `currentHolderId` cleared. Return receipt notification. |
| ASSIGNED | Return, damaged | IN_REPAIR | `assets.assign`. Condition DAMAGED or MISSING_PARTS | Assignment closed with `closeReason` RETURNED. Ticket opened automatically. |
| ASSIGNED | Transfer to another person or location | ASSIGNED | `assets.assign`. Reason required. New holder active. Not `disposalPending`. Asset not `isLoanPool` | One AssetTransfer. Old Assignment closed with `closeReason` TRANSFERRED, new Assignment opened, `currentHolderId` changed, new acknowledgement task. Status unchanged. |
| ASSIGNED | Void a wrong assignment | IN_STOCK | `assets.assign`. Reason required. Holder has not acknowledged, or `assignment.voidWindowHours` not passed | Assignment closed with `closeReason` VOIDED, not counted as holding. `currentHolderId` cleared. Acknowledgement task cancelled. ASSIGNMENT_VOIDED to the named holder. |
| ASSIGNED | Fault reported | IN_REPAIR | Any holder or `tickets.manage` | Ticket opened. Holder keeps the asset unless a loaner is issued. `currentHolderId` unchanged. |
| ASSIGNED | Report lost | LOST | Holder or IT. Report within 24 hours (default, configurable) | Assignment closed with `closeReason` LOST (no `conditionIn` needed). WRITE_OFF Disposal and approval created as for IN_STOCK. HR review flag if two losses in 12 months. |
| ON_LOAN | Check in | IN_STOCK | `loans.manage`. Condition recorded. Wipe recorded if the category has `requiresDataWipe` | Loan RETURNED. Holder cleared. Next WAITING reservation is offered the asset. |
| ON_LOAN | Check in, damaged | IN_REPAIR | `loans.manage` | Loan RETURNED. Ticket opened. |
| ON_LOAN | Overdue 14 working days (flag only) | ON_LOAN | Daily job. Loan OVERDUE with `overdueStage` 7 | Loan set to LOST (pending review) and `lossReviewPending` set. LOAN_LOST_REVIEW notification to IT. The asset status does not change and no write-off exists yet (decision 5, BR-040). |
| ON_LOAN | IT confirms the loss | LOST | `loans.manage` through `POST /loans/{id}/resolve-lost` with outcome WRITE_OFF. `lossReviewPending` true | `lossReviewPending` cleared, `lossConfirmedById` and `lossConfirmedAt` set. WRITE_OFF Disposal and approval created. |
| ON_LOAN | IT resolves as found | IN_STOCK | `loans.manage` through `POST /loans/{id}/resolve-lost` with outcome FOUND. Note required | Loan RETURNED. `lossReviewPending` cleared. |
| ON_LOAN | Report lost | LOST | `loans.manage`. Reason required | Loan LOST. WRITE_OFF Disposal and approval created. |
| IN_REPAIR | Repair complete, held by a user | ASSIGNED | `tickets.manage`. Ticket RESOLVED with `recommendRetire` false (or retire declined). Open Assignment exists | Status restored from `assetStatusBefore`. |
| IN_REPAIR | Repair complete, no holder | IN_STOCK | `tickets.manage`. Ticket RESOLVED with `recommendRetire` false (or retire declined) | |
| IN_REPAIR | Retire recommended and declined | ASSIGNED or IN_STOCK | `tickets.manage`. Ticket RESOLVED with `recommendRetire` true. Reason required | `recommendRetire` cleared, `retireDeclinedAt` set. Status restored from `assetStatusBefore`. |
| IN_REPAIR | Disposal approved by Finance (unrepairable or cost > 50% of book value) | RETIRED | `disposals.approve`. Ticket RESOLVED with `recommendRetire` true. The asset is still IN_REPAIR because the ticket keeps it there until this decision (4.5.5) | Disposal proposal was prepared from the ticket. `disposalPending` stays true until completion. An asset that is ASSIGNED cannot be retired: it is returned first, then repaired or proposed. |
| LOST | Found | IN_STOCK | `assets.update`. Note required. Pending WRITE_OFF not yet COMPLETED | Pending WRITE_OFF Disposal set to REJECTED with reason "asset found". Loan or write-off cleared. Audit shows the earlier loss. |
| LOST | Written off | DISPOSED | Disposal of method WRITE_OFF COMPLETED after both approvals (line manager, then Finance head) | Book value frozen. Police ref required for theft. |
| IN_STOCK | Goods receipt reversed before any use | ORDERED | `purchases.receive` through the receipt reversal of FR-PUR-021. The asset has no Assignment, Loan, ticket, move or audit scan. Reason required | Tag stays and is reused by the corrected receipt. Cost, serial, invoice and warranty copied at receipt are cleared and `goodsReceiptLineId` is set to null. This is the only way an asset moves back to ORDERED. |
| RETIRED | Disposal completed | DISPOSED | Disposal APPROVED. Wipe recorded if `requiresDataWipe` (AC-21) | `bookValueAtDisposal`, proceeds and certificate saved. Asset becomes read-only. |
| DISPOSED | none | none | Terminal state | Row kept forever. |

```mermaid
stateDiagram-v2
    [*] --> ORDERED: pre-create from PO
    [*] --> IN_STOCK: create or goods receipt
    ORDERED --> IN_STOCK: goods received
    IN_STOCK --> ASSIGNED: assign
    IN_STOCK --> ON_LOAN: loan checkout
    IN_STOCK --> IN_REPAIR: fault ticket
    IN_STOCK --> RETIRED: disposal approved
    IN_STOCK --> ORDERED: receipt reversed
    IN_STOCK --> LOST: report lost
    ASSIGNED --> IN_STOCK: return or void
    ASSIGNED --> ASSIGNED: transfer
    ASSIGNED --> IN_REPAIR: fault or damaged return
    ASSIGNED --> LOST: report lost
    ON_LOAN --> IN_STOCK: check in
    ON_LOAN --> IN_REPAIR: check in damaged
    ON_LOAN --> LOST: IT confirms loss
    IN_REPAIR --> IN_STOCK: repaired, no holder
    IN_REPAIR --> ASSIGNED: repaired, back to holder
    IN_REPAIR --> RETIRED: disposal approved
    LOST --> IN_STOCK: found
    LOST --> DISPOSED: written off
    RETIRED --> DISPOSED: disposal completed
    DISPOSED --> [*]
```

#### 4.5.2 Request (RequestStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Create draft | DRAFT | `requests.create` | Number allocated. |
| DRAFT | Submit | SUBMITTED | Required fields, reason, urgent reason if urgent. Lines valid | Approval chain built and saved as Approval rows. `submittedAt` set. Transition continues in the same transaction. |
| SUBMITTED | Chain built, approval needed | PENDING_APPROVAL | Chain has at least one non-skipped step | First step PENDING, `activatedAt` set. APPROVAL_NEEDED notification to approver. If urgent, IT is also notified. |
| SUBMITTED | Chain empty or pre-approved type | APPROVED | `requiresApproval` false, or all steps SKIPPED | Joiner kit path. `decidedAt` set. IT notified to fulfil. |
| PENDING_APPROVAL | Approve, more steps remain | PENDING_APPROVAL | Caller is approver, active delegate, or a Super Admin with `approvals.decide.any`. Not the requester. Step is current. Row still PENDING | Step APPROVED. `currentStep` advances. Next approver notified. |
| PENDING_APPROVAL | Approve final step | APPROVED | As above | `decidedAt` set. Requester and fulfilment queue notified. |
| PENDING_APPROVAL | Executive override | APPROVED | `approvals.override`. Not the requester. Reason 10 to 1,000 characters. Subject in PENDING_APPROVAL | Current and later steps SKIPPED_BY_OVERRIDE, override row inserted, `currentStep` 0, `decidedAt`, `overriddenById`, `overrideReason`, `overriddenAt` set. Skipped approvers and requester get APPROVAL_OVERRIDDEN. Fulfilment queue notified as for a final approval. |
| PENDING_APPROVAL | Reject | REJECTED | Approver or Super Admin. Reason mandatory | Remaining steps CANCELLED. Requester sees the reason. |
| PENDING_APPROVAL | Reminder (2 working days) | PENDING_APPROVAL | Job. `remindedAt` null | Reminder notification. |
| PENDING_APPROVAL | Escalation (4 working days) | PENDING_APPROVAL | Job. `escalatedAt` null | Current Approval ESCALATED. New row at the same step with `attempt + 1` for the next level approver. ESCALATION notification. |
| PENDING_APPROVAL | Urgent fulfil first | IN_FULFILMENT | `requests.fulfil`. `urgent` true. Value under PKR 50,000 (default, configurable) | `fulfilledBeforeApproval` true. Approval still pending. Rejection later is flagged for review. |
| APPROVED | Start fulfilment | IN_FULFILMENT | `requests.fulfil` | Stock reserved or asset picked. Linked records created. |
| IN_FULFILMENT | Fulfil all lines | COMPLETED | All lines fulfilled. Approval complete if urgent path was used | Assignment, Loan, StockMovement or LicenseSeat created by the line. Employee asked to acknowledge. `completedAt` set. |
| IN_FULFILMENT | Stock missing | IN_FULFILMENT | IT raises a PurchaseRequest | PurchaseRequest linked by `requestId`. |
| DRAFT, SUBMITTED, PENDING_APPROVAL | Cancel | CANCELLED | Requester (no reason needed), or `requests.fulfil` with a reason. Before the final decision | Open approvals CANCELLED. Reserved items released. |
| APPROVED | Cancel | CANCELLED | Requester (no reason needed) or `requests.fulfil` with a reason. Nothing fulfilled yet | Reserved items released. |
| IN_FULFILMENT | Cancel by the fulfiller | CANCELLED | `requests.fulfil` only (IT or Admin Store). Reason 10 to 1,000 characters. The requester cannot cancel at this stage (decision 6, BR-015). No line is already fulfilled, or its effect was first undone by a void or reversal | `cancelledById`, `cancelReason`, `cancelledAt` set. Stock and asset reservations released. Open approvals CANCELLED. Requester notified with the reason. |
| IN_FULFILMENT | Fulfil a TRANSFER request | COMPLETED | `requests.fulfil` and `assets.assign`. All lines done | Each line calls the transfer (`AssetTransfer`) instead of a plain assignment. |
| COMPLETED, REJECTED, CANCELLED | none | none | Terminal | |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED: submit
    DRAFT --> CANCELLED: cancel
    SUBMITTED --> PENDING_APPROVAL: chain built
    SUBMITTED --> APPROVED: pre-approved
    SUBMITTED --> CANCELLED: cancel
    PENDING_APPROVAL --> PENDING_APPROVAL: step approved or escalated
    PENDING_APPROVAL --> APPROVED: final approval
    PENDING_APPROVAL --> REJECTED: reject
    PENDING_APPROVAL --> IN_FULFILMENT: urgent fulfil first
    PENDING_APPROVAL --> CANCELLED: cancel
    APPROVED --> IN_FULFILMENT: start fulfilment
    APPROVED --> CANCELLED: cancel
    IN_FULFILMENT --> COMPLETED: all lines done
    IN_FULFILMENT --> CANCELLED: cancel by fulfiller
    REJECTED --> [*]
    COMPLETED --> [*]
    CANCELLED --> [*]
```

#### 4.5.3 Approval (ApprovalStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Chain built at submit | PENDING | Subject submitted. First step only is active | `activatedAt` set on step 1. |
| (none) | Chain built, requester is the approver | SKIPPED | Self-approval rule. `skipReason` SELF_APPROVAL | Step jumps to the approver's own next level. A CEO request goes to the Finance head. |
| (none) | Chain built, approver unknown or left | SKIPPED | `skipReason` UNKNOWN_APPROVER | FALLBACK approver step inserted (Setting `approver.fallback`). |
| PENDING | Approve | APPROVED | Decider is the approver, an active delegate, or a Super Admin (`isExecutiveDecision` true). Decider is not the requester (`SELF_APPROVAL` error). Update uses `WHERE status IN ('PENDING','ESCALATED')` | `decidedById`, `delegationId`, `decidedAt` set. Next step activated. |
| PENDING | Reject | REJECTED | Same decider guard. Comment mandatory, 10 characters or more (decision 4) | Later steps CANCELLED. Subject moves to REJECTED. |
| PENDING | Escalate | ESCALATED | Job after 4 working days | New PENDING row at the same step with `attempt + 1` for the escalation target. The original row stays live (ESCALATED is not terminal, decision 7). |
| ESCALATED | Approve | APPROVED | Decider is the original approver, an active delegate, or a Super Admin. Not the requester | As for PENDING approve. The replacement row of the same step is set to SKIPPED with `skipReason` SUPERSEDED. |
| ESCALATED | Reject | REJECTED | Same decider guard. Comment mandatory | As for PENDING reject. The replacement row is set to SKIPPED, SUPERSEDED. |
| PENDING, ESCALATED | Other live row of the same step decided | SKIPPED | The replacement row or the original row was decided first | `skipReason` SUPERSEDED. Not shown as a decision. |
| PENDING, ESCALATED | Executive override | SKIPPED_BY_OVERRIDE | `approvals.override`, step at or after `currentStep`, subject PENDING_APPROVAL | `overriddenById` and `overrideApprovalId` set, no `decidedById`. Not shown as approved. If the step's approver is the Super Admin, it becomes APPROVED in their name instead. |
| (none) | Executive override | APPROVED | Same guard. Override row, `isOverride` true | `stepOrder` is highest plus 1, `overrideReason` stored. Subject moves to APPROVED. |
| PENDING, ESCALATED | Subject cancelled | CANCELLED | Requester, or `requests.fulfil` from IN_FULFILMENT | `skipReason` SUBJECT_CANCELLED. |
| PENDING | Next step not needed | SKIPPED | Later rule change does not apply. Used only for self-approval and absent approvers | |
| APPROVED, REJECTED, SKIPPED, SKIPPED_BY_OVERRIDE, CANCELLED | none | none | Terminal. ESCALATED is not in this list: it stays decidable | Never recalculated (AC-03). |

#### 4.5.4 Loan (LoanStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Reserve a free pool asset | RESERVED | `loans.manage`. Asset IN_STOCK and `isLoanPool` | LoanReservation set to OFFERED. Asset held aside. Borrower notified. Hold expires after 2 working days. `conditionOut` and `dueAt` stay empty until collection. |
| (none) | Direct checkout | ACTIVE | `loans.manage`. Asset IN_STOCK | `conditionOut` and `dueAt` set. Asset becomes ON_LOAN. Holder set. |
| RESERVED | Collect | ACTIVE | Within hold period | `conditionOut` and `dueAt` set. LoanReservation set to FULFILLED. Asset becomes ON_LOAN. |
| RESERVED | Hold expires or is cancelled | CANCELLED | Job or user. Never collected | Asset stays IN_STOCK. LoanReservation EXPIRED or CANCELLED. Next WAITING reservation offered. No return fields are needed. |
| ACTIVE | Extend | EXTENDED | `extensionCount` below the limit (1). Borrower or IT. Not overdue. No WAITING reservation for the same item model (BR-031) | `dueAt` extended by 5 working days. |
| ACTIVE, EXTENDED | Due date passes | OVERDUE | Daily job | `overdueStage` 0. LOAN_OVERDUE notification when stage 1 reached. |
| OVERDUE | +1 working day | OVERDUE | Job. `overdueStage` below 1 | Reminder to borrower. Stage 1. |
| OVERDUE | +3 working days | OVERDUE | Job. Stage below 3 | Alert to the borrower's manager. Stage 3. |
| OVERDUE | +7 working days | OVERDUE | Job. Stage below 7 | Alert to Admin. Stage 7. |
| OVERDUE | +14 working days | LOST | Job. Stage below 14 | Loan set to LOST (pending review). Asset `lossReviewPending` set, asset stays ON_LOAN. IT notified. Stage 14. No write-off yet (decision 5). |
| LOST (pending review) | IT confirms the loss | LOST | `loans.manage` through `POST /loans/{id}/resolve-lost` | `lossConfirmedById`, `lossConfirmedAt` set. Asset LOST, WRITE_OFF Disposal and approval created. |
| ACTIVE, EXTENDED, OVERDUE | Check in | RETURNED | `loans.manage`. Condition recorded. Wipe recorded if the category has `requiresDataWipe` | `returnedAt`, `conditionIn`, `receivedById` set. Asset IN_STOCK or IN_REPAIR. Next reservation offered. |
| ACTIVE, EXTENDED, OVERDUE | Report lost | LOST | `loans.manage`. Reason required | Asset LOST. WRITE_OFF Disposal and approval created. HR review check. |
| LOST | Found and checked in | RETURNED | `loans.manage`. Note required. Pending write-off not COMPLETED | Asset IN_STOCK. `lossReviewPending` cleared. Any pending WRITE_OFF is set to REJECTED, "asset found". |
| RETURNED, CANCELLED | none | none | Terminal | |

#### 4.5.5 MaintenanceTicket (TicketStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Report fault or schedule due | OPEN | `requests.create` or `tickets.manage`, or job for PREVENTIVE | Asset becomes IN_REPAIR for CORRECTIVE. `assetStatusBefore` saved. Warranty end shown. IT notified. |
| OPEN | Triage and start | IN_PROGRESS | `tickets.manage`. Assignee set | TICKET_UPDATED to reporter. |
| OPEN, IN_PROGRESS | Send to vendor | WAITING_VENDOR | `tickets.manage`. `vendorId` set. Warranty claim ref if under warranty | Vendor stored for history. |
| WAITING_VENDOR | Vendor returns item | IN_PROGRESS | `tickets.manage` | |
| IN_PROGRESS, WAITING_VENDOR | Mark repaired | RESOLVED | `tickets.manage`. Resolution text required | `resolvedAt` set. Costs recorded. Repair-or-replace test runs (cost over 50% of book value, or past useful life) and sets `recommendRetire`. If `recommendRetire` is false the asset status is restored from `assetStatusBefore`. If it is true the asset stays IN_REPAIR until IT either proposes a disposal or declines the recommendation (4.5.1), so the retire guard can be met. |
| RESOLVED | Reporter confirms or auto-close | CLOSED | `tickets.manage`, or reporter. Auto-close after `ticket.autoCloseDays` (3), not while `recommendRetire` is true and unanswered | `closedAt` set. Loaner, if any, is collected and its Assignment closed. |
| RESOLVED, CLOSED | Reopen | IN_PROGRESS | `tickets.manage`. Within `ticket.reopenDays` (7) of `resolvedAt`. Asset is IN_STOCK, ASSIGNED or IN_REPAIR and not `disposalPending` | Asset returns to IN_REPAIR. `closedAt` cleared. |
| OPEN, IN_PROGRESS, WAITING_VENDOR | Cancel | CANCELLED | `tickets.manage`. Reason required (`cancelReason`) | Asset status restored from `assetStatusBefore`. A cancel never leaves the asset IN_REPAIR. |
| CANCELLED | none | none | Terminal. A CLOSED ticket can still be reopened inside the window | |

#### 4.5.6 PurchaseRequest (PurchaseRequestStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Create | DRAFT | `purchases.create` | Number allocated. |
| DRAFT | Submit | PENDING_APPROVAL | At least one line. Justification. Gross total computed (net plus sales tax). At or above `purchase.quotesRequiredAbove`: 3 quotes attached and one selected, or a waiver reason | Chain built from rules on the gross total, lower bound inclusive and upper bound exclusive: under PKR 100,000 dept head; from 100,000 to under 500,000 dept head then Finance head; from 500,000 (exactly 500,000 included) dept head, Finance head, then CEO; plus CTO if software, cloud or IT hardware. APPROVAL_NEEDED sent. |
| PENDING_APPROVAL | Final approval | APPROVED | `purchases.approve` at each step. Not self | `decidedAt` set. Purchasing staff notified. |
| PENDING_APPROVAL | Executive override | APPROVED | `approvals.override`. Not the requester. Reason mandatory | Remaining steps SKIPPED_BY_OVERRIDE. `decidedAt` set. Purchasing staff and skipped approvers notified. |
| PENDING_APPROVAL | Reject | REJECTED | Approver or Super Admin. Reason mandatory | Requester notified. |
| PENDING_APPROVAL, DRAFT | Cancel | CANCELLED | Requester or `purchases.create` owner | Open approvals CANCELLED. |
| APPROVED | PO issued | ORDERED | `purchases.create`. PO status ISSUED | |
| ORDERED | First partial receipt | PARTIALLY_RECEIVED | Goods receipt saved with some lines short | Updated by GoodsReceipt service. |
| ORDERED, PARTIALLY_RECEIVED | Final receipt | RECEIVED | All PO lines fully received | Terminal. |
| ORDERED, PARTIALLY_RECEIVED | PO closed short | SHORT_CLOSED | The PurchaseOrder reached SHORT_CLOSED (4.5.7) | Terminal. Requests waiting for the missing units are notified. |
| RECEIVED, PARTIALLY_RECEIVED | Goods receipt reversed | PARTIALLY_RECEIVED or ORDERED | `purchases.receive`. Reversal rules in 4.5.12 | Status recomputed from the remaining accepted quantities. |
| APPROVED, ORDERED | Cancel | CANCELLED | `purchases.approve`. Nothing received | PO cancelled. |

#### 4.5.7 PurchaseOrder (PurchaseOrderStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Create from approved request | DRAFT | PurchaseRequest APPROVED, else `CONFLICT` (AC-20) | Lines copied. |
| DRAFT | Issue | ISSUED | `purchases.create`. Vendor set. Totals correct | `issuedAt`, `issuedById` set. PurchaseRequest becomes ORDERED. |
| ISSUED | Goods receipt, some lines short | PARTIALLY_RECEIVED | `purchases.receive` | Assets created IN_STOCK, stock added, in one transaction. `quantityReceived` updated. |
| ISSUED, PARTIALLY_RECEIVED | Goods receipt completes all lines | RECEIVED | `purchases.receive` | |
| DRAFT, ISSUED | Cancel | CANCELLED | Nothing received, or every receipt reversed | |
| PARTIALLY_RECEIVED | Close short | SHORT_CLOSED | `purchases.receive`. Reason 10 to 1,000 characters. When `closedShortValue` is above `purchase.shortCloseApprovalAmount` the close is held until an approval (subject PO_SHORT_CLOSE, Finance head, decided with `purchases.approve`) is APPROVED | `closedShortAt`, `closedShortById`, `closedShortReason` set. `quantityShortClosed` set on each open line. PurchaseRequest recomputed. Vendor not expected to deliver the rest. |
| RECEIVED, PARTIALLY_RECEIVED | Goods receipt reversed | PARTIALLY_RECEIVED or ISSUED | `purchases.receive`. Reversal rules in 4.5.12 | `quantityReceived` reduced. |
| RECEIVED, SHORT_CLOSED, CANCELLED | none | none | Terminal, except that a RECEIVED order can still step back through a receipt reversal | |

#### 4.5.8 Disposal (DisposalStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Propose (RESALE, DONATION, SCRAP) | PROPOSED | `disposals.propose`. Asset IN_STOCK or IN_REPAIR. `disposalPending` false. No other open disposal. No open ticket unless RESOLVED with `recommendRetire` | Approval row for the Finance head created at the proposal (subject DISPOSAL). Asset status unchanged. `disposalPending` true and `pendingDisposalId` set in the same transaction. |
| (none) | Loss report (WRITE_OFF) | PROPOSED | Created by the system when an asset moves to LOST (4.5.1, 4.5.4). `proposedById` is the person who reported or confirmed the loss | Approval rows created at the loss report (subject WRITE_OFF): step 1 line manager of the holder or borrower (or of the reporter when nobody held it), step 2 Finance head, for any value (decision 3). There is no separate approval later. |
| PROPOSED | Approve (last step) | APPROVED | `disposals.approve` (Finance head or delegate), or a Super Admin by executive decision or override (BR-179). The line manager step of a WRITE_OFF is decided by that manager. Not the proposer | `approvedById`, `approvedAt` set. IN_STOCK or IN_REPAIR asset moves to RETIRED. A LOST asset stays LOST. Flag stays set. |
| PROPOSED | Reject | REJECTED | Any approver of the chain, `disposals.approve` for the Finance head step. Reason mandatory, 10 characters or more | `disposalPending` cleared and `pendingDisposalId` set to null. Asset status never changed, so there is no reverse transition. A new proposal is allowed. |
| APPROVED | Complete | COMPLETED | Wipe recorded if `requiresDataWipe`. Method, counterparty and certificate for RESALE, DONATION, SCRAP. Police report reference for a stolen asset | `bookValueAtDisposal` frozen. Asset RETIRED moves to DISPOSED (or LOST to DISPOSED for a write-off). Flag cleared. Proceeds saved. |
| COMPLETED, REJECTED | none | none | Terminal | |

The flag `Asset.disposalPending` is not a status and adds no transition to the asset map. It only blocks Assign, Loan checkout and a second Disposal while a Disposal is PROPOSED or APPROVED (guard in 4.6.8).

#### 4.5.9 LicenseSeat (assigned and revoked)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Assign seat | ASSIGNED (revokedAt is null) | `licenses.assign`. License row locked. `seatsAssigned < seatsBought` (`NO_FREE_SEAT` otherwise). User has no open seat for this license | `seatsAssigned` incremented. IT ticks `accessGrantedAt` after granting access in the vendor tool. Offer purchase request if full (AC-25). |
| ASSIGNED | Revoke | REVOKED (revokedAt set) | `licenses.assign`. `revokedById` set | `seatsAssigned` decremented. IT ticks `accessRemovedAt` after removing access in the vendor tool. |
| ASSIGNED | Leaver or mover out of team | ASSIGNED (revocation pending) | EmployeeEvent processed | ClearanceLine of kind LICENSE_SEAT created. Seat is listed for IT. Clearance needs `accessRemovedAt`. |
| ASSIGNED | IT sends a reclaim notice | ASSIGNED | `licenses.assign`. Seat in the reclaim candidates list: usage date (`lastUsedAt`, or `assignedAt` when unknown) older than `license.reclaimDays`, or holder INACTIVE. No open notice | `reclaimNoticeAt` set. SEAT_RECLAIM_NOTICE to the holder and the line manager. |
| ASSIGNED | Holder or manager replies "I still need it" | ASSIGNED | The holder or the holder's line manager, within `license.reclaimNoticeDays` | `reclaimRepliedAt` set, usage date reset, notice closed. |
| ASSIGNED | No reply within `license.reclaimNoticeDays` | ASSIGNED (revoke task open) | Job `license-reclaim` | `reclaimTaskAt` set and a revoke task created for IT. The seat is freed only when IT revokes it. |
| REVOKED | none | none | A revoked row is never reopened. A new assignment is a new row | History kept. |

The state is derived: a seat is ASSIGNED while `revokedAt` is null.

#### 4.5.10 EmployeeEvent (EmployeeEventStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | HR creates JOINER | PLANNED | `employees.manage`. Start date set | User created with status ACTIVE, a generated one-time temporary password (shown once to HR, or emailed when mail is configured) and `mustChangePassword` true. Pre-approved kit Request created, including Claude Code and VPS seats for product teams (AC-05). Desk location assigned. |
| (none) | HR creates LEAVER | PLANNED | `employees.manage`. Last working day set. No other open LEAVER for this user | User status NOTICE. Return Request created. ClearanceLine rows listing every asset, loan and seat the user holds (AC-06). LeaverReassignment rows listing every direct report, department headship, open ticket, license ownership, stock contact, pending approval step, open request and reservation of the leaver. CLEARANCE_PENDING sent to IT and Admin, REASSIGNMENT_NEEDED to HR. |
| (none) | Job: contract end arrives | PLANNED | `contract-expiry` job. `User.contractEndsAt` reached and the user has no open LEAVER. `createdById` null | LEAVER event created with the contract end as last working day, same side effects as HR creating it. HR is alerted `contract.alertDays` before (CONTRACT_ENDING). |
| (none) | HR creates MOVER | PLANNED | `employees.manage`. Effective date set | Items and seats listed. |
| PLANNED | Effective date arrives | IN_PROGRESS | Daily job `employee-events` at 00:30 Asia/Karachi (LEAVER events move to IN_PROGRESS only if clearance is still open) | MOVER: manager, department and desk switched. Kit difference Requests created. Seat revocation lines created. License cost follows the new department. Approvals and team visibility switch to the new manager. JOINER: account activated if not yet. |
| PLANNED, IN_PROGRESS | Clearance complete (LEAVER) | COMPLETED | Every ClearanceLine closed (not OPEN). Every seat has `accessRemovedAt`. Every LeaverReassignment is DONE or NOT_NEEDED. IT and Admin sign-offs present (AC-07). This can happen before the last working day | `completedAt` set. Notification to HR. The user stays NOTICE until the day after the last working day: login is refused from 00:00 Asia/Karachi that day by the login check, and the 00:30 `employee-events` job sets status INACTIVE, `tokenVersion` incremented, sessions revoked. |
| IN_PROGRESS | Kit differences done (MOVER) | COMPLETED | All spawned Requests are COMPLETED or CANCELLED | |
| IN_PROGRESS | All kit requests done (JOINER) | COMPLETED | Kit Request COMPLETED | |
| PLANNED, IN_PROGRESS | Cancel | CANCELLED | `employees.manage`. Reason required | Spawned requests CANCELLED. User status restored. |
| COMPLETED, CANCELLED | none | none | Terminal | |

#### 4.5.11 StockAdjustment (StockAdjustmentStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Create, under both limits | APPLIED | `stock.adjust`. Reason code present. `valueAmount` and `percentOfLevel` not above `stock.adjustApprovalAmount` and `stock.adjustApprovalPercent`. Level stays at or above zero | ADJUST StockMovement written and StockLevel updated in the same transaction. `appliedAt` set. |
| (none) | Create, over a limit | PENDING_APPROVAL | `stock.adjust`. Reason code present | Approval chain built (subject STOCK_ADJUSTMENT, default step: ADMIN_STORE role). STOCK_ADJUST_PENDING notification. No movement yet. |
| PENDING_APPROVAL | Approve final step | APPLIED | `stock.approve` and current approver. Level lock held and a negative delta still fits | ADJUST movement written with `approvalId`. `decidedById`, `decidedAt`, `appliedAt` set. A level that no longer fits gives `INSUFFICIENT_STOCK` and the adjustment stays pending. |
| PENDING_APPROVAL | Executive override | APPLIED | `approvals.override`. Not the requester. Reason mandatory. Level lock held and a negative delta still fits (BR-190) | Same side effects as the final approval. Steps SKIPPED_BY_OVERRIDE. |
| PENDING_APPROVAL | Reject | REJECTED | Current approver or Super Admin. Reason mandatory | `rejectionReason` stored. No stock change. |
| PENDING_APPROVAL | Cancel | CANCELLED | Requester | Open approvals CANCELLED. |
| APPLIED, REJECTED, CANCELLED | none | none | Terminal | |

A reversal of a wrong movement is a StockAdjustment with `reversesMovementId`, reason RECEIPT_ERROR or ISSUE_ERROR and delta equal to minus the original quantity. It follows the same rows above, so a large reversal needs approval like any adjustment. It is refused when the level can no longer absorb it, when the movement was already reversed, or when the movement is older than `stock.reverseWindowDays`.

#### 4.5.12 GoodsReceipt (GoodsReceiptStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Record a receipt | POSTED | `purchases.receive`. PO ISSUED or PARTIALLY_RECEIVED. Accepted quantity within the open quantity (AC-19) | Assets created IN_STOCK, stock added, `quantityReceived` updated, all in one transaction. A VendorReturn is created for any `quantityRejected` above 0. |
| POSTED | Reverse | REVERSED | `purchases.receive`. Reason required. None of the created assets has an Assignment, Loan, ticket or Disposal. Stock added by the receipt has not been issued | Opposite ADJUST movements linked to the RECEIVE rows. Created assets return to ORDERED (4.5.1). `quantityReceived` reduced. Seats added to a license by the receipt are removed if still unassigned. PO and PurchaseRequest status recomputed. Open VendorReturns of the receipt set to CLOSED. |
| REVERSED | none | none | Terminal. A corrected delivery is a new receipt | |

#### 4.5.13 Assignment (derived state)

An Assignment has no status column. It is OPEN while `returnedAt` is null and closed with one `closeReason`.

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Assign | OPEN | `assets.assign`. Asset IN_STOCK, not `isLoanPool`, not `disposalPending`, no live Loan | Asset ASSIGNED. Acknowledgement task for the holder. |
| (none) | Transfer in | OPEN | Created by an AssetTransfer (`openedByTransferId`) | Replaces the closed row in the same transaction. |
| OPEN | Return | CLOSED (RETURNED) | `assets.assign`. `conditionIn` recorded. Wipe recorded where required | `receivedById` set. |
| OPEN | Transfer out | CLOSED (TRANSFERRED) | AssetTransfer (`closedByTransferId`) | `conditionIn` optional. |
| OPEN | Void | CLOSED (VOIDED) | `assets.assign`. Reason. Before acknowledgement or within `assignment.voidWindowHours` | `voidedAt`, `voidedById`, `voidReason` set. Asset back to IN_STOCK. |
| OPEN | Report lost | CLOSED (LOST) | Holder or IT | WRITE_OFF Disposal created (4.5.1). |
| CLOSED | none | none | Terminal. Never reopened | |

#### 4.5.14 VendorReturn (VendorReturnStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Goods receipt line with `quantityRejected` above 0 | OPEN | Created by the receipt | VENDOR_RETURN_OPEN reminder to the receiver. |
| OPEN | Hand goods back | SENT | `purchases.receive`. `sentAt` set | |
| SENT | Debit note or credit received | CREDITED | `purchases.receive`. `debitNoteRef` and `creditAmount` set | `creditedAt` set. |
| SENT | Replacement goods received | REPLACED | `purchases.receive`. A new goods receipt line records them | `creditedAt` stays null. |
| OPEN, SENT | Close | CLOSED | `purchases.receive`. Reason in `note`. Also set when the receipt is reversed | |
| CREDITED, REPLACED, CLOSED | none | none | Terminal | |

#### 4.5.15 LicenseRenewal (RenewalStatus)

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Auto-renew on the renewal date | APPLIED | Job `license-renewals`. `autoRenew` true and no renewal recorded | Renewal date rolled forward one billing cycle, `autoRenewed` true, flagged for review. LICENSE_RENEWAL sent. |
| (none) | Renew, annual cost in PKR under `license.renewalApprovalAmount` | APPLIED | `licenses.renew`. One open renewal per license. Rate copied from `fx.usdToPkr` for USD | New date, seats, price and rate written to the license in the same transaction. |
| (none) | Renew, annual cost at or above the limit | PENDING_APPROVAL | `licenses.renew` | Approval chain built (subject LICENSE_RENEWAL, Finance head). APPROVAL_NEEDED notification to the Finance head. The license is unchanged. |
| PENDING_APPROVAL | Approve | APPROVED then APPLIED | Finance head or delegate. Not the requester | Applied in the same transaction as the final approval, so APPROVED is a moment, not a resting state. |
| PENDING_APPROVAL | Reject | REJECTED | Finance head. Reason 10 characters or more | License unchanged. Owner notified. |
| PENDING_APPROVAL | Cancel | CANCELLED | Requester | Open approvals CANCELLED. |
| APPLIED, REJECTED, CANCELLED | none | none | Terminal | |

#### 4.5.16 ImportBatch (ImportStatus)

Each run is its own row: a dry run (`dryRun` true) and, later, the real run (`dryRun` false, `sourceBatchId` set).

| From | Event / action | To | Guard | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Upload and dry run | VALIDATED | Permission of the entity. File within `import.maxRows` and 10 MB. Same hash not already APPLIED | ImportRowError rows written. Nothing else is written. |
| (none) | Real run from a clean dry run | APPLIED | Same permission. Source dry run VALIDATED, `rejected` 0, same file hash, not older than `import.dryRunExpiryHours` | All rows written in one transaction through the normal services, each with an audit row (actorType IMPORT). IMPORT_FINISHED sent. A USERS run also stores the one-time credentials file. |
| (none) | Real run fails | FAILED | Any unexpected error | Transaction rolled back. Nothing written. Error stored. |
| VALIDATED | Cancel or time passes | CANCELLED or EXPIRED | Uploader, or the `import-cleanup` job | The dry run can no longer be applied. |
| APPLIED, FAILED, CANCELLED, EXPIRED | none | none | Terminal. Correcting a mistaken import is a new import or normal edits | |

### 4.6 Integrity constraints and raw SQL migration

Prisma cannot declare the rules below. They are added in hand-written SQL migrations whose names end in `_integrity_constraints`, kept in `prisma/migrations/<timestamp>_integrity_constraints/migration.sql`, run by `prisma migrate deploy` as the `ims_owner` role. The first one is created with `prisma migrate dev --create-only` straight after the table-creating migration, so it sorts after it. Later schema changes that touch a constrained table add their own raw SQL migration in the same way (4.6.12 explains how to keep Prisma from dropping these objects). Table and column names assume Prisma `@map`/`@@map` to snake_case plural. Index names start with `uq_` for unique and `ix_` for non-unique, check constraints with `ck_`, triggers with `trg_` or a table prefix. Integration tests (Jest against a real Postgres) assert each constraint.

| # | Constraint | Where | Why Prisma cannot express it |
| --- | --- | --- | --- |
| 4.6.1 | One open Assignment per asset; one live Loan per asset; supporting partial uniques | Database | Partial unique indexes |
| 4.6.2 | Stock never below zero | Database and service | CHECK constraint |
| 4.6.3 | Seats used never exceed seats bought | Database CHECK plus row lock | CHECK and `FOR UPDATE` |
| 4.6.4 | GIN indexes on JSONB custom fields | Database | Prisma supports GIN only for some types, and not `jsonb_path_ops` |
| 4.6.5 | Unique names among active rows | Database | Partial and expression indexes |
| 4.6.6 | Immutable AuditLog and StockMovement | Database trigger | Triggers |
| 4.6.7 | Tag sequence per prefix | Database | Upsert-return statement |
| 4.6.8 | Received not above ordered, money not negative, other CHECKs | Database | CHECK constraints |
| 4.6.9 | Reconciliation queries | Nightly job and tests | Cross-table invariants |
| 4.6.10 | Constraints for the added entities | Database | Triggers, partial uniques, CHECKs |
| 4.6.11 | Audit hash chain, chain head and purge anchor | Database trigger, function and AuditService | Triggers and functions |
| 4.6.12 | Prisma limits, raw SQL writes and transactions | Migration process and code | Prisma schema language |
| 4.6.13 | Database roles and grants | Bootstrap script and migration | Roles are not part of a Prisma schema |
| 4.6.14 | Unique-violation handling and error mapping | Services and one helper | Driver error shape |
| 4.6.15 | Seed and test reset without truncating the audit log | Owner-only script | Triggers on audit tables |

Prerequisites at the top of the migration:

```sql
CREATE EXTENSION IF NOT EXISTS citext;
```

#### 4.6.1 One open assignment and one live loan per asset

```sql
CREATE UNIQUE INDEX uq_assignments_open_per_asset
  ON assignments (asset_id) WHERE returned_at IS NULL;

CREATE UNIQUE INDEX uq_loans_live_per_asset
  ON loans (asset_id) WHERE status IN ('RESERVED','ACTIVE','EXTENDED','OVERDUE');

CREATE UNIQUE INDEX uq_loans_reservation ON loans (reservation_id) WHERE reservation_id IS NOT NULL;

-- An asset cannot be both permanently assigned and on loan. Both directions are guarded.
-- The message starts with the constraint name so the error helper (4.6.14) can map it.
CREATE OR REPLACE FUNCTION trg_loan_not_assigned() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM assignments WHERE asset_id = NEW.asset_id AND returned_at IS NULL) THEN
    RAISE EXCEPTION 'constraint "uq_loan_vs_assignment": asset % has an open assignment', NEW.asset_id
      USING ERRCODE = '23505', CONSTRAINT = 'uq_loan_vs_assignment';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loans_not_assigned BEFORE INSERT ON loans
  FOR EACH ROW EXECUTE FUNCTION trg_loan_not_assigned();

CREATE OR REPLACE FUNCTION trg_assignment_not_loaned() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM loans WHERE asset_id = NEW.asset_id
               AND status IN ('RESERVED','ACTIVE','EXTENDED','OVERDUE')) THEN
    RAISE EXCEPTION 'constraint "uq_assignment_vs_loan": asset % has a live loan', NEW.asset_id
      USING ERRCODE = '23505', CONSTRAINT = 'uq_assignment_vs_loan';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assignments_not_loaned BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION trg_assignment_not_loaned();

-- Other one-at-a-time rules
CREATE UNIQUE INDEX uq_license_seats_open_user ON license_seats (license_id, user_id)
  WHERE revoked_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_license_seats_open_dept ON license_seats (license_id, department_id)
  WHERE revoked_at IS NULL AND department_id IS NOT NULL;
CREATE UNIQUE INDEX uq_loan_reservations_waiting ON loan_reservations (user_id, item_model_id)
  WHERE status = 'WAITING';
CREATE UNIQUE INDEX uq_disposals_open_per_asset ON disposals (asset_id) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX uq_stock_counts_open ON stock_counts (stock_location_id) WHERE status = 'OPEN';
CREATE UNIQUE INDEX uq_employee_events_leaver ON employee_events (user_id)
  WHERE type = 'LEAVER' AND status <> 'CANCELLED';
CREATE UNIQUE INDEX uq_assets_model_serial ON assets (item_model_id, serial) WHERE serial IS NOT NULL;
CREATE UNIQUE INDEX uq_kit_items_model ON kit_items (kit_id, item_model_id) WHERE item_model_id IS NOT NULL;
CREATE UNIQUE INDEX uq_kit_items_license ON kit_items (kit_id, software_license_id)
  WHERE software_license_id IS NOT NULL;
CREATE UNIQUE INDEX uq_settings_global ON settings (key) WHERE category_id IS NULL;
CREATE UNIQUE INDEX uq_settings_category ON settings (key, category_id) WHERE category_id IS NOT NULL;
```

Asset status and holder are updated in the same transaction as the Assignment or Loan row. The service first takes `SELECT ... FROM assets WHERE id = $1 FOR UPDATE`, which serialises writers for one asset, so the partial unique indexes and triggers are a safety net that is rarely reached.

A unique violation aborts the whole PostgreSQL transaction, and any further statement in it fails with SQLSTATE 25P02. The service therefore never reads after a failed statement in the same transaction (decision 11). For AC-04 it inserts with `INSERT ... ON CONFLICT (asset_id) WHERE returned_at IS NULL DO NOTHING RETURNING id`. No row back means a conflict, and the transaction is still healthy, so the service then runs `SELECT user_id, assigned_at FROM assignments WHERE asset_id = $1 AND returned_at IS NULL` and returns the holder in `details` with HTTP 409 `CONFLICT`. Where an `ON CONFLICT` clause cannot be used (a trigger raised the error), the service wraps the insert in a `SAVEPOINT`, rolls back to it on error, and reads the holder before releasing it. The same pattern applies to loans and seats. Error mapping is by constraint name (4.6.14), not by custom SQLSTATE.

#### 4.6.2 Stock never below zero

```sql
ALTER TABLE stock_levels
  ADD CONSTRAINT ck_stock_levels_quantity_nonneg CHECK (quantity >= 0);
```

Issue statement, run inside the same transaction as the ledger insert. If it returns no row, the service rolls back and returns `INSUFFICIENT_STOCK` (AC-13):

```sql
UPDATE stock_levels
   SET quantity = quantity - $3, updated_at = now()
 WHERE item_model_id = $1 AND stock_location_id = $2 AND quantity >= $3
RETURNING quantity;
```

The returned quantity is stored as `balanceAfter` on the StockMovement. A test checks that for every level, the sum of movement quantities equals `quantity` (4.6.9).

#### 4.6.3 Seats used never exceed seats bought

```sql
ALTER TABLE software_licenses
  ADD CONSTRAINT ck_licenses_seats CHECK (
    seats_bought >= 0 AND seats_assigned >= 0 AND seats_assigned <= seats_bought);
```

Assignment procedure, inside one transaction:

1. `SELECT id, seats_bought, seats_assigned FROM software_licenses WHERE id = $1 FOR UPDATE;` This serialises concurrent assignments for the same license.
2. If `seats_assigned >= seats_bought`, abort with `NO_FREE_SEAT` and offer a purchase request.
3. `INSERT INTO license_seats (...)`.
4. `UPDATE software_licenses SET seats_assigned = seats_assigned + 1, version = version + 1 WHERE id = $1;`

Revocation decrements the counter in the same way. Reducing `seats_bought` below `seats_assigned` fails on the CHECK. The check is a safety net; the row lock gives the clean error and the correct behaviour under concurrency (AC-25).

#### 4.6.4 GIN indexes on custom fields

```sql
CREATE INDEX ix_assets_custom_fields_gin ON assets USING GIN (custom_fields jsonb_path_ops);
CREATE INDEX ix_item_models_custom_fields_gin ON item_models USING GIN (custom_fields jsonb_path_ops);
CREATE INDEX ix_software_licenses_custom_fields_gin
  ON software_licenses USING GIN (custom_fields jsonb_path_ops);

ALTER TABLE assets ADD CONSTRAINT ck_assets_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');
```

Filters use the containment operator, for example `custom_fields @> '{"ram_gb": 16}'`, which these indexes support. Value types are validated by the API against CustomFieldDefinition before the write.

#### 4.6.5 Unique names among active rows

```sql
CREATE UNIQUE INDEX uq_roles_code ON roles (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_departments_code ON departments (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_departments_name ON departments (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_locations_sibling_name
  ON locations (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_categories_sibling_name
  ON categories (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_categories_tag_prefix ON categories (upper(tag_prefix))
  WHERE archived_at IS NULL AND tag_prefix IS NOT NULL;
CREATE UNIQUE INDEX uq_custom_fields_key
  ON custom_field_definitions (category_id, target, key) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_item_models_name
  ON item_models (category_id, lower(COALESCE(manufacturer, '')), lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_item_models_sku ON item_models (lower(sku))
  WHERE archived_at IS NULL AND sku IS NOT NULL;
CREATE UNIQUE INDEX uq_vendors_name ON vendors (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_kits_name ON kits (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_stock_locations_name ON stock_locations (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_software_licenses_name ON software_licenses (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_request_types_code ON request_types (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_approval_rules_name ON approval_rules (lower(name)) WHERE archived_at IS NULL;
```

Columns that are unique regardless of archive state (`users.email`, `users.employee_code`, `assets.tag`, `permissions.code`, `tag_sequences.prefix`, `requests.number`) are plain `@unique` in the Prisma schema.

#### 4.6.6 Immutable AuditLog and StockMovement

```sql
CREATE OR REPLACE FUNCTION forbid_modification() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE yrs int;
BEGIN
  IF TG_TABLE_NAME = 'audit_logs' AND current_user = 'ims_retention' THEN
    -- The retention role may delete audit rows older than the configured retention, nothing else
    IF TG_OP = 'DELETE' THEN
      SELECT retention_years INTO yrs FROM audit_retention_config WHERE id;
      IF OLD.created_at < now() - make_interval(years => yrs) THEN
        RETURN OLD;
      END IF;
    -- It may change actor_name only (anonymisation). Every hashed column must stay equal.
    ELSIF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'actor_name') = (to_jsonb(OLD) - 'actor_name') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'constraint "trg_append_only": % is append-only (% blocked)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501', CONSTRAINT = 'trg_append_only';
END $$;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

CREATE TRIGGER stock_movements_no_update_delete
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER stock_movements_no_truncate
  BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();
```

The `REVOKE` statements that make these triggers a second line of defence are in 4.6.13, because `REVOKE ... FROM PUBLIC` does not remove a privilege that was granted to `ims_app` directly or through default privileges.

The application connects as `ims_app`, which has only SELECT and INSERT on these tables (4.6.13). The `ims_retention` role exists for the audit purge and anonymisation jobs and is not used by the app. The retention years come from the single-row table `audit_retention_config`, which the migration fills from Setting `retention.auditYears` and which only `ims_owner` can change, so the trigger never hardcodes a number. Passwords, hashes and tokens are stripped from `before` and `after` by AuditService before insert, and personal data is masked (3.14). A test attempts UPDATE, DELETE and TRUNCATE as `ims_app` and expects an error, and a second test runs the purge path as `ims_retention` and expects it to succeed only for rows older than the retention and only for `actor_name`. Resetting the database for the seed and for tests never truncates `audit_logs` through the app role: it follows 4.6.15.

#### 4.6.7 Tag sequence per prefix

Decision: use the `tag_sequences` table with an upsert-return statement, not one Postgres sequence per prefix. A new category with a new prefix then needs no DDL, which fits the rule that management configures categories without a developer. The row lock held until commit means a rolled-back asset create also rolls back the counter, so tags have no gaps.

```sql
-- Issue one number for prefix $1. Returns the number just issued.
INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at)
VALUES ($1, 2, now(), now())
ON CONFLICT (prefix) DO UPDATE
   SET next_value = tag_sequences.next_value + 1, updated_at = now()
RETURNING next_value - 1 AS issued;

-- Issue a block of $2 numbers (goods receipt with many units). Returns the first number.
INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at)
VALUES ($1, $2 + 1, now(), now())
ON CONFLICT (prefix) DO UPDATE
   SET next_value = tag_sequences.next_value + $2, updated_at = now()
RETURNING next_value - $2 AS first_issued;
```

The service formats the tag as `'OFT-' || prefix || '-' || lpad(issued::text, 5, '0')`. Numbers above 99,999 simply grow to 6 digits. Concurrent creates for the same prefix queue on the row lock, which is acceptable for an office of 200 users. The Prisma `$queryRaw` call runs inside the asset create transaction.

```sql
ALTER TABLE tag_sequences ADD CONSTRAINT ck_tag_sequences_next CHECK (next_value >= 1);
ALTER TABLE assets ADD CONSTRAINT ck_assets_tag_format CHECK (tag ~ '^OFT-[A-Z0-9]{2,6}-[0-9]{5,}$');
```

#### 4.6.8 Received not above ordered, money, and other CHECKs

```sql
-- Goods receipt
ALTER TABLE purchase_order_lines
  ADD CONSTRAINT ck_po_lines_received_le_ordered
  CHECK (quantity_received >= 0 AND quantity_received <= quantity_ordered);
ALTER TABLE purchase_order_lines
  ADD CONSTRAINT ck_po_lines_short CHECK (
    quantity_short_closed >= 0 AND quantity_received + quantity_short_closed <= quantity_ordered);
ALTER TABLE goods_receipt_lines
  ADD CONSTRAINT ck_gr_lines_qty CHECK (
    quantity_received > 0 AND quantity_rejected >= 0
    AND (quantity_rejected = 0 OR rejection_reason IS NOT NULL));
ALTER TABLE goods_receipts ADD CONSTRAINT ck_gr_reversal CHECK (
  (status = 'REVERSED') = (reversed_at IS NOT NULL)
  AND (reversed_at IS NULL OR (reversed_by_id IS NOT NULL AND reversal_reason IS NOT NULL)));
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_short CHECK (
  (status = 'SHORT_CLOSED') = (closed_short_at IS NOT NULL)
  AND (closed_short_at IS NULL OR (closed_short_by_id IS NOT NULL AND closed_short_reason IS NOT NULL)));
```

Goods receipt procedure: lock the PO line (`SELECT ... FOR UPDATE`), reject the line with `CONFLICT` and set `flagged_for_review` if `quantity_received + quantity_short_closed + new > quantity_ordered` (AC-19), then update `quantity_received`. The CHECK is the last line of defence if the service has a bug.

```sql
-- Money is never negative
ALTER TABLE assets ADD CONSTRAINT ck_assets_money CHECK (
  purchase_cost >= 0 AND tax_amount >= 0 AND salvage_value >= 0 AND salvage_value <= purchase_cost);
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_money CHECK (
  cost_per_seat >= 0 AND exchange_rate_to_pkr > 0);
ALTER TABLE requests ADD CONSTRAINT ck_requests_money CHECK (estimated_value >= 0);
ALTER TABLE request_lines ADD CONSTRAINT ck_request_lines_money CHECK (
  estimated_unit_cost >= 0 AND quantity > 0 AND fulfilled_quantity >= 0 AND fulfilled_quantity <= quantity);
ALTER TABLE purchase_requests ADD CONSTRAINT ck_pr_money CHECK (
  subtotal_estimate >= 0 AND tax_estimate >= 0 AND total_estimate >= 0
  AND total_estimate = subtotal_estimate + tax_estimate);
ALTER TABLE purchase_request_lines ADD CONSTRAINT ck_prl_money CHECK (
  estimated_unit_cost >= 0 AND quantity > 0 AND tax_rate BETWEEN 0 AND 100);
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_money CHECK (
  subtotal >= 0 AND tax_amount >= 0 AND total >= 0 AND total = subtotal + tax_amount
  AND withholding_tax_rate BETWEEN 0 AND 100 AND withholding_tax_amount >= 0
  AND net_payable = total - withholding_tax_amount);
ALTER TABLE goods_receipts ADD CONSTRAINT ck_gr_money CHECK (
  withholding_tax_amount >= 0 AND (invoice_subtotal IS NULL OR invoice_subtotal >= 0)
  AND (invoice_tax_amount IS NULL OR invoice_tax_amount >= 0));
ALTER TABLE vendors ADD CONSTRAINT ck_vendors_withholding CHECK (withholding_rate BETWEEN 0 AND 100);
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_pack CHECK (pack_size > 0);
ALTER TABLE purchase_quotes ADD CONSTRAINT ck_purchase_quotes_money CHECK (amount >= 0);
ALTER TABLE license_renewals ADD CONSTRAINT ck_license_renewals_money CHECK (
  seats_bought >= 0 AND cost_per_seat >= 0 AND exchange_rate_to_pkr > 0 AND annual_cost_pkr >= 0);
ALTER TABLE purchase_order_lines ADD CONSTRAINT ck_pol_money CHECK (
  unit_price >= 0 AND quantity_ordered > 0 AND tax_rate BETWEEN 0 AND 100);
ALTER TABLE goods_receipt_lines ADD CONSTRAINT ck_grl_money CHECK (unit_cost >= 0);
ALTER TABLE maintenance_tickets ADD CONSTRAINT ck_tickets_money CHECK (parts_cost >= 0 AND labour_cost >= 0);
ALTER TABLE disposals ADD CONSTRAINT ck_disposals_money CHECK (
  proceeds >= 0 AND (book_value_at_disposal IS NULL OR book_value_at_disposal >= 0));
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_qty CHECK (
  quantity <> 0 AND balance_after >= 0 AND (unit_cost IS NULL OR unit_cost >= 0));
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_stock CHECK (
  (reorder_point IS NULL OR reorder_point >= 0) AND (default_unit_cost IS NULL OR default_unit_cost >= 0));
ALTER TABLE stock_levels ADD CONSTRAINT ck_stock_levels_reorder CHECK (reorder_point IS NULL OR reorder_point >= 0);

-- Currency codes
ALTER TABLE assets ADD CONSTRAINT ck_assets_currency CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_currency CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_currency CHECK (currency ~ '^[A-Z]{3}$');
```

Other business CHECKs:

```sql
-- Assignment targets exactly one of user or location.
-- An open row has no close reason. A closed row has one. Only a RETURNED row needs a condition,
-- so a lost, transferred or voided assignment can close without one (matches 4.5.1 and 4.5.13).
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_target CHECK (
  (user_id IS NOT NULL) <> (location_id IS NOT NULL));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_return CHECK (
  (returned_at IS NULL AND close_reason IS NULL)
  OR (returned_at IS NOT NULL AND close_reason IS NOT NULL AND returned_at >= assigned_at
      AND (close_reason <> 'RETURNED' OR condition_in IS NOT NULL)));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_void CHECK (
  ((close_reason = 'VOIDED') = (voided_at IS NOT NULL))
  AND (voided_at IS NULL OR (voided_by_id IS NOT NULL AND void_reason IS NOT NULL)));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_wipe CHECK (
  wiped_at IS NULL OR (wiped_by_id IS NOT NULL AND data_wipe_method IS NOT NULL));

-- Loans. A RESERVED or CANCELLED loan has no due date or condition yet. An uncollected hold ends as
-- CANCELLED, not RETURNED, so it needs no return fields. Extension 0 to 3 is the hard stop; the
-- working limit is Setting loan.maxExtensions, enforced by the service.
ALTER TABLE loans ADD CONSTRAINT ck_loans_extension CHECK (extension_count BETWEEN 0 AND 3);
ALTER TABLE loans ADD CONSTRAINT ck_loans_active CHECK (
  status IN ('RESERVED','CANCELLED') OR (due_at IS NOT NULL AND condition_out IS NOT NULL));
ALTER TABLE loans ADD CONSTRAINT ck_loans_return CHECK (
  status <> 'RETURNED' OR (returned_at IS NOT NULL AND condition_in IS NOT NULL));
ALTER TABLE loans ADD CONSTRAINT ck_loans_loss CHECK (
  (lost_confirmed_at IS NULL) = (lost_confirmed_by_id IS NULL));

-- Seats: exactly one holder
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_holder CHECK (
  (user_id IS NOT NULL) <> (department_id IS NOT NULL));
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_revoked CHECK (
  revoked_at IS NULL OR revoked_by_id IS NOT NULL);
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_usage CHECK (
  (last_used_at IS NULL OR last_used_source IS NOT NULL)
  AND (reclaim_replied_at IS NULL OR reclaim_notice_at IS NOT NULL));

-- Kits, schedules, delegation
ALTER TABLE kit_items ADD CONSTRAINT ck_kit_items_ref CHECK (
  (item_model_id IS NOT NULL) <> (software_license_id IS NOT NULL) AND quantity > 0);
ALTER TABLE maintenance_schedules ADD CONSTRAINT ck_schedules_target CHECK (
  (asset_id IS NOT NULL) <> (category_id IS NOT NULL) AND interval_days > 0);
ALTER TABLE delegations ADD CONSTRAINT ck_delegations CHECK (
  ends_at > starts_at AND delegator_id <> delegate_id);

-- Approvals and rules
ALTER TABLE approvals ADD CONSTRAINT ck_approvals_decision CHECK (
  (status NOT IN ('APPROVED','REJECTED') OR (decided_at IS NOT NULL AND decided_by_id IS NOT NULL))
  AND (status <> 'REJECTED' OR comment IS NOT NULL));
-- Executive override (BR-179 to BR-181): a skipped step names its override row, and the override row is an approved step with a reason
ALTER TABLE approvals ADD CONSTRAINT ck_approvals_override CHECK (
  (status <> 'SKIPPED_BY_OVERRIDE'
     OR (overridden_by_id IS NOT NULL AND override_approval_id IS NOT NULL AND decided_by_id IS NULL))
  AND (NOT is_override
     OR (status = 'APPROVED' AND overridden_by_id IS NOT NULL AND decided_by_id = overridden_by_id
         AND approver_id = overridden_by_id AND override_reason IS NOT NULL
         AND char_length(btrim(override_reason)) >= 1)));
-- The minimum length (Setting audit.reasonMinLength, default 10) is checked by the service. At most one override row per subject.
CREATE UNIQUE INDEX uq_approvals_one_override ON approvals (subject_type, subject_id) WHERE is_override;
ALTER TABLE approval_rule_steps ADD CONSTRAINT ck_rule_steps_ref CHECK (
  (approver_type = 'ROLE' AND role_id IS NOT NULL) OR
  (approver_type = 'USER' AND user_id IS NOT NULL) OR
  (approver_type = 'POSITION' AND position_key IS NOT NULL) OR
  approver_type IN ('LINE_MANAGER','DEPT_HEAD'));
ALTER TABLE approval_rules ADD CONSTRAINT ck_rules_amount CHECK (
  min_amount IS NULL OR max_amount IS NULL OR max_amount > min_amount);

-- Requests and disposals need their reasons
ALTER TABLE requests ADD CONSTRAINT ck_requests_rejection CHECK (
  status <> 'REJECTED' OR rejection_reason IS NOT NULL);
ALTER TABLE disposals ADD CONSTRAINT ck_disposals_completed CHECK (
  status <> 'COMPLETED' OR (approved_by_id IS NOT NULL AND completed_at IS NOT NULL));

-- Disposal pending flag stays in step with the open Disposal, and blocks assign and loan
ALTER TABLE assets ADD CONSTRAINT ck_assets_disposal_pending CHECK (
  disposal_pending = (pending_disposal_id IS NOT NULL));
CREATE OR REPLACE FUNCTION trg_block_when_disposal_pending() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM assets WHERE id = NEW.asset_id AND disposal_pending) THEN
    RAISE EXCEPTION 'constraint "ck_disposal_pending_block": asset % has a pending disposal', NEW.asset_id
      USING ERRCODE = '23514', CONSTRAINT = 'ck_disposal_pending_block';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assignments_disposal_pending BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION trg_block_when_disposal_pending();
CREATE TRIGGER loans_disposal_pending BEFORE INSERT ON loans
  FOR EACH ROW EXECUTE FUNCTION trg_block_when_disposal_pending();
-- The API maps the constraint name ck_disposal_pending_block to 409 DISPOSAL_PENDING (4.6.14).
-- The service has already checked the flag under the asset row lock, so this is a safety net.
-- The one-open-disposal rule is uq_disposals_open_per_asset in 4.6.1 (status <> 'REJECTED').

-- Users, attachments, categories
ALTER TABLE users ADD CONSTRAINT ck_users_manager_not_self CHECK (manager_id IS NULL OR manager_id <> id);
ALTER TABLE users ADD CONSTRAINT ck_users_contract CHECK (
  (employment_type = 'EMPLOYEE' AND contract_ends_at IS NULL)
  OR (employment_type <> 'EMPLOYEE' AND contract_ends_at IS NOT NULL));
ALTER TABLE users ADD CONSTRAINT ck_users_temp_password CHECK (
  temp_password_issued_at IS NULL OR temp_password_expires_at > temp_password_issued_at);
ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_revoked CHECK (
  revoked_at IS NULL OR revoked_reason IS NOT NULL);
ALTER TABLE password_reset_tokens ADD CONSTRAINT ck_reset_tokens_screen CHECK (
  revealed_at IS NULL OR delivered_via = 'ON_SCREEN');
ALTER TABLE assets ADD CONSTRAINT ck_assets_label CHECK (label_print_count >= 0);
ALTER TABLE attachments ADD CONSTRAINT ck_attachments_mime CHECK (
  mime_type IN ('application/pdf','image/png','image/jpeg','image/webp'));
ALTER TABLE attachments ADD CONSTRAINT ck_attachments_size CHECK (size_bytes BETWEEN 1 AND 10485760);
ALTER TABLE categories ADD CONSTRAINT ck_categories_asset CHECK (
  kind <> 'ASSET' OR (tag_prefix IS NOT NULL AND useful_life_months > 0));
ALTER TABLE categories ADD CONSTRAINT ck_categories_salvage CHECK (salvage_percent BETWEEN 0 AND 100);
```

The `extension_count` CHECK upper bound (3) is a hard stop in the database; the working limit (default 1) is the Setting `loan.maxExtensions` enforced in the service. The data dictionary states the same.

#### 4.6.9 Reconciliation queries

A nightly job and the integration tests run these. Each must return zero rows. A non-empty result raises a JOB_FAILED notification to System Admin.

```sql
-- Asset holder and status agree with open Assignment or live Loan
SELECT a.id, a.tag FROM assets a
LEFT JOIN assignments s ON s.asset_id = a.id AND s.returned_at IS NULL
LEFT JOIN loans l ON l.asset_id = a.id
  AND (l.status IN ('ACTIVE','EXTENDED','OVERDUE') OR (l.status = 'LOST' AND a.loss_review_pending))
WHERE (a.status = 'ASSIGNED' AND (s.id IS NULL OR a.current_holder_id IS DISTINCT FROM s.user_id))
   OR (a.status = 'ON_LOAN'  AND (l.id IS NULL OR a.current_holder_id IS DISTINCT FROM l.borrower_id))
   OR (a.status NOT IN ('ASSIGNED','ON_LOAN','IN_REPAIR') AND a.current_holder_id IS NOT NULL)
   OR (a.status <> 'ASSIGNED' AND s.id IS NOT NULL AND a.status <> 'IN_REPAIR');

-- Stock levels equal the sum of the ledger (FULL JOIN also catches a level with no movements
-- and movements with no level row)
SELECT coalesce(l.id, m.stock_location_id) AS ref
FROM stock_levels l
FULL JOIN (SELECT item_model_id, stock_location_id, sum(quantity) q
             FROM stock_movements GROUP BY 1, 2) m
  ON m.item_model_id = l.item_model_id AND m.stock_location_id = l.stock_location_id
WHERE coalesce(m.q, 0) <> coalesce(l.quantity, 0);

-- Seat counter equals open seats
SELECT s.id FROM software_licenses s
WHERE s.seats_assigned <> (SELECT count(*) FROM license_seats x
                            WHERE x.license_id = s.id AND x.revoked_at IS NULL);

-- The disposal flag agrees with the open Disposal
SELECT a.id FROM assets a
WHERE a.disposal_pending <> EXISTS (SELECT 1 FROM disposals x
                                    WHERE x.asset_id = a.id AND x.status IN ('PROPOSED','APPROVED'));

-- A REVERSED receipt leaves no asset pointing at it, and an ORDERED asset has no holder
SELECT a.id FROM assets a
JOIN goods_receipt_lines g ON g.id = a.goods_receipt_line_id
JOIN goods_receipts r ON r.id = g.goods_receipt_id
WHERE r.status = 'REVERSED';
```

#### 4.6.10 Constraints for the added entities

```sql
-- AssetHistory is append-only, like AuditLog and StockMovement
CREATE TRIGGER asset_history_no_update_delete
  BEFORE UPDATE OR DELETE ON asset_history
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
REVOKE UPDATE, DELETE, TRUNCATE ON asset_history FROM PUBLIC;

-- Comment belongs to exactly one thread, and is append-only
ALTER TABLE comments ADD CONSTRAINT ck_comments_one_parent CHECK (
  (request_id IS NOT NULL)::int + (ticket_id IS NOT NULL)::int = 1);
CREATE TRIGGER comments_no_update_delete
  BEFORE UPDATE OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- StockAdjustment: a non-zero delta, one adjustment per count line, one movement per adjustment
ALTER TABLE stock_adjustments ADD CONSTRAINT ck_stock_adjustments_delta CHECK (delta <> 0);
CREATE UNIQUE INDEX uq_stock_adjustments_count_line ON stock_adjustments (stock_count_line_id)
  WHERE stock_count_line_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_movements_adjustment ON stock_movements (stock_adjustment_id)
  WHERE stock_adjustment_id IS NOT NULL;

-- A movement is reversed at most once, a reversal is an ADJUST, and it cannot reverse itself
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_reversal CHECK (
  reverses_movement_id IS NULL OR (type = 'ADJUST' AND reverses_movement_id <> id));
CREATE UNIQUE INDEX uq_stock_movements_reverses ON stock_movements (reverses_movement_id)
  WHERE reverses_movement_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_adjustments_reverses ON stock_adjustments (reverses_movement_id)
  WHERE reverses_movement_id IS NOT NULL;

-- One open physical audit per location, one scan per tag per audit
CREATE UNIQUE INDEX uq_asset_audits_open ON asset_audits (location_id) WHERE status = 'OPEN';
CREATE UNIQUE INDEX uq_asset_audit_scans_client ON asset_audit_scans (asset_audit_id, client_scan_id)
  WHERE client_scan_id IS NOT NULL;

-- One non-cancelled stock count per location and month
CREATE UNIQUE INDEX uq_stock_counts_month ON stock_counts (stock_location_id, period_month)
  WHERE status <> 'CANCELLED';

-- Transfers, voids and reversals
ALTER TABLE asset_transfers ADD CONSTRAINT ck_asset_transfers_target CHECK (
  (kind = 'HOLDER_TRANSFER' AND ((to_user_id IS NOT NULL) <> (to_location_id IS NOT NULL)))
  OR (kind = 'LOCATION_MOVE' AND to_location_id IS NOT NULL AND to_user_id IS NULL));
ALTER TABLE asset_transfers ADD CONSTRAINT ck_asset_transfers_reason CHECK (char_length(btrim(reason)) >= 10);
CREATE TRIGGER asset_transfers_no_update_delete
  BEFORE UPDATE OR DELETE ON asset_transfers
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- Quotes: at most one selected, at most 3 per purchase request
CREATE UNIQUE INDEX uq_purchase_quotes_selected ON purchase_quotes (purchase_request_id) WHERE is_selected;
CREATE OR REPLACE FUNCTION trg_purchase_quotes_max3() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF (SELECT count(*) FROM purchase_quotes WHERE purchase_request_id = NEW.purchase_request_id) >= 3 THEN
    RAISE EXCEPTION 'constraint "ck_purchase_quotes_max3": a purchase request holds at most 3 quotes'
      USING ERRCODE = '23514', CONSTRAINT = 'ck_purchase_quotes_max3';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_quotes_max3 BEFORE INSERT ON purchase_quotes
  FOR EACH ROW EXECUTE FUNCTION trg_purchase_quotes_max3();

-- Vendor returns, license renewals, reassignments, imports, snapshots
ALTER TABLE vendor_returns ADD CONSTRAINT ck_vendor_returns CHECK (
  quantity > 0 AND (status <> 'CREDITED' OR (debit_note_ref IS NOT NULL AND credit_amount IS NOT NULL))
  AND (credit_amount IS NULL OR credit_amount >= 0));
CREATE UNIQUE INDEX uq_license_renewals_pending ON license_renewals (license_id)
  WHERE status = 'PENDING_APPROVAL';
ALTER TABLE leaver_reassignments ADD CONSTRAINT ck_leaver_reassignments CHECK (
  (status <> 'DONE' OR (done_by_id IS NOT NULL AND done_at IS NOT NULL))
  AND (to_user_id IS NULL OR to_user_id <> from_user_id));
CREATE UNIQUE INDEX uq_leaver_reassignments_item ON leaver_reassignments
  (employee_event_id, kind, entity_type, entity_id);
ALTER TABLE import_batches ADD CONSTRAINT ck_import_batches CHECK (
  total_rows >= 0 AND rejected >= 0 AND to_create >= 0 AND to_update >= 0 AND rejected <= total_rows
  AND (status <> 'APPLIED' OR (applied_by_id IS NOT NULL AND applied_at IS NOT NULL AND rejected = 0 AND NOT dry_run)));
CREATE UNIQUE INDEX uq_import_batches_applied_file ON import_batches (entity, file_hash) WHERE status = 'APPLIED' AND NOT dry_run;
ALTER TABLE import_row_errors ADD CONSTRAINT ck_import_row_errors CHECK (row_number >= 2);
CREATE UNIQUE INDEX uq_year_end_snapshots_year ON year_end_snapshots (fiscal_year_start);
CREATE TRIGGER year_end_snapshots_no_update_delete
  BEFORE UPDATE OR DELETE ON year_end_snapshots
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- Loan pool flag only on pool-eligible categories is checked in AssetLifecycleService (needs a join), and by test.
```

The `forbid_modification()` function is the one defined in 4.6.6. The reset procedure in 4.6.15 disables all of these triggers and must list these tables.

#### 4.6.11 Audit hash chain

Goal: any edit, deletion or insertion of an audit row in the middle of the chain is detected by the verifier, provided the attacker does not hold the hash key (see "What verification proves" below). The design uses one single-row table, `audit_chain_head`, locked inside the business transaction. A pg advisory lock was considered and not chosen, because the row lock is visible in the schema, is released on commit or rollback with no extra code, and is easy to test.

Decision 10 fixes three points that the earlier text got wrong. First, `created_at` is generated by the application (UTC, millisecond precision) and passed in the INSERT, so the hash covers the exact stored value. Second, `row_hash` is computed by the application over the exact values it stores. Third, the database trigger only verifies `prev_hash` against `audit_chain_head` and the sequence, and advances the head; it does not compute hashes. The application role has no UPDATE right on the head, so locking it needs a small definer function.

```sql
-- The dedicated counter is audit_chain_head.last_sequence. A Postgres SEQUENCE is not used because
-- sequences do not roll back and would leave gaps that look like deleted rows.
CREATE TABLE audit_chain_head (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),   -- exactly one row
  last_sequence bigint  NOT NULL,
  last_hash     char(64) NOT NULL
);
INSERT INTO audit_chain_head VALUES (true, 0, repeat('0', 64));

-- Set when the retention job purges the oldest rows, so the verifier knows where the chain now starts
CREATE TABLE audit_chain_anchor (
  sequence  bigint PRIMARY KEY,
  row_hash  char(64) NOT NULL,
  purged_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Retention years for the purge trigger. Filled from Setting retention.auditYears. Only ims_owner writes it.
CREATE TABLE audit_retention_config (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  retention_years int NOT NULL CHECK (retention_years >= 1)
);
INSERT INTO audit_retention_config VALUES (true, 7);

-- Lock the chain and return its head. FOR UPDATE needs the UPDATE privilege, which ims_app does not
-- hold on the table, so the app calls this definer function instead of selecting the head itself.
CREATE OR REPLACE FUNCTION audit_chain_lock()
  RETURNS TABLE (last_sequence bigint, last_hash char(64))
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT h.last_sequence, h.last_hash FROM public.audit_chain_head h WHERE h.id FOR UPDATE
$$;
REVOKE ALL ON FUNCTION audit_chain_lock() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_chain_lock() TO ims_app;

-- Guard: the insert must continue the chain exactly. It checks the sequence and prev_hash against the
-- head and advances the head. It does not compute or check row_hash (the database does not hold the key).
CREATE OR REPLACE FUNCTION audit_chain_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE h public.audit_chain_head%ROWTYPE;
BEGIN
  SELECT * INTO h FROM public.audit_chain_head WHERE id FOR UPDATE;   -- re-entrant: the app already holds it
  IF NEW.sequence <> h.last_sequence + 1 OR NEW.prev_hash <> h.last_hash THEN
    RAISE EXCEPTION 'constraint "trg_audit_chain_order": audit chain out of order (expected % after %)',
      h.last_sequence + 1, h.last_hash
      USING ERRCODE = '23514', CONSTRAINT = 'trg_audit_chain_order';
  END IF;
  UPDATE public.audit_chain_head SET last_sequence = NEW.sequence, last_hash = NEW.row_hash WHERE id;
  RETURN NEW;
END $$;

CREATE TRIGGER audit_logs_chain_guard BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_chain_guard();
```

Privileges on these tables and functions are in 4.6.13. A test checks that `ims_app` cannot UPDATE `audit_chain_head` directly, and that a forged `search_path` cannot change what the two definer functions touch.

How AuditService writes a row, as the last statements of the business transaction, so the lock is held for the shortest time. The service joins the business transaction through the shared transaction context (4.6.12), so the audit row and the change commit or roll back together:

```sql
BEGIN;
  -- ... the business changes ...
  SELECT last_sequence, last_hash FROM audit_chain_lock();        -- serialises all audit writers
  -- app: sequence   = last_sequence + 1, read under the lock
  -- app: created_at = now in UTC, truncated to milliseconds, as an ISO 8601 string with 3 decimals
  -- app: canonical  = JSON with sorted keys of the fields listed below, using exactly the values to be stored
  -- app: row_hash   = hex(HMAC-SHA-256(AUDIT_HMAC_KEY, prev_hash || canonical))
  INSERT INTO audit_logs (sequence, created_at, actor_type, actor_id, actor_name, job_name, on_behalf_of_id,
    session_id, correlation_id, action, outcome, entity_type, entity_id, reason, "before", "after",
    ip, user_agent, request_id, prev_hash, row_hash)
  VALUES ($sequence, $created_at, ... , $prev_hash, $row_hash);   -- the guard trigger checks and advances the head
COMMIT;
```

Canonical content for the hash: the fields `sequence`, `createdAt` (ISO 8601 UTC with exactly 3 decimals, for example `2026-12-17T09:30:15.123Z`), `actorType`, `actorId`, `jobName`, `onBehalfOfId`, `sessionId`, `correlationId`, `action`, `outcome`, `entityType`, `entityId`, `reason`, `before`, `after`, `ip`, `userAgent` and `requestId`, as JSON with keys sorted and nulls written as null. `actorName` is left out on purpose, so anonymisation does not break the chain. Personal data is masked before it reaches `before` and `after` (4.3 AuditLog), so nothing hashed ever needs scrubbing. If the transaction rolls back, the sequence number and the head change roll back with it, so there are no gaps. Any gap the verifier finds means a row was removed. A test writes a row, reads it back and recomputes the hash from the stored values; it must match to the last digit.

Write volume. Every audit write takes the one head lock, so slow transactions queue. Rows for DENIED attempts and failed logins are written in their own short transaction after the business transaction has rolled back, never while it still holds the head lock. Repeated denied rows from one actor within one minute are merged into one row carrying a counter in `after`. Sensitive reads are logged as ordinary rows but batched per request.

Verification, run by the `audit-verify` job (FR-AUD-021). It streams rows in sequence order in batches of 10,000, recomputes `rowHash` with the same canonical function and key, and compares:

```sql
-- Link and gap check in SQL. The job also recomputes every rowHash in code.
SELECT sequence
FROM (
  SELECT sequence, prev_hash,
         lag(sequence) OVER w AS prev_seq,
         lag(row_hash) OVER w AS prev_row_hash
  FROM audit_logs
  WINDOW w AS (ORDER BY sequence)
) t
WHERE (prev_seq IS NOT NULL AND (sequence <> prev_seq + 1 OR prev_hash <> prev_row_hash));

-- The first remaining row must link to the anchor (or to 64 zeros when nothing was purged)
SELECT l.sequence
FROM audit_logs l
WHERE l.sequence = (SELECT min(sequence) FROM audit_logs)
  AND l.prev_hash <> COALESCE((SELECT row_hash FROM audit_chain_anchor ORDER BY sequence DESC LIMIT 1),
                              repeat('0', 64));

-- The head must equal the last row
SELECT 1 FROM audit_chain_head h, (SELECT max(sequence) s FROM audit_logs) m WHERE h.last_sequence <> m.s;
```

What verification proves. Because the hash is keyed with `AUDIT_HMAC_KEY`, which lives in the environment or a secret store and not in the database, a person who can only write to the database cannot recompute valid hashes for edited rows. Someone who holds both the database and the key could rewrite the whole chain, and deleting the newest rows and rewinding the head would not show in the chain alone. To cover that, the `audit-verify` job also exports the current head (sequence, hash, date) once a day to a place the database administrator cannot write, either an append-only file shipped off the server or an email to every Super Admin, and the verifier compares the stored head with the last export. The SRS therefore claims detection of edits, deletions and insertions by anyone without the key, and detection of rewind by comparison with the exported head. It does not claim protection against an attacker who controls the key, the database and the exported heads together.

Purge: before the yearly purge deletes rows older than the retention (Setting `retention.auditYears`, copied into `audit_retention_config`), the retention job inserts the last row to be purged into `audit_chain_anchor` in the same transaction, then deletes in batches from the lowest sequence. The verifier then starts at the first remaining row and trusts the anchor. The purge is a retention job (`audit-purge`, in the job table of 5.4), not a delete feature of the application. Tests: edit one row as `ims_owner` with the trigger disabled and expect the job to report the exact sequence; delete a middle row; insert a forged row; all three must raise AUDIT_CHAIN_BROKEN. A purge with an anchor still verifies.

#### 4.6.12 Prisma limits, raw SQL writes and transactions

Prisma's schema language cannot express partial indexes, expression indexes, CHECK constraints, triggers, functions or roles. The rules for living with that:

| Topic | Rule |
| --- | --- |
| Where raw objects live | Only in migrations named `<timestamp>_integrity_constraints` (4.6). One name pattern, always created after the table-creating migration. The repository tree in section 9 uses the same pattern. |
| Changing a column on a constrained table | Run `prisma migrate dev --create-only`, open the generated SQL, delete any `DROP INDEX`, `DROP CONSTRAINT` or `DROP TRIGGER` statement for an object whose name starts with `uq_`, `ix_`, `ck_` or `trg_`, then apply. Prisma does not know these objects and proposes to drop them. |
| CI guard | A CI step greps every migration file for `DROP INDEX`, `DROP CONSTRAINT` and `DROP TRIGGER` on those prefixes and fails the build unless the file also re-creates the object. A second step runs `prisma migrate deploy` on an empty database and runs the constraint tests. |
| Shadow database | `prisma migrate dev` needs a shadow database. It is created by the same bootstrap script as the real one (4.6.13), so the extensions and the roles exist. `ims_owner` has `CREATEDB` only in development. |
| Writes Prisma cannot do | Prisma `upsert` and `findUnique` cannot target a partial unique index. Writes that depend on one use `$queryRaw` with `INSERT ... ON CONFLICT (columns) WHERE predicate DO UPDATE` or `DO NOTHING RETURNING`, repeating the exact predicate of the index. These are: settings (`uq_settings_global`, `uq_settings_category`), license seats (`uq_license_seats_open_user`, `uq_license_seats_open_dept`), loan reservations (`uq_loan_reservations_waiting`), assignments and loans (4.6.1), notifications (`ON CONFLICT (user_id, dedupe_key) DO NOTHING`), tag numbers (4.6.7). Each has a parallel-call test. |
| `updated_at` | Prisma's `@updatedAt` is client side. Every raw `UPDATE` and `INSERT ... ON CONFLICT DO UPDATE` sets `updated_at = now()` itself. |
| BigInt | `AuditLog.sequence` and `TagSequence.nextValue` come back from Prisma as `bigint`, which Nest's JSON serialiser cannot write. A global interceptor converts bigint to string. |
| One transaction for business change and audit row | A `PrismaService.runInTx(fn)` helper opens an interactive transaction and stores the transaction client in request-scoped context (nestjs-cls). Repositories and AuditService read the client from that context, so no service passes `tx` by hand and the audit row is always in the same transaction. Interactive transactions use `maxWait` and `timeout` of 15 s, `lock_timeout` is 10 s, and the connection pool has at least 10 connections, because all writers queue on the audit head row. A lock or transaction timeout rolls the whole business action back and returns 503 `SERVICE_BUSY`; no audit gap remains. |
| Tag numbers | The tag counter row (`tag_sequences`) is the numbering mechanism. It is a table row, not a database sequence (4.6.7). |

#### 4.6.13 Database roles and grants

Three database roles separate duties. The bootstrap script is `docker/initdb/00-roles.sql` and runs once, as a superuser, before the first migration, in development, test and every deployment. Passwords are psql variables and come from the environment, never from the repository. The migration then ends with the explicit grants.

```sql
-- docker/initdb/00-roles.sql  (psql -v owner_password=... -v app_password=... -v retention_password=...)
CREATE ROLE ims_owner     LOGIN PASSWORD :'owner_password';
CREATE ROLE ims_app       LOGIN PASSWORD :'app_password'       NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE ims_retention LOGIN PASSWORD :'retention_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE ims OWNER ims_owner;
\connect ims
REVOKE ALL ON DATABASE ims FROM PUBLIC;
GRANT CONNECT ON DATABASE ims TO ims_app, ims_retention;
ALTER SCHEMA public OWNER TO ims_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ims_app, ims_retention;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- Every table and sequence the owner creates later is usable by the app
ALTER DEFAULT PRIVILEGES FOR ROLE ims_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ims_app;
ALTER DEFAULT PRIVILEGES FOR ROLE ims_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ims_app;
```

```sql
-- End of the integrity migration, run as ims_owner by prisma migrate deploy
-- Append-only tables: take back what the default privileges gave to ims_app
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs, stock_movements, asset_history, comments,
  asset_transfers, year_end_snapshots FROM ims_app;
-- The chain tables are not writable by the app at all. Reads go through audit_chain_lock().
REVOKE ALL ON audit_chain_head, audit_chain_anchor, audit_retention_config FROM ims_app;
GRANT SELECT ON audit_chain_head, audit_chain_anchor, audit_retention_config TO ims_app;
-- Retention role: purge old audit rows, anonymise actor_name, write anchors, nothing else
GRANT SELECT, DELETE ON audit_logs TO ims_retention;
GRANT UPDATE (actor_name) ON audit_logs TO ims_retention;
GRANT SELECT, INSERT ON audit_chain_anchor TO ims_retention;
GRANT SELECT ON audit_chain_head, audit_retention_config TO ims_retention;
```

Connection strings, one per role: `DATABASE_URL` is `ims_app` (the API and all jobs except the next two), `DATABASE_OWNER_URL` is `ims_owner` (migrations and the reset path of 4.6.15 only; it is not deployed to production application servers), `DATABASE_RETENTION_URL` is `ims_retention` (the `audit-purge` job and the actor-name anonymisation step only). The `audit-purge` job (yearly, `ims_retention`) is added to the job table in 5.4. Tests: `ims_app` cannot UPDATE, DELETE or TRUNCATE the append-only tables or write the chain tables; `ims_retention` cannot read business tables or delete rows younger than the retention.

#### 4.6.14 Unique-violation handling and error mapping

Rules (decision 11):

1. Never run another statement in a transaction after a failed one. PostgreSQL aborts the transaction and answers 25P02 to everything until rollback.
2. For races that matter (AC-04, AC-35 holder display, seats, reservations, settings, notifications) use `INSERT ... ON CONFLICT ... DO NOTHING RETURNING`, and if no row is returned, run a `SELECT` in the same, still healthy, transaction. Or wrap the statement in a `SAVEPOINT`, roll back to it on error and then read.
3. Otherwise let the error abort the transaction, roll back, and if details are needed read them in a new read-only transaction.
4. Map errors by constraint name, not by custom SQLSTATE codes. Every `RAISE EXCEPTION` in a trigger sets `CONSTRAINT = '<name>'` and starts its message with `constraint "<name>"`. One helper, `mapDbError(err)`, reads the constraint name from the Prisma error meta when present and otherwise from the message text with the pattern `constraint "([a-z0-9_]+)"`, and looks it up in the table below. An unknown name returns 500 and logs the name.

| Constraint name | API result | `details` |
| --- | --- | --- |
| `uq_assignments_open_per_asset`, `uq_assignment_vs_loan` | 409 `CONFLICT` | `holder` (name, since), read as in rule 2 |
| `uq_loans_live_per_asset`, `uq_loan_vs_assignment`, `uq_loans_reservation` | 409 `CONFLICT` | `holder` or `reservationId` |
| `ck_disposal_pending_block`, `uq_disposals_open_per_asset` | 409 `DISPOSAL_PENDING` | `disposalId` |
| `ck_stock_levels_quantity_nonneg`, `ck_stock_movements_qty` | 409 `INSUFFICIENT_STOCK` | `available`, `requested` |
| `ck_licenses_seats` | 409 `NO_FREE_SEAT` | `seatsBought`, `seatsAssigned` |
| `uq_license_seats_open_user`, `uq_license_seats_open_dept`, `uq_loan_reservations_waiting`, `uq_employee_events_leaver`, `uq_stock_counts_open`, `uq_stock_counts_month`, `uq_asset_audits_open`, `uq_license_renewals_pending`, `uq_stock_movements_reverses`, `uq_stock_adjustments_reverses`, `uq_purchase_quotes_selected`, `uq_import_batches_applied_file`, `uq_approvals_one_override` | 409 `CONFLICT` | `field` from a fixed map, for example `userId` |
| any `uq_*_name`, `uq_*_code`, `uq_roles_code`, `uq_categories_tag_prefix`, `uq_item_models_sku`, `uq_assets_model_serial` | 409 `CONFLICT` | `field` (for example `name`, `serial`) |
| `ck_purchase_quotes_max3`, `ck_asset_transfers_reason`, other `ck_*` that a service did not catch first | 422 `BUSINESS_RULE` | `rule` from a fixed map to a BR id, or `VALIDATION_FAILED` when no BR applies |
| `trg_append_only` | 500 (a bug), alert raised | none |
| `trg_audit_chain_order` | 500, AUDIT_CHAIN_BROKEN alert to System Admin and Super Admin | `expected` sequence |
| Prisma P2002 on a column unique (`email`, `employee_code`, `tag`, `number`) | 409 `CONFLICT` | `field` from `meta.target` |

A table-driven test creates each violation through the API and asserts the status, code and `details`.

#### 4.6.15 Seed and test reset without truncating the audit log

`audit_logs` can never be truncated by the application, by `ims_app` or by a superuser who has not first disabled the triggers, and `audit_chain_head` must go back to (0, 64 zeros) whenever the log is emptied, or the next audit insert fails with "out of order". The reset therefore has its own path:

- It runs as `ims_owner` through `DATABASE_OWNER_URL`, in one transaction, from `api/db/reset.sql`. It never runs as `ims_app` and never as `ims_retention`.
- It is forbidden in production. The script refuses unless `NODE_ENV` is development, test or demo (the runner passes it with `SET LOCAL ims.environment`), and the owner connection string is not present on production application servers, so both checks must be defeated.
- It disables the immutability triggers, truncates every table, resets the chain head and enables the triggers again, all inside the one transaction.

```sql
BEGIN;
DO $$ BEGIN
  IF current_user <> 'ims_owner' THEN
    RAISE EXCEPTION 'reset must run as ims_owner';
  END IF;
  IF coalesce(current_setting('ims.environment', true), '') NOT IN ('development','test','demo') THEN
    RAISE EXCEPTION 'reset is forbidden outside development, test and demo';
  END IF;
END $$;

-- Disable every user trigger on the append-only tables (immutability and the chain guard)
ALTER TABLE audit_logs        DISABLE TRIGGER USER;
ALTER TABLE stock_movements   DISABLE TRIGGER USER;
ALTER TABLE asset_history     DISABLE TRIGGER USER;
ALTER TABLE comments          DISABLE TRIGGER USER;
ALTER TABLE asset_transfers   DISABLE TRIGGER USER;
ALTER TABLE year_end_snapshots DISABLE TRIGGER USER;

-- Truncate every application table except Prisma's migration history and the chain bookkeeping
DO $$
DECLARE t text;
BEGIN
  SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO t
  FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename NOT IN ('_prisma_migrations', 'audit_chain_head', 'audit_retention_config');
  EXECUTE 'TRUNCATE ' || t || ' RESTART IDENTITY CASCADE';
END $$;

UPDATE audit_chain_head SET last_sequence = 0, last_hash = repeat('0', 64);

ALTER TABLE audit_logs        ENABLE TRIGGER USER;
ALTER TABLE stock_movements   ENABLE TRIGGER USER;
ALTER TABLE asset_history     ENABLE TRIGGER USER;
ALTER TABLE comments          ENABLE TRIGGER USER;
ALTER TABLE asset_transfers   ENABLE TRIGGER USER;
ALTER TABLE year_end_snapshots ENABLE TRIGGER USER;
COMMIT;
```

`pnpm db:reset` runs migrations (`migrate deploy`), then this script, then the seed as `ims_app`. Integration test files call the same script from their global setup (`ims_test_reset`) in the test database. When `NODE_ENV=demo`, the System Admin reset action in the jobs console calls the same script through the owner connection; it is not offered in any other environment. The daily audit head export file (4.6.11) is not touched by the reset, so a reset after a verified export is visible to the verifier as a rewind and must be recorded by a note in the export. In tests the export step is off.

### 4.7 Indexing strategy

Prisma `@@index` declares plain B-tree indexes. Partial, expression, GIN and trigram indexes go in the raw SQL migration. Foreign key columns not listed below still get a plain index when they are used in joins.

| Query | Table | Index | Type |
| --- | --- | --- | --- |
| Asset by tag (scan, search, QR) | assets | `tag` (unique) | B-tree unique |
| Asset search by tag, serial or model text | assets, item_models | `gin (tag gin_trgm_ops)`, `gin (serial gin_trgm_ops)`, `gin (name gin_trgm_ops)` on item_models | GIN trigram (requires `pg_trgm`) |
| Assets by status | assets | `(status, item_model_id)` | B-tree |
| Assets by holder (My items, team view) | assets | `(current_holder_id) WHERE current_holder_id IS NOT NULL` | Partial B-tree |
| Assets by location (floor, room) | assets | `(location_id, status)` | B-tree |
| Assets by model or category | assets | `(item_model_id)`; item_models `(category_id)` | B-tree |
| Warranty ending job | assets | `(warranty_end) WHERE status NOT IN ('DISPOSED','RETIRED')` | Partial B-tree |
| Custom field filters | assets, item_models, software_licenses | `(custom_fields jsonb_path_ops)` | GIN |
| Open assignments by user | assignments | `(user_id) WHERE returned_at IS NULL` | Partial B-tree |
| Assignment history of an asset | assignments | `(asset_id, assigned_at DESC)` | B-tree |
| Loans by borrower | loans | `(borrower_id, status)` | B-tree |
| Overdue job | loans | `(due_at) WHERE status IN ('ACTIVE','EXTENDED','OVERDUE')` | Partial B-tree |
| Reservation queue | loan_reservations | `(item_model_id, queued_at) WHERE status = 'WAITING'` | Partial B-tree |
| Requests by requester | requests | `(requester_id, status, created_at DESC)` | B-tree |
| Requests by status (work queue) | requests | `(status, urgent, created_at)` | B-tree |
| Requests by employee event | requests | `(employee_event_id)` | B-tree |
| Approvals inbox | approvals | `(approver_id, status) WHERE status = 'PENDING'` | Partial B-tree |
| Approvals of a subject | approvals | `(subject_type, subject_id, step_order)` | B-tree, also unique with `attempt` |
| Escalation job | approvals | `(activated_at) WHERE status = 'PENDING'` | Partial B-tree |
| Active delegations | delegations | `(delegate_id, starts_at, ends_at) WHERE revoked_at IS NULL` | Partial B-tree |
| Notifications, unread per user | notifications | `(user_id, created_at DESC) WHERE read_at IS NULL` | Partial B-tree |
| Notification de-duplication | notifications | `(user_id, dedupe_key)` unique | B-tree unique |
| Audit by entity | audit_logs | `(entity_type, entity_id, created_at DESC)` | B-tree |
| Audit by actor and date | audit_logs | `(actor_id, created_at DESC)`; `(created_at)` BRIN for range and purge | B-tree, BRIN |
| Audit by correlation | audit_logs | `(correlation_id)` | B-tree |
| Audit by action | audit_logs | `(action, created_at DESC)` | B-tree |
| Audit chain order | audit_logs | `(sequence)` unique | B-tree unique |
| Stock by item and location | stock_levels | `(item_model_id, stock_location_id)` unique | B-tree unique |
| Low stock scan | stock_levels | `(stock_location_id)` and join on item_models.reorder_point | B-tree |
| Stock movements by item, location, date | stock_movements | `(item_model_id, stock_location_id, occurred_at DESC)`; `(occurred_at)` BRIN | B-tree, BRIN |
| Movements by reference | stock_movements | `(goods_receipt_line_id)`, `(request_id)` | B-tree |
| Seats by license (open) | license_seats | `(license_id) WHERE revoked_at IS NULL` | Partial B-tree |
| Seats by user (open) | license_seats | `(user_id) WHERE revoked_at IS NULL` | Partial B-tree |
| Renewal job | software_licenses | `(renewal_date) WHERE archived_at IS NULL` | Partial B-tree |
| Tickets by asset | maintenance_tickets | `(asset_id, opened_at DESC)` | B-tree |
| Tickets by status and assignee | maintenance_tickets | `(status, priority)`, `(assignee_id) WHERE status NOT IN ('CLOSED','CANCELLED')` | B-tree, partial |
| Preventive schedule job | maintenance_schedules | `(next_due_date) WHERE active` | Partial B-tree |
| Purchase requests by status | purchase_requests | `(status, created_at DESC)`, `(requester_id)` | B-tree |
| PO lines by request line | purchase_order_lines | `(purchase_request_line_id)`, `(purchase_order_id)` | B-tree |
| Users by department, manager (team scope) | users | `(manager_id)`, `(department_id)`, `(status)` | B-tree |
| User search | users | `gin (name gin_trgm_ops)`; email unique | GIN trigram |
| Location subtree | locations | `(path text_pattern_ops)`, `(parent_id)` | B-tree |
| Clearance checklist | clearance_lines | `(employee_event_id, status)` | B-tree |
| Attachments by owner | attachments | `(owner_type, owner_id)` | B-tree |
| Refresh token lookup | refresh_tokens | `(token_hash)` unique, `(user_id)`, `(family_id)` | B-tree |
| Asset timeline | asset_history | `(asset_id, occurred_at DESC)` | B-tree |
| Comment thread | comments | `(request_id, created_at)`, `(ticket_id, created_at)` | B-tree |
| Pending adjustments | stock_adjustments | `(status, created_at) WHERE status = 'PENDING_APPROVAL'` | Partial B-tree |
| Job run log | job_runs | `(job_name, started_at DESC)` | B-tree |
| Audit scans | asset_audit_scans | `(asset_audit_id, result)` | B-tree |
| Transfers of an asset | asset_transfers | `(asset_id, occurred_at DESC)`, `(bulk_batch_id)` | B-tree |
| Contracts ending (HR alert, LEAVER job) | users | `(contract_ends_at) WHERE employment_type <> 'EMPLOYEE' AND status <> 'INACTIVE'` | Partial B-tree |
| Reclaim candidates | license_seats | `(license_id, last_used_at) WHERE revoked_at IS NULL` | Partial B-tree |
| Open vendor returns | vendor_returns | `(status) WHERE status IN ('OPEN','SENT')`, `(goods_receipt_line_id)` | Partial B-tree |
| Quotes of a purchase request | purchase_quotes | `(purchase_request_id)` | B-tree |
| Renewals of a license | license_renewals | `(license_id, created_at DESC)` | B-tree |
| Leaver checklist of reassignments | leaver_reassignments | `(employee_event_id, status)` | B-tree |
| Import history and errors | import_batches, import_row_errors | `(kind, status, created_at DESC)`; `(import_batch_id, row_number)` | B-tree |
| Notification inbox | notifications | `(user_id, created_at DESC) WHERE dismissed_at IS NULL` | Partial B-tree |
| My sessions | refresh_tokens | `(user_id, last_activity_at DESC) WHERE revoked_at IS NULL` | Partial B-tree |

Trigram index prerequisite: `CREATE EXTENSION IF NOT EXISTS pg_trgm;`. At the target size of about 2,000 assets, these indexes meet the NFR of list pages under 1 second. Index choices are reviewed with `EXPLAIN ANALYZE` on the full seed.

### 4.8 Data retention, archiving and anonymisation

| Data | Treatment | Rule |
| --- | --- | --- |
| Master data (Category, CustomFieldDefinition, ItemModel, Vendor, Location, Department, Role, Kit, StockLocation, SoftwareLicense, RequestType, ApprovalRule) | Soft delete | Set `archivedAt`. Hidden from pickers and lists by default and shown with an "include archived" filter. Existing records keep their references. Archive is refused if active dependants exist (AC-30). |
| Asset | Never deleted, never archived | Ends as DISPOSED. Kept forever. |
| Assignment, Loan, LoanReservation | Never deleted | History kept after asset disposal and after user anonymisation. |
| StockMovement, StockCount, StockCountLine | Never deleted | The ledger is append-only. |
| LicenseSeat | Never deleted | Revoked seats stay as history. |
| Request, RequestLine, Approval, Delegation | Never deleted | Cancelled and rejected rows are kept. |
| MaintenanceTicket, MaintenanceSchedule | Never deleted | Schedules are deactivated, not deleted. |
| PurchaseRequest, PurchaseOrder, GoodsReceipt and lines | Never deleted | Cancelled documents are kept. |
| Disposal | Never deleted | Kept forever for audit. |
| EmployeeEvent, ClearanceLine | Never deleted | |
| User | Deactivated, never deleted | Status INACTIVE. Personal fields anonymised after 3 years (below). |
| AuditLog | Kept 7 years (Setting `retention.auditYears`, copied to `audit_retention_config`) | The yearly `audit-purge` job under the `ims_retention` role deletes rows older than the retention, after it writes a chain anchor row (4.6.11). Nothing else may delete. |
| Attachment | Kept with its owner | Files are never deleted while the owner exists. Replacement uploads create a new row. |
| Notification | Deleted 180 days after being read (a dismissed notification counts as read) and 365 days after creation if never read (default, configurable, Setting `retention.notificationReadDays`) | The only routine deletion of business-adjacent data. Audit rows cover the underlying events. |
| RefreshToken, PasswordResetToken | Deleted 30 days after expiry | Security hygiene. |
| AssetHistory, Comment, StockAdjustment, AssetAudit, AssetAuditScan, AssetTransfer | Never deleted | Append-only history. |
| PurchaseQuote, VendorReturn, LicenseRenewal, LeaverReassignment, YearEndSnapshot | Never deleted | Part of the purchasing, license and leaver records. |
| ImportBatch (applied) | Never deleted | The import history keeps its counts. Dry-run batches, their ImportRowError rows and undelivered credentials files are deleted after `import.retentionDays` (14) by `import-cleanup`. The stored source file is never served back. |
| JobRun | Deleted after 12 months | Setting `retention.jobRunMonths`. Operational log only. |
| Setting, TagSequence | Never deleted | Setting changes are audited. |

**Anonymisation job.** Runs monthly (1st of the month, 02:00 Asia/Karachi, job `anonymise-leavers`) and can be triggered on demand. It never accepts an `asOf` date outside development, test and demo. It selects users with `status = 'INACTIVE'`, `leftAt < now() - 3 years` (Setting `retention.leaverAnonymiseYears`) and `anonymisedAt IS NULL`. In one transaction per user it:

| Field | New value |
| --- | --- |
| User.name | `Former employee <employeeCode>` |
| User.email | `<employeeCode>@anonymised.invalid` (keeps the unique constraint satisfied) |
| User.phone | null |
| User.jobTitle | null |
| User.passwordHash | null |
| User.tempPasswordIssuedAt, tempPasswordExpiresAt, tempPasswordIssuedById | null |
| User.deskLocationId | null |
| User.anonymisedAt | now() |
| RefreshToken and PasswordResetToken rows of the user | Deleted |
| Notification rows of the user | Deleted |
| AuditLog.actorName where actorId is the user | Replaced with `Former employee <employeeCode>`. Done on the `DATABASE_RETENTION_URL` connection with `UPDATE audit_logs SET actor_name = $1 WHERE actor_id = $2`. The trigger lets `ims_retention` change `actor_name` only, and no definer function is involved, so `current_user` stays `ims_retention`. Before and after images and ids stay intact because personal data was never stored in them (4.3 AuditLog). |
| Attachments, Requests, Assignments, Loans, tickets, seats | Unchanged. They reference the user by id only, so history remains and now shows the anonymised name. |

`employeeCode`, `departmentId`, `managerId`, `joinedAt` and `leftAt` are kept, because they are needed for asset and cost history and are not directly identifying once the name is gone. The job writes one summary AuditLog row per run listing the user count, not the names. It is idempotent: it skips users already anonymised.

### 4.9 Seed data specification

The seed is a TypeScript script (`api/prisma/seed.ts`) run by `pnpm db:seed`. It loads synthetic data into the delivered system, so the system can be deployed, opened and used at once. "Demo" in this SRS means exactly this: the full system loaded with synthetic seed data. Nothing is mocked and no module is held back.

**How it loads.** The seed does not write tables directly. It calls the application services as the matching demo user (HR creates the people, IT creates and assigns assets, Admin receives goods, and so on), so every business row has a real audit row and the hash chain is intact from the first row. The audit rows carry `actorType` USER and a `requestId` of `seed-<run id>`, and their `createdAt` is the real time of the run. Business dates in the past (purchase dates, request history) are passed to the services through an internal seed context that the API does not expose. It calls `faker.seed(20261217)` once at the start and builds data in a fixed order, so two runs produce the same names, values and relationships. Ids and timestamps are new on every run.

**Modes.** `SEED_MODE` is one of:

| Mode | Content | Used for |
| --- | --- | --- |
| `full` | The complete data set in 4.9.1 to 4.9.12. Default when `NODE_ENV` is development or demo. | The deployed system, local review, performance runs |
| `small` | A small, fast set with the counts in the Small column. Default when `NODE_ENV` is test. | Jest integration tests and CI |
| `none` | Reference data only: roles, permissions and their mappings, settings, categories with custom fields, request types, default approval rules, and the three kits with the item models and license products they name. No assets, stock, seats, people or requests. | Production. Unset fails startup when `NODE_ENV=production` |

`SEED_ASSETS=<n>` overrides the asset count of `full` mode (for example 2000 for the performance run of NFR-PERF-01). One command resets the database: `pnpm db:reset` (migrate deploy, then the reset script of 4.6.15, then the seed). The reset is never run by the seed itself and never truncates `audit_logs` as `ims_app`.

**Safety.** Demo passwords exist only when `NODE_ENV` is `development`, `test` or `demo`. The build refuses to start with the shared demo password when `NODE_ENV=production`. With `SEED_MODE=none` in production, the first two administrators are created once by `pnpm admin:create --role SYSTEM_ADMIN` and `pnpm admin:create --role SUPER_ADMIN`, each for a named person, each with a generated one-time temporary password printed once and `mustChangePassword` true, and never with a default password. The command refuses to run on a database that already has users unless `--force` is passed. In `demo` the `DEMO_MODE` flag shows a banner and a login hint, and the deployed copy must be protected by the operator (basic auth or an IP allow list).

#### 4.9.1 Volumes

| Item | Small | Full |
| --- | --- | --- |
| Users | 30 | 150 |
| Assets | 120 | 1,200 |
| Departments | 10 | 10 |
| Floors | 3 | 3 |
| Rooms | 9 (3 per floor) | 24 (8 per floor) |
| Desks | 36 | 150 (50 per floor) |
| Categories (leaf, asset kind) | 14 | 14 |
| Item models | 20 asset models plus 30 consumables | 30 asset models plus 30 consumables |
| Vendors | 8 | 15 |
| Software subscriptions | 10 | 10 |
| Consumables | 30 | 30 |
| Stock locations | 4 (store plus 3 floor pantries) | 4 |
| Kits | 3 | 3 |
| Request history | 15 completed, 8 in flight | 120 completed, 12 in flight |
| Purchase quotes | 3 (on one purchase request) | 6 |
| Transfers and moves | 2 (1 person to person, 1 location move) | 8 |
| Import batches | 0 | 4 (vendors, locations and opening stock applied, plus one dry run) |
| Loans | 6 (1 overdue) | 25 (1 overdue, 1 flagged lost pending review, 5 active) |
| Tickets | 5 | 30 (8 open) |
| Purchase requests | 4 | 10 |
| Audit rows | Generated by the services during seeding | Same |

#### 4.9.2 Departments and people

The seed creates the 10 departments below. Product teams (`isProductTeam` true) receive the product kit. User counts add up to 30 and 150.

| Department | Product team | Small users | Full users |
| --- | --- | --- | --- |
| Engineering | Yes | 9 | 55 |
| Product | Yes | 3 | 14 |
| Design | Yes | 3 | 12 |
| QA | Yes | 4 | 22 |
| IT | No | 2 | 6 |
| HR | No | 1 | 5 |
| Finance | No | 2 | 6 |
| Admin | No | 2 | 8 |
| Sales | No | 3 | 16 |
| Management | No | 1 | 6 |
| Total |  | 30 | 150 |

Each department has a head (Management has the CEO and CTO as heads of their own offices). Engineering, Product, Design and QA each have 1 team lead per 8 people, who are managers. Every user has a manager. Names, phones and emails come from faker with the locale set to `en` and a Pakistani name list. Employee codes are E0001 upward. Desks are assigned in order on floors 1 to 3; Engineering fills floors 2 and 3, Sales and Admin floor 1.

Admin includes 1 store keeper (role ADMIN_STORE) and 3 office boys who have no account (`passwordHash` null) and appear as `responsibleName` on pantry stock locations (full mode). In small mode the office boys are named in the stock location only.

#### 4.9.3 Locations

| Level | Seed |
| --- | --- |
| Site | HQ |
| Building | Main Building |
| Floors | Floor 1, Floor 2, Floor 3 |
| Rooms (full) | Per floor: Open Office A, Open Office B, Meeting Room 1, Meeting Room 2, Server Room (floor 3 only), Store (floor 1 only), Pantry, Reception or Lounge, filled to 8 per floor |
| Rooms (small) | Per floor: Open Office, Meeting Room, Pantry |
| Desks | `F<floor>-D<nn>`, linked to an open office room |

#### 4.9.4 Categories, tag prefixes and useful lives

| Category (parent > leaf) | Kind | Tag prefix | Life (months) | Data wipe | Managed by |
| --- | --- | --- | --- | --- | --- |
| IT > Computers > Laptop | ASSET | LAP | 36 | Yes | IT_ASSET_MANAGER |
| IT > Computers > Mac | ASSET | MAC | 36 | Yes | IT_ASSET_MANAGER |
| IT > Computers > Desktop tower | ASSET | PC | 36 | Yes | IT_ASSET_MANAGER |
| IT > Peripherals > Monitor | ASSET | MON | 60 | No | IT_ASSET_MANAGER |
| IT > Peripherals > Webcam | ASSET | CAM | 60 | No | IT_ASSET_MANAGER |
| IT > Peripherals > Headset | ASSET | HDS | 60 | No | IT_ASSET_MANAGER |
| IT > Peripherals > Docking station | ASSET | DOC | 60 | No | IT_ASSET_MANAGER |
| IT > Network > Router or switch | ASSET | NET | 60 | Yes | IT_ASSET_MANAGER |
| IT > Office equipment > Printer | ASSET | PRN | 60 | Yes | ADMIN_STORE |
| Furniture > Desk | ASSET | DSK | 84 | No | ADMIN_STORE |
| Furniture > Chair | ASSET | CHR | 84 | No | ADMIN_STORE |
| Facilities > Air conditioner | ASSET | AC | 96 | No | ADMIN_STORE |
| Facilities > Water dispenser | ASSET | WTR | 96 | No | ADMIN_STORE |
| Facilities > Meeting room equipment | ASSET | MTG | 60 | No | ADMIN_STORE |
| Consumables > Pantry | CONSUMABLE | none | none | No | ADMIN_STORE |
| Consumables > Stationery | CONSUMABLE | none | none | No | ADMIN_STORE |
| Consumables > Cleaning and IT supplies | CONSUMABLE | none | none | No | ADMIN_STORE |
| Software > Subscription | LICENSE | none | none | No | IT_ASSET_MANAGER |

Meeting room equipment covers TVs, projectors and conference phones (three item models). Category flags in the seed: `isLoanPoolEligible` is true for Laptop and Mac. `isDeskBound` is true for Desktop tower, Monitor, Desk and Chair. `requiresDataWipe` is true where the Data wipe column says Yes. Salvage percent is 0 for all in the seed, except laptops and Macs at 5. Custom field definitions seeded: Laptop and Mac (ram_gb NUMBER, cpu TEXT, storage_gb NUMBER, os DROPDOWN), Desktop tower (ram_gb, cpu, storage_gb), Monitor (size_inch NUMBER, resolution DROPDOWN), Air conditioner (tonnage NUMBER, inverter BOOLEAN), Software > Subscription for LICENSE (ip_address TEXT, region TEXT, plan_tier TEXT).

#### 4.9.5 Assets

Counts per category. Full mode totals 1,200; small mode totals 120. Item models: 1 to 3 per category; a model carries manufacturer, model number, default cost and `isSerialised`.

| Category | Small | Full | Notes |
| --- | --- | --- | --- |
| Monitor | 28 | 280 | 2 per workstation |
| Desktop tower | 14 | 140 | 1 per workstation |
| Desk | 14 | 140 | One per workstation, not one per desk location (4.9.1 lists 36 and 150 desk locations) |
| Chair | 14 | 140 | One per workstation |
| Webcam | 14 | 140 | |
| Headset | 14 | 140 | |
| Laptop | 8 | 80 | 4 and 20 flagged `isLoanPool` |
| Mac | 4 | 12 | 2 and 8 flagged `isLoanPool` |
| Air conditioner | 4 | 24 | |
| Water dispenser | 2 | 6 | |
| Router or switch | 2 | 36 | Full: 12 network devices plus 24 UPS units (item model under this category) |
| Printer | 1 | 6 | |
| Meeting room equipment | 1 | 16 | 6 TVs, 6 conference phones, 4 projectors in full |
| Docking station | 0 | 40 | |
| Total | 120 | 1,200 | |

Status mix in full mode, approximate and fixed by seed: ASSIGNED 860, IN_STOCK 250, ON_LOAN 5, IN_REPAIR 8, ORDERED 12, LOST 2, RETIRED 38, DISPOSED 25. Pool laptops and Macs are IN_STOCK except 5 ON_LOAN. Purchase dates are spread over the 4 years before the run date; costs are in PKR with realistic values (for example standard laptop PKR 180,000 to 320,000, monitor PKR 28,000 to 55,000, chair PKR 18,000 to 45,000). Warranty ends are 1 to 3 years after purchase; the seed makes 6 assets end within 30 days to demo WARRANTY_ENDING. Tags use the TagSequence statement, so numbering is gap-free per prefix.

#### 4.9.6 Vendors

Small: 8; full: 15. Examples (fictional): a computer hardware dealer, a monitor and peripheral distributor, a furniture maker, an AC dealer and service shop, a stationery supplier, a tea and grocery supplier, a water supplier, a local e-waste dealer, and software resellers or direct vendors for the subscriptions below. Two vendors are flagged `isRepairShop`.

#### 4.9.7 Software subscriptions

Costs are examples to make reports realistic. Full seat counts are shown; small mode scales seats to the small user base (see last column).

| Product | Type | Billing | Cost per seat | Currency | Seats (full) | Assigned (full) | Seats (small) | Assigned (small) | Renewal |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code | PER_SEAT | MONTHLY | 100 | USD | 105 | 103 | 20 | 19 | Monthly, next 1st |
| VPS | SERVER | MONTHLY | 12 | USD | 105 | 103 | 20 | 19 | Monthly, next 1st |
| Jira | PER_SEAT | YEARLY | 85 | USD | 100 | 98 | 18 | 17 | 25 days after the run date |
| Confluence | PER_SEAT | YEARLY | 60 | USD | 100 | 96 | 18 | 18 | 25 days after the run date |
| Slack | PER_SEAT | MONTHLY | 8.75 | USD | 150 | 150 | 30 | 30 | Monthly |
| Stripe | USAGE_BASED | MONTHLY | 0 (usage) | USD | 3 | 3 | 3 | 3 | Monthly |
| GitHub | PER_SEAT | YEARLY | 48 | USD | 80 | 78 | 14 | 13 | 6 days after the run date, inside the last renewal alert window, so LICENSE_RENEWAL fires on the first job run |
| Figma | PER_SEAT | MONTHLY | 15 | USD | 15 | 15 | 4 | 4 | Monthly. All seats used, to demo AC-25 and NO_FREE_SEAT |
| Google Workspace | PER_SEAT | MONTHLY | 7.20 | USD | 150 | 150 | 30 | 30 | Monthly |
| 1Password | PER_SEAT | YEARLY | 36 | USD | 150 | 146 | 30 | 29 | 55 days after the run date |

Stripe has 3 seats for the people who access the dashboard; its charges are usage based and not recorded per seat. USD licenses store `exchangeRateToPkr` 280.00 (Setting default, configurable). VPS custom fields carry `ip_address`, `region` (for example Karachi, Singapore) and `plan_tier`. Every product-team employee (103 in full; 19 in small) holds one Claude Code seat and one VPS seat through the product kit. Slack and Google Workspace seats go to every active employee (150 and 30). 1Password seats go to all but 4 (full) and all but 1 (small). Seat usage is seeded: most seats have `lastUsedAt` within the last 20 days (source CSV), 4 Jira seats in full mode (2 in small) have `lastUsedAt` 75 days before the run date so they appear as reclaim candidates under `license.reclaimDays`, and one Jira seat already has a reclaim notice sent 3 days before the run date. In full mode unused seats stay under 5 percent for every license (Jira 2, Confluence 4, Claude Code and VPS about 2).

#### 4.9.8 Consumables and stock locations

Stock locations: `Central Store` (STORE, Floor 1 store), and `Floor 1 Pantry`, `Floor 2 Pantry`, `Floor 3 Pantry` (PANTRY, responsible name is that floor's office boy). 30 item models, each with a reorder point and unit:

| Group | Items (unit, reorder point at store) |
| --- | --- |
| Pantry, 12 | Tea bags, 100 pack (pack, 20); Sugar (kg, 10); Coffee, instant (jar, 8); Milk powder (kg, 10); Creamer sachets (box, 6); Drinking water bottle, 19 litre (bottle, 30); Paper cups (sleeve, 40); Stirrers (pack, 10); Biscuits (box, 15); Dish soap (bottle, 6); Tissue boxes (box, 30); Hand wash (bottle, 12) |
| Stationery, 10 | A4 paper ream (ream, 40); Ball pens, blue (box, 10); Ball pens, black (box, 10); Markers (box, 6); Notebooks (pcs, 30); Sticky notes (pack, 20); Staple pins (box, 10); File folders (pcs, 50); Whiteboard markers (box, 8); Highlighters (box, 6) |
| Cleaning and IT supplies, 8 | Floor cleaner (bottle, 6); Trash bags (roll, 20); AA batteries (pack, 10); AAA batteries (pack, 10); Toner cartridge, black (pcs, 3); HDMI cable (pcs, 10); USB cable (pcs, 15); Mouse, wired (pcs, 10) |

Floor pantry levels are seeded for the 12 pantry items on all 3 floors, with a reorder point per location equal to a third of the store point. One seeded condition: Tea bags at Floor 2 Pantry have a quantity below its reorder point and no LOW_STOCK alert sent yet, so the daily job raises one for the demo (this is the "low-stock item"). A matching quantity sits at the Central Store, so the store keeper can create the one-click purchase request or a transfer. The ledger holds 90 days of RECEIVE, BULK_ISSUE and ISSUE movements per item that sum exactly to the levels.

#### 4.9.9 Kits

| Kit | Base kit | Linked to | Items |
| --- | --- | --- | --- |
| Standard workstation | none | Admin, HR, Finance, Sales, Management, IT (department links) | 2 Monitor (desk bound), 1 Desktop tower (desk bound), 1 Desk (desk bound), 1 Chair (desk bound), 1 Webcam, 1 Headset |
| Product team kit | Standard workstation | Engineering, Product, Design, QA | Claude Code seat, VPS seat |
| Pool laptop access | none | none (used by loan requests) | 1 Laptop (loan pool) |

The product team kit lists only the two seats; the 7 workstation items come from its base kit.

#### 4.9.10 Roles, permissions and approval rules

Eight roles seeded with `isSystem` true: EMPLOYEE, MANAGER, HR, IT_ASSET_MANAGER, ADMIN_STORE, FINANCE, SYSTEM_ADMIN, SUPER_ADMIN (display name "Super Admin (Executive)"). Role to permission mappings follow the permission matrix in the proposal and the permission codes in conventions (for example IT_ASSET_MANAGER holds assets.read, assets.create, assets.update, assets.assign, loans.manage, tickets.manage, licenses.manage, licenses.assign, requests.fulfil with scope ALL; MANAGER holds requests.approve, which has no scope). SYSTEM_ADMIN holds 50 codes: every catalogue code except the three protected codes `approvals.decide.any`, `approvals.override` and `superadmin.manage` (BR-176). This is the one definition, shared with the System Admin column and rule 9 of 5.5 and with T-43. SUPER_ADMIN holds the 24 codes of the Super Admin column in 5.5: all read codes, `reports.view`, `reports.finance`, the approve codes (`requests.approve`, `purchases.approve`, `disposals.approve`, `stock.approve`), `users.manage`, `employees.manage`, `settings.read`, the three audit codes and the three protected codes. It does not hold `settings.manage`, `roles.manage` or `jobs.run`, so it cannot change technical configuration (BR-189). The permission codes are the ones in the catalogue in section 5.5, which is the only list and holds the count; the seed creates one Permission row per code.

Seeded request types: New item, Replacement, Return, Report a fault, Consumable, Software or license, Laptop loan, Transfer, plus Joiner kit (pre-approved) and Desk move.

Default approval rules (all editable):

| Rule | Subject | Condition | Additive | Priority | Steps |
| --- | --- | --- | --- | --- | --- |
| Item or seat request | REQUEST | any | No | 100 | 1 LINE_MANAGER |
| Purchase under 100,000 | PURCHASE | gross amount < 100,000 | No | 100 | 1 DEPT_HEAD |
| Purchase 100,000 to under 500,000 | PURCHASE | 100,000 <= gross amount < 500,000 | No | 100 | 1 DEPT_HEAD, 2 POSITION FINANCE_HEAD |
| Purchase 500,000 and above | PURCHASE | gross amount >= 500,000 (exactly 500,000.00 is in this band) | No | 100 | 1 DEPT_HEAD, 2 POSITION FINANCE_HEAD, 3 POSITION CEO |
| CTO for IT hardware | PURCHASE | category IT | Yes | 50 | Appended: POSITION CTO |
| CTO for software and cloud | PURCHASE | category Software | Yes | 50 | Appended: POSITION CTO |
| Disposal (resale, donation, scrap) | DISPOSAL | any | No | 100 | 1 POSITION FINANCE_HEAD. Created at the disposal proposal |
| Write-off of lost asset | WRITE_OFF | any value | No | 100 | 1 LINE_MANAGER (holder or borrower), 2 POSITION FINANCE_HEAD. Created at the loss report, and it is the only approval of the write-off |
| Stock adjustment | STOCK_ADJUSTMENT | over PKR 5,000 or over 10% | No | 100 | 1 ROLE ADMIN_STORE (any holder other than the requester) |
| License renewal | LICENSE_RENEWAL | annual cost in PKR >= 500,000 | No | 100 | 1 POSITION FINANCE_HEAD |
| Close PO short | PO_SHORT_CLOSE | unreceived value > 50,000 | No | 100 | 1 POSITION FINANCE_HEAD |

Settings seeded with every key and default in the Setting keys table in 4.3 (a short sample follows): `asset.threshold` 10000, `approval.reminderDays` 2, `approval.escalationDays` 4, `urgent.maxValue` 50000, `loan.periodWorkingDays` 5, `loan.maxExtensions` 1, `loan.overdueLadder` [1,3,7,14], `stock.adjustApprovalAmount` 5000, `stock.adjustApprovalPercent` 10, `alert.warrantyDays` 30, `alert.renewalDays` [30,7], `repair.replaceRatio` 0.5, `retention.auditYears` 7, `retention.leaverAnonymiseYears` 3, `loss.reportHours` 24, `fx.usdToPkr` 280. The approver settings are `approver.financeHead`, `approver.cto`, `approver.ceo` set to the demo users below, and `approver.fallback` set to the Finance head demo user, who holds the approve codes of every subject (decision 8; the approve codes of every subject). The System Admin is not the fallback approver.

#### 4.9.11 Demo users with known logins

All emails use the `@outfitted.demo` domain. The shared demo password is `Demo#2026!`. It is set only in non-production seeds, and the seed prints a notice. The named demo users and the generated seed users have `mustChangePassword` false so the system can be used at once. Accounts created later through the application follow the first-login rule: a generated one-time temporary password and `mustChangePassword` true.

| Login | Name (seeded) | Role | Position |
| --- | --- | --- | --- |
| ceo@outfitted.demo | Chief Executive | SUPER_ADMIN and MANAGER | CEO (`approver.ceo`), Super Admin (Executive). The only seeded Super Admin |
| cto@outfitted.demo | Chief Technology Officer | MANAGER | CTO (`approver.cto`), head of Engineering |
| finance.head@outfitted.demo | Finance Head | FINANCE and MANAGER | Finance head (`approver.financeHead`) and fallback approver (`approver.fallback`), head of Finance |
| hr@outfitted.demo | HR Officer | HR | HR department |
| it@outfitted.demo | IT Support | IT_ASSET_MANAGER | IT department |
| store@outfitted.demo | Store Keeper | ADMIN_STORE | Admin department |
| admin.head@outfitted.demo | Admin Head | ADMIN_STORE and MANAGER | Head of Admin. Any ADMIN_STORE holder other than the requester can approve a stock adjustment |
| finance@outfitted.demo | Accounts Officer | FINANCE | Finance department |
| sysadmin@outfitted.demo | System Administrator | SYSTEM_ADMIN | IT department. Not an approver of business requests |
| lead@outfitted.demo | Team Lead | MANAGER | Engineering team lead, line manager of the employees below |
| employee@outfitted.demo | Product Developer | EMPLOYEE | Engineering, product team, holds workstation, Claude Code and VPS |
| designer@outfitted.demo | Product Designer | EMPLOYEE | Design, product team |
| sales@outfitted.demo | Sales Executive | EMPLOYEE | Sales, not a product team |
| leaver@outfitted.demo | Leaving Employee | EMPLOYEE | Engineering, product team. See leaver below |
| mover@outfitted.demo | Moving Employee | EMPLOYEE | Sales employee who will move into Product on the demo day |

Each mode also contains one INTERN (Engineering, `contractEndsAt` 45 days after the run date) and one CONTRACTOR (Sales, `contractEndsAt` 10 days after the run date) among the generated users, counted in the department totals of 4.9.2, so the CONTRACT_ENDING alert and the contract-end LEAVER job can be shown.

Other users get generated emails `firstname.lastname@outfitted.demo` and the same demo password, so a tester can sign in as any user with that user's own name on every record (there is no impersonation, BR-185).

#### 4.9.12 Sample in-flight records

These are fixed so the delivered system and the tests behave the same on every run. Every record is created through the services (4.9), so each has its audit rows.

| Record | Details |
| --- | --- |
| Requests in flight (8 small, 12 full) | Small and full, 8 requests: a new monitor request PENDING_APPROVAL at the line manager and left that way so approve and override can be shown live; a Claude Code seat request from `sales@outfitted.demo` PENDING_APPROVAL (manager is the Sales head) that has waited 3 working days so the reminder job fires; a headset request APPROVED waiting for IT; a chair request IN_FULFILMENT (the fulfiller can cancel it with a reason); an urgent mouse replacement under PKR 50,000 fulfilled before approval; a return request open; a consumable request for pens APPROVED; a request from the CEO routed to the Finance head (self-approval skip shown). Full mode adds 4: one request whose step is ESCALATED and still decidable, a TRANSFER request from one person to another PENDING_APPROVAL, a laptop loan request, and a software request APPROVED. |
| Request history | Completed and rejected requests with realistic reasons, dated across the last 6 months. |
| Loans | Active loan of a pool laptop to `employee@outfitted.demo` due in 2 days. Overdue loan of a pool Mac to `sales@outfitted.demo`, 6 working days overdue, `overdueStage` 3, so the job sends the Admin alert at the next run. One RETURNED loan with damage that created a ticket. One WAITING reservation for a Mac when none is free (full mode). Full mode also has one pool laptop loan 14 working days overdue: Loan LOST pending review, `lossReviewPending` true, asset still ON_LOAN, IT notified, so the confirm or found choice can be shown. |
| Tickets | Open corrective ticket for a monitor flicker with a holder (loaner assigned in one case), one WAITING_VENDOR ticket for an AC under warranty, one RESOLVED ticket where cost is over 50% of book value to show the retire recommendation (the asset stays IN_REPAIR until IT proposes disposal or keeps it in service), and one PREVENTIVE ticket from an AC service schedule. |
| Low-stock item | Tea bags at Floor 2 Pantry below its reorder point (see 4.9.8). |
| Purchase | Small mode, 4 purchase requests: one APPROVED purchase request of PKR 300,000 gross (chain dept head and Finance head) with 3 quotes and one selected, a PO ISSUED and partially received with one rejected unit that created an OPEN VendorReturn (shows AC-18 and AC-19), one PENDING_APPROVAL software purchase with a CTO step, one rejected; the PKR 650,000 override purchase below is the fourth. Full mode adds a PO closed short, a goods receipt that was reversed before assignment, a CREDITED vendor return with a debit note, and a purchase of exactly PKR 500,000.00 that shows the CEO step. |
| Disposal | One PROPOSED disposal of an IN_STOCK laptop (flag `disposalPending` set, status unchanged) awaiting Finance head approval with no wipe recorded; one COMPLETED disposal of a scrapped monitor with certificate; one WRITE_OFF of a lost asset created at its loss report, with the line manager step APPROVED and the Finance head step waiting. |
| Stock count | One OPEN monthly count for Floor 3 Pantry with 2 variances. |
| Physical audit | One CLOSED AssetAudit of Floor 2 with 98 percent accuracy (the success measure), and one OPEN AssetAudit of Floor 3 with a few scans, one of them WRONG_PLACE and one UNREGISTERED. |
| Leaver with pending clearance | `leaver@outfitted.demo` has an open LEAVER EmployeeEvent, last working day in 5 days, status NOTICE. Clearance lines: 1 laptop (OPEN), 1 monitor pair (RETURNED), 1 headset (OPEN), a Claude Code seat (OPEN, access not yet removed) and a VPS seat (OPEN). Reassignment lines: one open request to cancel and one waiting reservation to cancel. IT has not signed off, so clearance is blocked, matching AC-07. |
| Mover | `mover@outfitted.demo` has a PLANNED MOVER event from Sales to Product effective tomorrow. Running the daily job (or the demo trigger) applies it and creates kit difference requests for Claude Code and VPS. |
| Joiner | One PLANNED JOINER event for a new developer starting next week, with the kit request not yet created; the demo adds another joiner live. |
| Delegation | The Finance head has delegated to `finance@outfitted.demo` for 3 days starting yesterday. |
| Transfer and void | One AssetTransfer of a monitor from `employee@outfitted.demo` to `designer@outfitted.demo` with a reason, one LOCATION_MOVE of a chair between floors, one assignment VOIDED before acknowledgement, and one stock movement reversed by an opposite ADJUST with reason ISSUE_ERROR. |
| Seat reclaim | The reclaim candidates of 4.9.7, one seat with a notice sent and one with a reply, and one revoke task waiting for IT. |
| Imports | Full mode: three applied ImportBatches (vendors, locations, opening stock) and one VALIDATED dry run with 2 ImportRowError rows to show the error report. |
| Executive override | One urgent software purchase of PKR 650,000 raised by `store@outfitted.demo`, overridden by `ceo@outfitted.demo` with the reason "Vendor offer ends today, needed for the Friday release". The chain was department head, Finance head, CEO, CTO. The department head, Finance head and CTO steps are SKIPPED_BY_OVERRIDE, the CEO's own step is APPROVED in the CEO's name (BR-181), the override row is APPROVED in the CEO's name, the requester and the skipped approvers have APPROVAL_OVERRIDDEN notifications. One PENDING_APPROVAL request is left at the line manager so the demo can show approve and override live. |
| Attachments | Placeholder invoice PDFs for 5 assets and the disposal certificate, stored under the local upload directory. |
| Notifications | At least 3 unread per demo user role that reflect the records above, plus a few already read and one dismissed, so the inbox filters can be shown. |

Seeded dates are relative to the time of the run (for example "due in 2 days", "90 days of stock movements"), never fixed calendar dates, so the data does not go stale. Running `pnpm db:reset` again re-dates everything. The faker seed fixes names and values; the run time only shifts the dates, and ids and audit timestamps are new on every run.
## 5. External interface requirements

This section defines every interface the Outfitted IMS exposes or consumes: the web user interface, the REST API, notifications, scheduled jobs, the permission catalogue, and the software and hardware interfaces. Functional detail of each module is in the module sections; this section gives the developer the screens, endpoints, messages and codes to build against.

### 5.1 User interface

#### 5.1.1 General UI rules

The web app is Next.js App Router with Tailwind CSS. Types come from the generated OpenAPI client. All rules below apply to every screen unless a screen says otherwise.

| ID | Area | Rule |
| --- | --- | --- |
| UI-001 | Layout | Authenticated pages use a left sidebar, a top bar and a content area. The sidebar lists only the menu items whose permission the user holds (see 5.1.3). The sidebar collapses to icons on tablet and to a drawer on phone widths. |
| UI-002 | Top bar | The top bar holds a global search box, a notifications bell with an unread count (opens SCR-55; a "Waiting for me" link opens SCR-97), and a user menu (profile, change password, my sessions, sign out). Global search finds assets by tag or serial, employees by name or code, requests by number, and tickets by number. Results are limited to records the user may read. |
| UI-003 | Tables | Every list uses one shared data table: text search (`q`), column filters, single-column sort, server-side pagination (default 25, options 25, 50, 100), and a row-count summary. Filter and sort state is kept in the URL query string so a page can be shared and the back button works. |
| UI-004 | CSV export | Tables marked "CSV" in 5.1.2 show an Export CSV button. It exports the current filter and sort, all pages, and honours the user's scope. Exports are sent as POST requests and every export is audited. Exports over 50,000 rows are refused with a message to narrow the filter. |
| UI-005 | Forms | Forms validate inline on blur and on submit, using the same rules as the API DTOs. Required fields show an asterisk and the text "required" to screen readers. Server errors of code VALIDATION_FAILED are mapped to the field named in `details`. Submit buttons are disabled while a request is in flight. |
| UI-006 | Custom fields | Forms for Asset, ItemModel and SoftwareLicense render a "Custom fields" block from the active CustomFieldDefinition rows of the chosen category, ordered by `sortOrder`. TEXT renders a text input, NUMBER a numeric input, DATE a date picker, DROPDOWN a select from `options`, BOOLEAN a checkbox. Required definitions are enforced. The same definitions drive table filters, columns and CSV export. |
| UI-007 | Empty state | A list with no rows shows a short explanation and, if the user may create the record, a primary action button. |
| UI-008 | Loading state | Pages show skeleton placeholders within 100 ms of navigation. Buttons show a spinner. No layout jump when data arrives. |
| UI-009 | Error state | A failed load shows the error message, the request id from the `x-request-id` response header, and a Retry button. A 403 shows a "no access" page. A 404 shows a "not found" page. A 401 triggers one silent refresh, then redirects to login with a return path. A 403 with code PASSWORD_CHANGE_REQUIRED redirects to SCR-98. |
| UI-010 | Destructive actions | Cancel, reject, revoke, void, reverse, short-close, retire, dispose, archive, adjust stock and write-off open a confirmation dialog that names the record. Reject, write-off, dispose, void, reverse and short-close also require a written reason of at least 10 characters (Setting `audit.reasonMinLength`). Focus starts on the Cancel button. |
| UI-011 | Toasts | Success and failure of every mutation show a toast for 5 seconds. Error toasts stay until dismissed. Toasts are announced with `aria-live`. |
| UI-012 | Status badges | Status is shown as a badge with text and an icon. Colour is never the only signal. Badge text uses the enum value in sentence case, for example "In repair". |
| UI-013 | Keyboard | All actions are reachable by keyboard. Visible focus ring. Dialogs trap focus and close with Esc. Tables support Tab into row actions. Shortcut `/` focuses global search. |
| UI-014 | Accessibility | WCAG 2.1 AA contrast. Every input has a label. Icon buttons have an accessible name. Tables use proper header cells. |
| UI-015 | Responsive | Target widths 360 px and up. Tables become card lists below 640 px. The QR scan page and the My items page are designed phone first. Wizards use one column on phone. |
| UI-016 | Dates and money | Dates show as `DD MMM YYYY` in Asia/Karachi. Date-times show `DD MMM YYYY, HH:mm`. Money shows `PKR 1,250,000.00` with the currency code. Foreign amounts show the original currency and the PKR equivalent. |
| UI-017 | Timelines | History and approval timelines are vertical lists, newest first for history and chronological for approval chains. Each entry shows actor, action, time and note. |
| UI-018 | Unsaved changes | Leaving a dirty form asks for confirmation. |
| UI-019 | Concurrency | If an API call returns 409 CONFLICT on a stale record, the UI offers Reload and shows the current value. |
| UI-020 | Session | After 15 minutes the access token is refreshed silently. The web client sends one refresh at a time (single-flight): parallel calls wait for the same result, so several tabs do not trigger reuse detection. If refresh fails, the user sees a "session expired" dialog and is sent to login. A user inactive for 30 minutes (Setting `session.idleMinutes`) is asked to sign in again (NFR-SEC-27); the API also refuses a refresh after that idle period. |
| UI-021 | Cost masking | Cost, salvage, tax, book value and depreciation fields are shown only to users who hold `assets.cost.read` (or `reports.finance` for finance screens). Everyone else sees the label "Restricted" in place of the value, in tables, detail pages, exports and dashboards. The API omits the values, so hiding is not only a UI matter (K-09). |
| UI-022 | Waiting for me | Every role dashboard (SCR-04 to SCR-08, SCR-79) starts with a "Waiting for me" block: approvals to decide, clearances to sign, acknowledgements to confirm, loans due. It uses `GET /me/waiting`. When Setting `ntf.showBanner` is on, an overdue-approval banner shows on every page for the approver. Email is off by default, so this block is the primary route to pending work. |
| UI-023 | Environment banner and demo accounts | When the flag `DEMO_MODE` is on and `NODE_ENV` is not `production`, every page shows a "Demo data" banner and the login page (SCR-01) shows a Demo accounts panel listing the seeded users (name, role) that fills the form on click. When the flag is off, or in production, neither is rendered and `GET /auth/demo-accounts` returns 404 (R-31). |
| UI-024 | Return path | Any redirect to login keeps a `returnTo` value (a relative path only; absolute URLs are ignored). After sign in, and after a forced password change, the user lands on that path. The QR route `/scan?tag=` relies on this when a phone camera opens it before login. |
| UI-025 | First login | While the account has `mustChangePassword` set, every route redirects to SCR-98. The sidebar and top bar are hidden until the password is changed. |
| UI-026 | Reason dialogs | Every action marked "Reason required" in section 3.14.1 opens a dialog with a counter and refuses fewer than 10 characters. The cancel of a request by its requester, a loan extension and a seat revoke do not ask for a reason. |
| UI-027 | Masked secrets | A temporary password is shown once, in a dialog (SCR-101) with a Copy button and the text "This is shown once". It is never stored in the browser, never put in a URL and never shown again after the dialog closes. |

#### 5.1.2 Screen inventory

Every screen in this inventory is Built: the full interface is delivered, with no partial or specified-only screens. "Who (permission)" is the permission needed to see the screen. "Any" means any signed-in user. Routes use Next.js dynamic segments.

| ID | Screen | Route | Who (permission) | Purpose | Key elements |
| --- | --- | --- | --- | --- | --- |
| SCR-01 | Login | `/login` | Public | Sign in with email and password | Email, password, Sign in, Forgot password link, generic error text, lockout message (contact an administrator to unlock), `returnTo` handling (UI-024), Demo accounts panel and "Demo data" banner only when DEMO_MODE is on and NODE_ENV is not production (UI-023) |
| SCR-02 | Forgot password | `/forgot-password` | Public | Request a reset link | Email field, neutral confirmation "If the account exists, a link was sent"; no link or token is ever shown on this screen; with MAIL_DRIVER `log` no email is sent, so the screen tells the user to ask an administrator for a temporary password |
| SCR-03 | Reset password | `/reset-password?token=` | Public (valid token) | Set a new password | New password, confirm, strength hint, min 10 characters, common-password check; also reached from a reset link issued by email or by an administrator |
| SCR-04 | Dashboard (employee) | `/dashboard` | Any | Landing for all users | My items count, open requests, pending acknowledgements, due loans, quick actions (New request, Report fault, Scan); Waiting for me block (UI-022) |
| SCR-05 | Dashboard (manager) | `/dashboard` (same route, role widgets) | requests.approve | Team view | Approvals waiting, team items, team open requests, overdue approvals; Waiting for me block (UI-022) |
| SCR-06 | Dashboard (IT/Admin) | `/dashboard` | assets.read ALL | Operations view | Assets by status, by floor, open tickets, low stock, licenses expiring, overdue loans, loans flagged for lost review, pending fulfilments, seat reclaim suggestions; Waiting for me block (UI-022) |
| SCR-07 | Dashboard (Finance) | `/dashboard` | reports.finance | Money view | Total book value, license spend per month, approvals waiting, purchases by month, department spend (cost widgets need assets.cost.read or reports.finance); Waiting for me block (UI-022) |
| SCR-08 | Dashboard (HR) | `/dashboard` | employees.manage | People view | Joiners this month, leavers this month, clearances open, movers pending, contracts ending in 30 days (SCR-104), leavers with unreassigned reports or tickets (SCR-91); Waiting for me block (UI-022) |
| SCR-09 | My items | `/my/items` | Any | Everything assigned to me | Tabs: Hardware, Software seats, Loans; Acknowledge button, Return, Report fault, Report lost (SCR-108), QR scan shortcut |
| SCR-10 | My requests | `/my/requests` | requests.create (OWN) | Track my requests | Table with status badge, kind, created date, current approver; filters by status |
| SCR-11 | New request wizard | `/requests/new` | requests.create | Raise a request in under 1 minute | Step 1 type and kind, Step 2 item (catalogue, license or asset), Step 3 reason, urgent flag and reason, Step 4 review and submit; save as draft |
| SCR-12 | Request detail | `/requests/[id]` | requests.read | Full request view | Header, lines, approval timeline (steps, approver, decision, comment, delegate; steps passed over by an override show "Skipped by executive override", and an executive override banner shows who, when and the reason), comment thread, Override button (approvals.override, opens SCR-81), Cancel (the requester until fulfilment starts; the fulfiller, with a reason of at least 10 characters, also while IN_FULFILMENT, which releases reservations), Transfer request panel (kind TRANSFER, opens SCR-83), Fulfil panel (if requests.fulfil), line cost edit for requests.fulfil (audited), attachments |
| SCR-13 | Approvals inbox | `/approvals` | requests.approve, or any user holding a pending step or active delegation | Decide waiting items | Tabs Waiting (steps PENDING, and ESCALATED steps, which stay decidable by the escalation target and the original approver), Decided, Delegated to me, and for a Super Admin a link to All pending (SCR-80); Approve, Reject (reason required), Delegate; filter by subject (REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL) |
| SCR-14 | Delegations | `/approvals/delegations` | requests.approve | Set out-of-office delegate | Delegate user, start date, end date, active list, revoke |
| SCR-15 | Asset list | `/assets` | assets.read | Search the register | Search, filters (category, status, location, holder, warranty ending, needs label, custom fields), columns, row selection (max 200) with bulk label print, Move (SCR-84, assets.assign), Change status (SCR-85), Create, Import CSV (SCR-92, assets.import), CSV; cost columns only with assets.cost.read |
| SCR-16 | Asset detail | `/assets/[id]` | assets.read | One asset | Header with tag, status badge, QR; tabs below; actions Assign, Transfer (SCR-83), Move (SCR-84), Void assignment (SCR-86), Return, Change status, Report fault, Report lost (SCR-108), Print label, Propose disposal; "Disposal pending" badge while `disposalPending` is set, with Assign and Propose disposal disabled |
| SCR-16a | Asset tab: Overview | `/assets/[id]?tab=overview` | assets.read; cost fields need assets.cost.read | Core data | Model, serial, status, condition, location, holder, purchase date, vendor, warranty end, label printed count; with assets.cost.read also cost, invoice and live book value (others see "Restricted") |
| SCR-16b | Asset tab: Custom fields | `?tab=fields` | assets.read | Category specific data | Read-only list of fields from definitions, edit button with assets.update |
| SCR-16c | Asset tab: History | `?tab=history` | assets.read | Timeline | Status changes, assignments, moves, tickets, stock of audit entries, before and after for update events |
| SCR-16d | Asset tab: Assignments | `?tab=assignments` | assets.read | Who held it | Assignment and Loan rows with dates, condition out and in, acknowledged at |
| SCR-16e | Asset tab: Tickets | `?tab=tickets` | tickets.read | Repairs | Maintenance tickets, warranty claim flag, cost total |
| SCR-16f | Asset tab: Attachments | `?tab=attachments` | assets.read | Files | Upload (assets.update), download, delete (assets.update), type and size shown; INVOICE files are listed and downloadable only with assets.cost.read or reports.finance |
| SCR-16g | Asset tab: Depreciation | `?tab=depreciation` | assets.cost.read or reports.finance | Value over time | Method, life, salvage, in-service date, monthly charge, book value to date, schedule table to end of life |
| SCR-17 | Asset create and edit | `/assets/new`, `/assets/[id]/edit` | assets.create, assets.update | Register an asset | Item model, serial, category custom fields, location, purchase data, warranty, salvage, useful life override, tag preview (read-only) |
| SCR-18 | QR label print sheet | `/assets/labels?ids=` | assets.label | Print labels | Selected assets, "needs label" shortcut (never printed or reprint requested), reprint count and last printed date, label size choice (A4 sheet 3x8, 50x25 mm roll), preview, Print and Download PDF |
| SCR-19 | QR scan page | `/scan` | Any | Open an asset from its label | Camera view (getUserMedia), manual tag entry, result card with actions Report fault, View, Move (SCR-84), Assign or Return (if permitted); opening `/scan?tag=` while signed out goes to login and back (UI-024); Move mode (pick a destination, then scan tag after tag; one shared reason, assets that cannot move are shown and skipped); during a physical audit each scan is sent at once and the result shown; there is no offline queue |
| SCR-20 | Assign dialog | modal on SCR-16 and SCR-15 | assets.assign | Assign to a user or location | Assignee (user or location), expected return, condition out, note; 409 shows current holder |
| SCR-21 | Return dialog | modal on SCR-16 and SCR-09 | assets.assign | Check in | Condition in, return line status, data wipe method (CLEAR, PURGE, DESTROY or NOT_APPLICABLE, required for laptops, phones and drives before the asset can go IN_STOCK) and who wiped, note, receipt |
| SCR-22 | Loan pool | `/loans` | loans.manage (or assets.read for view) | Shared laptop pool | Pool availability, active loans, due dates, overdue badges, Checkout, Extend, Return, Lost review tab (SCR-110), link to Calendar (SCR-106) |
| SCR-23 | Reservations | `/loans/reservations` | loans.manage; requests.create (own) | Queue when pool is empty | Queue by item model, position, Reserve, Cancel, auto-offer on return, link to the per-model Calendar (SCR-106) |
| SCR-24 | Employees list | `/employees` | employees.read | Directory | Search, filters (department, floor, manager, status, employment type), row selection with Change department (SCR-105), Add employee, Import CSV (SCR-92, users), Org tree link (SCR-103), CSV |
| SCR-25 | Employee detail | `/employees/[id]` | employees.read | One person | Profile (employment type, contract end date), holdings (assets, seats, loans), events timeline, Holdings sheet PDF (SCR-109), Start leaver, Start mover |
| SCR-26 | Employee form | `/employees/new`, `/employees/[id]/edit` | employees.manage | Add or change a person | Name, email, employee code, employment type (EMPLOYEE, INTERN, CONTRACTOR, CONSULTANT), contract end date (required for non-EMPLOYEE types), department, manager, desk location, floor, start date. The roles field is shown only to users who hold users.manage and lists only roles the user may grant; HR-created users get EMPLOYEE only. On Save, SCR-101 shows the temporary password once |
| SCR-27 | Joiner flow | `/employees/[id]/joiner` | employees.manage | Start joiner | Start date, kit preview, desk location, create kit request |
| SCR-28 | Leaver flow | `/employees/[id]/leaver` | employees.manage | Start leaver | Last working day, reason, generated return lines, notice status, Departure checklist (SCR-91) that must be finished before the leaver can be cleared |
| SCR-29 | Mover flow | `/employees/[id]/mover` | employees.manage | Start mover | New department, floor, manager, effective date, desk-bound review, kit differences preview |
| SCR-30 | Clearance checklist | `/clearances/[eventId]` | clearance.signoff or employees.read | Offboarding sign-off | Return lines with status, seat revocation ticks, open repair flags, IT sign-off, Admin sign-off, Clear button disabled until valid and until the Departure checklist (SCR-91) has no open item. The user becomes INACTIVE on the day after the last working day |
| SCR-31 | Clearances list | `/clearances` | employees.read | Open offboardings | Leaver, last day, lines open, sign-offs, due date badge |
| SCR-32 | Licenses list | `/licenses` | licenses.read | Subscription catalogue | Product, vendor, type, seats bought and used, cost, renewal date, owner, CSV |
| SCR-33 | License detail | `/licenses/[id]` | licenses.read | One subscription | Seats table (assigned user, last used, since, by, request), Assign seat, Revoke, Update last used (SCR-95), Reclaim link (SCR-94), Renew (SCR-107), renewal and cost panel (rate and rate date shown), unused seat count, tabs History and Attachments |
| SCR-34 | License create and edit | `/licenses/new`, `/licenses/[id]/edit` | licenses.manage | Define a subscription | Product, vendor, type, seats, cost per seat, currency and rate (defaults to Setting `fx.usdToPkr`), billing cycle, dates, auto-renew, owner, admin account, custom fields |
| SCR-35 | Consumables stock | `/stock` | stock.read | Stock by location | Item model, location, on hand, reorder point, low badge; filters by location and category; Issue, Receive (in packs or pieces), Transfer, Raise purchase, Import opening balances (SCR-92) |
| SCR-36 | Stock movements | `/stock/movements` | stock.read | Ledger | Type, quantity, location, reference, by, at; Reverse (SCR-87) on RECEIVE and ISSUE rows; CSV |
| SCR-37 | Issue stock | `/stock/issue` | stock.issue | Issue to a person or department | Item, from location, quantity, recipient, reference; INSUFFICIENT_STOCK message |
| SCR-38 | Bulk issue to floor | `/stock/bulk-issue` | stock.issue | Pantry issue | From store, to floor pantry, lines (item, qty), office boy name, date |
| SCR-39 | Stock transfer | `/stock/transfer` | stock.issue | Move stock between locations | From, to, lines; return from pantry to store |
| SCR-40 | Stock counts | `/stock/counts` | stock.count | Monthly counts | List of counts by location and month, status, variance value |
| SCR-41 | Stock count detail | `/stock/counts/[id]` | stock.count | Record a count | Lines with expected, counted, variance, reason, Submit, adjustment approval status |
| SCR-42 | Adjustments | `/stock/adjustments` | stock.adjust | Adjust and approve | Create adjustment (reason code COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR or THEFT; a proof attachment is required for EXPIRED and DAMAGED above the adjustment limit), list with pending approvals, Approve (stock.approve) |
| SCR-43 | Tickets list | `/tickets` | tickets.read | Maintenance queue | Number, asset, priority, status, assignee, opened date; filters; New ticket |
| SCR-44 | Ticket detail | `/tickets/[id]` | tickets.read | One ticket | Issue, asset link, warranty end banner, status flow, vendor, cost lines, parts, downtime, loaner issue, repair-or-replace recommendation, comments, Reopen (RESOLVED or CLOSED within Setting `ticket.reopenDays`), auto-close notice (Setting `ticket.autoCloseDays`) |
| SCR-45 | Report a fault | `/tickets/new?assetId=` | tickets.create | Open a ticket | Asset picker or tag, description, priority, photo |
| SCR-46 | Maintenance schedules | `/maintenance/schedules` | tickets.manage | Preventive plans | Asset or category, interval days, next due, active; Create, Edit, Pause |
| SCR-47 | Purchase requests | `/purchases/requests` | purchases.read | List | Number, requester, net, tax and gross total, status, vendor; New |
| SCR-48 | Purchase request detail and form | `/purchases/requests/[id]`, `/purchases/requests/new` | purchases.read, purchases.create | Raise and track | Lines with tax rate, net, sales tax and gross totals (approval bands use gross), vendor, estimate, category flags, quotes panel (SCR-96), approval timeline, Convert to PO. Visible to the current and past approvers of the request as well as purchases.read holders |
| SCR-49 | Purchase orders | `/purchases/orders`, `/purchases/orders/[id]` | purchases.read | Orders | Lines, status, issue, print, receive link, Close short (SCR-88), vendor returns link (SCR-90) |
| SCR-50 | Goods receipt | `/purchases/receipts/new?poId=` | purchases.receive | Receive goods | Lines with ordered, previously received, now received, serials entry for assets, warranty dates, invoice upload (INVOICE kind), withholding tax amount, rejected quantity per line (creates a vendor return, SCR-90), Reverse receipt (SCR-89) from the receipt detail; excess refused |
| SCR-51 | Disposals | `/disposals`, `/disposals/[id]` | disposals.read | List and detail | Asset with "Disposal pending" badge, reason, method, wipe record, proceeds, certificate, approval timeline, Complete |
| SCR-52 | Propose disposal | `/disposals/new?assetId=` | disposals.propose | Start disposal | Reason, method, wipe method, book value preview (shown only with assets.cost.read or reports.finance) |
| SCR-53 | Reports list | `/reports` | reports.view | Report catalogue | Cards grouped by area, only those the user may run, including asset ageing, idle assets, department spend, contracts ending and the year-end snapshot |
| SCR-54 | Report page | `/reports/[slug]` | per report (see 5.2.2) | Run one report | Filters, table, chart where useful, CSV; the holdings sheet opens as a PDF |
| SCR-55 | Notifications | `/notifications` | Any | All alerts | Inbox list grouped by day, filters (unread, type), mark read and unread, mark all read, dismiss, link to the record, link to Waiting for me (SCR-97) |
| SCR-56 | Audit log | `/audit` | audit.read or audit.read.financial (a Super Admin holds both and audit.export) | Search the log | Filters (actor, entity type, entity id, action, outcome, correlation id, session id, date), reason column, before and after JSON viewer, group by correlation id, Export CSV (audit.export) opens a reason dialog and posts the export (UI-026). Opening it writes `audit.view` |
| SCR-57 | Settings home | `/settings` | settings.manage | Settings index | Cards for each settings area |
| SCR-58 | Settings: categories | `/settings/categories` | settings.manage | Category tree | Add, rename, archive, kind, parent, useful life, depreciation method, tag prefix, salvage percent, managing role, flags (shared pool eligible, desk-bound, requires data wipe) |
| SCR-59 | Settings: custom fields | `/settings/custom-fields` | settings.manage | Field definitions | Per category list, add field (key, label, type, options, required, order), archive; type change blocked when values exist |
| SCR-60 | Settings: item models | `/settings/item-models` | catalogue.manage | Catalogue | Category, manufacturer, model, specs, unit, pack size (units per pack for receive in boxes, issue in pieces), reorder point, custom fields, last unit price (read-only), archive |
| SCR-61 | Settings: vendors | `/settings/vendors` | vendors.manage | Suppliers and repair shops | Name, contact, phone, email, payment terms, tax number (NTN), notes, documents (certificate, contract, NTN proof as attachments), archive |
| SCR-62 | Settings: locations | `/settings/locations` | settings.manage | Location tree | Building, floors, rooms, desks; add, move, archive; Import CSV (SCR-92); shows the linked stock location |
| SCR-63 | Settings: departments | `/settings/departments` | settings.manage | Departments | Name, head, default kit, archive |
| SCR-64 | Settings: roles and permissions | `/settings/roles` | roles.manage | Roles | Role list, permission checklist with scope selector, assign users; protected rules for last admin; protected codes locked on SUPER_ADMIN and hidden elsewhere |
| SCR-65 | Settings: users | `/settings/users` | users.manage | Accounts | List with lock status and employment type, Create (SCR-101 shows the temporary password once), open the account page (SCR-100), Import users (SCR-92), Admin role changes link (SCR-82) |
| SCR-66 | Settings: approval rules builder | `/settings/approval-rules` | settings.manage | Routing | Rule list, conditions (subject, category, department, amount from and to), priority, additive flag, ordered steps with approver type and value, simulate with sample amount; saving a rule creates a two-person change (SCR-82), the rule applies after a second administrator confirms |
| SCR-67 | Settings: kits | `/settings/kits` | settings.manage | Joiner kits | Kit name, linked departments or roles, items (item model or license, quantity) |
| SCR-68 | Settings: request types | `/settings/request-types` | settings.manage | Forms | Name, kind, extra fields (custom field style), approval subject, active |
| SCR-69 | Settings: limits and approver positions | `/settings/limits` | settings.manage | Policies | Asset threshold, approval bands, urgent limit, reminder and escalation days, loan days, alert lead days, stock adjustment limits, approver positions (finance head, CTO, CEO, fallback; each change needs a second administrator to confirm, SCR-82; the fallback must be an active user who can decide approvals), default USD to PKR rate, quote rule (`purchase.quotesRequiredAbove`), `purchase.shortCloseApprovalAmount`, `assignment.voidWindowHours`, `license.reclaimDays`, `license.reclaimNoticeDays`, `stock.reverseWindowDays`, `session.idleMinutes`, `attach.maxPerOwner`, `ticket.autoCloseDays`, `ticket.reopenDays`, `contract.alertDays`, `import.retentionDays`, `ntf.showBanner` |
| SCR-70 | Settings: tag prefixes | `/settings/tag-prefixes` | settings.manage | Tags | Prefix per category, next number (read-only), format preview `OFT-MON-00001` |
| SCR-71 | Profile | `/profile` | Any | My account | Name, email (read-only), department, manager, desk, employment type and contract end (read-only), roles (read-only), link to My sessions (SCR-99) |
| SCR-72 | Change password | `/profile/password` | Any | Change password | Current, new, confirm; revokes other sessions; on the first login the same form opens as SCR-98 |
| SCR-73 | Jobs console | `/settings/jobs` | jobs.run | Run jobs on demand | Job list, last run, Run now (As-of date field shown only outside production or in DEMO_MODE, never for destructive jobs), recent runs, Demo reset (typed confirmation; only when DEMO_MODE is on, never in production) |
| SCR-74 | Access denied and not found | `/403`, `/404` | Any | Error pages | Message, home link |
| SCR-75 | Audit: user activity | `/audit/users/[id]` | audit.read | What one person did | Timeline of every action by the user (and done on behalf of them), filters by date, action and entity type, sessions list, link to each record |
| SCR-76 | Audit: record history | `/audit/entities/[type]/[id]` | audit.read | Full history of one record | Oldest-first steps with actor, time (Asia/Karachi), reason, outcome, correlation group, before and after diff. Also opened from the History tab (SCR-16c) |
| SCR-77 | Audit: custody lookup | `/audit/custody` | audit.read | Who held what, when | Two forms: asset and date, or user and date. Shows holder, from, to, source (Assignment, Loan, LicenseSeat) and the audit row that created it |
| SCR-78 | Audit: chain verification | `/audit/verify` | audit.read | Tamper check status | Last run time, last sequence checked, result, list of breaks with sequence, Run now (jobs.run). A red banner shows on every admin page while a break is open |
| SCR-79 | Dashboard (Super Admin) | `/dashboard` (same route, role widgets) | approvals.decide.any | Executive view | All pending approvals across chains by age with Approve and Override, executive overrides in the last 90 days, total assets and book value, license and purchase spend this month, open urgent requests, approval turnaround vs the 95% target, audit chain status; Waiting for me block (UI-022) |
| SCR-80 | All pending approvals | `/approvals/all` | approvals.decide.any | Decide any waiting step | Every pending step of every chain; filter by subject, assigned approver, age; columns requester, subject, step, assigned approver, days waiting; Approve (in place of the assigned approver), Reject (reason required), Override (opens SCR-81). The requester's own items are shown but the actions are disabled |
| SCR-81 | Executive override dialog | modal on SCR-12, SCR-13, SCR-79 and SCR-80 | approvals.override | Approve ahead with a reason | Subject summary, list of the steps that will be skipped with their approvers, a note that the skipped approvers and the requester will be notified, reason field (10 to 1,000 characters, counter), Confirm override, Cancel. Errors 400, 403 SELF_APPROVAL, 409 |
| SCR-82 | Admin role changes | `/settings/admin-changes` | users.manage | Two-person changes | Pending, confirmed, rejected and expired changes to SYSTEM_ADMIN and SUPER_ADMIN roles, to admin-account password resets, to `approver.*` settings and to approval rules, with proposer, target, type, reason, expiry; Propose grant or removal, Confirm, Reject (reason). The proposer sees Confirm disabled. A warning shows when fewer than two eligible people exist. Opened from SCR-65 |
| SCR-83 | Transfer asset dialog | modal on SCR-16, SCR-15, SCR-09 and SCR-12 (TRANSFER request) | assets.assign | Hand an asset from one person or place to another in one step | New holder (user) or new location, reason, condition, expected return, note; shows the current holder; closes the old assignment and opens the new one together; new holder gets an acknowledgement task. Errors 409 CONFLICT, 409 DISPOSAL_PENDING |
| SCR-84 | Move asset dialog | modal on SCR-15, SCR-16, SCR-19 | assets.assign | Move unassigned assets to another floor or room | Target location (floor, room or desk), reason; for a selection of up to 200 assets the move is all or nothing and a failure list names each asset and the reason. Only assets with no holder can move (a held asset moves by transfer). Scan page Move mode uses the same dialog. Writes AssetHistory |
| SCR-85 | Bulk status change dialog | modal on SCR-15 | assets.assign and assets.update | Change the status of selected assets | Target status, reason, selection of up to 200; each asset is checked against the allowed manual transitions; if any fails nothing changes and the failures are listed |
| SCR-86 | Void assignment dialog | modal on SCR-16 and SCR-16d | assets.assign | Undo a wrong assignment | Shows who it was assigned to and when, reason (10 to 1,000 characters). Allowed before acknowledgement or inside the Setting `assignment.voidWindowHours`; the record stays with status VOIDED. 409 VOID_NOT_ALLOWED otherwise |
| SCR-87 | Reverse stock movement dialog | modal on SCR-36 | stock.adjust | Undo a wrong receipt or issue | Original movement summary, reason code (RECEIPT_ERROR or ISSUE_ERROR), note; creates an opposite movement linked to the original; goes to approval when over the adjustment limits. 409 REVERSAL_NOT_ALLOWED when already reversed |
| SCR-88 | Close PO short dialog | modal on SCR-49 | purchases.receive | Close a part-received order the vendor will not complete | Outstanding lines and value, reason; the close is held for Finance head approval (PO_SHORT_CLOSE subject) when the outstanding value is over Setting `purchase.shortCloseApprovalAmount`; the PO and request show "Short closed" |
| SCR-89 | Reverse goods receipt dialog | modal on SCR-50 | purchases.receive | Undo a wrong receipt before use | Receipt lines, reason; refused when any received asset is assigned, loaned or stock is issued; assets from the receipt return to ORDERED and stock is offset. 409 RECEIPT_IN_USE lists the blocking records |
| SCR-90 | Vendor returns | `/purchases/returns`, `/purchases/returns/[id]`, `/purchases/returns/new?receiptId=` | purchases.read; purchases.receive to create | Send rejected or wrong goods back | List with status (OPEN, SENT, CREDITED, REPLACED, CLOSED), vendor, PO, quantity; detail with lines, reason, debit note reference, credit amount, dates, attachments; Create from a receipt or for faulty consumable stock, Mark sent, Record debit note and credit |
| SCR-91 | Leaver departure checklist | `/employees/[id]/leaver/reassign` | employees.manage | Hand over a leaver's responsibilities | Direct reports (new manager for each), departments headed (new head), assigned tickets (new assignee), open requests (cancelled with reason "leaver") and loan reservations (cancelled, queue offered on), pending or escalated approval steps (new approver), delegations ended. Complete and Clear are blocked until each item is resolved. 409 DEPARTURE_OPEN. The same list opens when a manager or department head is deactivated outside a leaver event |
| SCR-92 | CSV import wizard | `/imports/new?entity=` | The entity code (users: users.manage or employees.manage; vendors: vendors.manage; locations: settings.manage; licenses: licenses.manage; opening stock: stock.issue; assets: assets.import) | Load data in bulk | Step 1 pick the entity and download the template; Step 2 upload (CSV, 5 MB, 5,000 rows maximum); Step 3 dry run result with rows to create, update and reject and the first 200 errors, with Download error report; Step 4 Apply, which sends the same file again and is enabled only after a clean dry run in the last 60 minutes; result summary. Users: manager matched by employee code, credentials CSV offered once. Opening stock: RECEIVE movements with reference "opening balance" |
| SCR-93 | Import history and error report | `/imports`, `/imports/[id]` | Entity code of the batch | Review past imports | List (entity, file name, by, at, dry run or applied, counts), detail with the error table (row, column, value, message) and Download error report CSV |
| SCR-94 | Seat reclaim candidates | `/licenses/reclaim` | licenses.assign | Free unused seats | Seats unused for Setting `license.reclaimDays` days (default 60) and seats held by inactive users, license, person, last used, days unused, cost per seat; Send reclaim notice (to the holder and line manager) per seat or for a selection; shows the notice status, the reply and the revoke task for IT; Revoke with a reason through the normal seat revoke (the seat is freed only then) |
| SCR-95 | Update seat usage dialog | modal on SCR-33 | licenses.assign | Record when a seat was last used | Upload CSV of email and last-used date (with dry run), or edit one seat; shows rows matched and unmatched |
| SCR-96 | Purchase quotes panel | tab on SCR-48 (`?tab=quotes`) | purchases.read; purchases.create to edit | Evidence for vendor comparison | Up to 3 quotes (vendor, quote reference, amount, valid until, file), Select quote, Remove; at least 3 quotes are required at or above `purchase.quotesRequiredAbove` (gross), or a written exception reason that approvers see; choosing a quote that is not the lowest asks for a reason. Submit is refused with QUOTES_REQUIRED until met |
| SCR-97 | Waiting for me | `/my/waiting` | Any | One list of everything that needs my action | Sections: approvals to decide, clearances to sign, acknowledgements to confirm, loans due or overdue, reservations ready to collect; each row links to the record. Counts feed the dashboard block (UI-022) |
| SCR-98 | First login: change password | `/first-login/password` | Any (signed in, `mustChangePassword`) | Replace the temporary password | Temporary password, new password, confirm, strength hint; no other route is reachable until saved; sign out link |
| SCR-99 | My sessions | `/profile/sessions` | Any | See and end my sign-ins | List of sessions (browser, IP, signed in at, last active, "This session" mark), Sign out for one session, Sign out of all other sessions |
| SCR-100 | User account page | `/settings/users/[id]` | users.manage | Administer one account | Status, lock state and time, failed attempts, sessions list with Sign out all, Unlock, Reset password with a reason (issues a temporary password, SCR-101; for SYSTEM_ADMIN or SUPER_ADMIN accounts a two-person request is offered instead, SCR-82), Deactivate, roles |
| SCR-101 | One-time password dialog | modal on SCR-65, SCR-26, SCR-100 | users.manage or employees.manage | Hand over a temporary password | Shown once after user creation, an import credentials download or a non-admin password reset when MAIL_DRIVER is `log`; Copy button; never shown for admin-role accounts; when mail is configured the dialog says "Sent by email" instead |
| SCR-102 | System status | `/settings/status` | settings.read | Operational health at a glance | Last backup time and age, disk free for the upload volume, last run and result of each job, audit chain status, pending migrations, version |
| SCR-103 | Org tree | `/employees/tree` | employees.read (ALL) | Check reporting lines | Tree by manager, filter by department, highlights cycles and users whose manager is inactive or missing; Export CSV |
| SCR-104 | Contracts ending | `/employees/contracts` | employees.manage | Track non-permanent staff | List of users with employment type other than EMPLOYEE, contract end date, days left, holdings count; filter next 14, 30, 60 days; Start leaver |
| SCR-105 | Change department dialog | modal on SCR-24 | employees.manage | Move several people to another department | Selection of up to 200 users, new department, reason; result list of changed and skipped users. Used before archiving a department |
| SCR-106 | Loan calendar | `/loans/calendar?itemModelId=` | loans.manage, or assets.read for view | See when pool items are free | Per item model weekly calendar of active loans, reserved holds and the reservation queue; any pool-eligible category |
| SCR-107 | License renewal dialog | modal on SCR-33 | licenses.renew | Renew a subscription | New renewal date, seats, cost per seat, rate (defaults to Setting `fx.usdToPkr`, shows rate and date used); when the annual cost in PKR is over `license.renewalApprovalAmount` it shows "Sent to the Finance head for approval" and the renewal stays pending |
| SCR-108 | Report lost dialog | modal on SCR-16 and SCR-09 | assets.update, or the current holder for their own item | Report a lost asset | Reason, police reference, date last seen; creates the write-off approval chain (line manager, then Finance head) at this point; asset stays in its status until the chain ends |
| SCR-109 | Holdings sheet | `/employees/[id]/holdings-sheet` | employees.read and assets.read | Printable list of what a person holds | PDF preview of assets (tag, model, serial), seats and loans with dates, signature lines for HR and the employee; used at exit |
| SCR-110 | Lost review queue | `/loans/lost-review` | loans.manage | Confirm or clear loans flagged at 14 days overdue | Loans with `lossReviewPending`, borrower, days overdue, Mark found, Confirm lost (opens the write-off chain) |

The settings screens SCR-57 to SCR-70 open in read-only mode for a user who holds `settings.read` but not the manage code (a Super Admin): fields are disabled, no Save, Add, Archive or Run now buttons are shown, and a banner says "View only". A write API call from such a user returns 403 `FORBIDDEN` (FR-CFG-030). The users screen SCR-65 stays editable for `users.manage`.

#### 5.1.3 Navigation map per role

A menu item appears when the user holds the permission shown. The table shows the default result for each seeded role. Custom roles get the same logic.

| Menu item | Needs | EMPLOYEE | MANAGER | HR | IT_ASSET_MANAGER | ADMIN_STORE | FINANCE | SYSTEM_ADMIN | SUPER_ADMIN |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes (executive widgets) |
| Waiting for me | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| My items | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| My requests | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Scan | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Approvals | requests.approve, or a pending step or an active delegation | Only with a pending step or delegation | Yes | Only with a pending step or delegation | Only with a pending step or delegation | Yes (adjustments) | Yes | Yes (fallback and any step it holds) | Yes (all pending, override) |
| Request queue (fulfilment) | requests.fulfil | No | No | No | Yes | Yes | No | Yes | No |
| Assets | assets.read | Own only via My items | Team via My team | Yes (cost hidden) | Yes | Yes | Yes | Yes | Yes (view) |
| Loan pool, calendar, lost review | loans.manage | No | No | No | Yes | Yes | No | Yes | View only |
| Employees, org tree | employees.read | Own profile | Team | Yes | Yes | Yes | Yes | Yes | Yes |
| Contracts ending | employees.manage | No | No | Yes | No | No | No | Yes | Yes |
| Clearances | clearance.signoff or employees.manage | No | No | Yes | Yes | Yes | No | Yes | Yes (view) |
| Licenses, seat reclaim | licenses.read (reclaim: licenses.assign) | Own seats via My items | Team | Yes (view) | Yes | No | Yes (view) | Yes | Yes (view) |
| Stock | stock.read | No | No | No | Yes | Yes | Yes | Yes | Yes (view) |
| Tickets | tickets.read | Own | Team | No | Yes | Yes | Yes | Yes | Yes (view) |
| Purchases, vendor returns | purchases.read | No | Yes (own, and ones to approve) | No | Yes | Yes | Yes | Yes | Yes (view) |
| Disposals | disposals.read | No | No | No | Yes | Yes | Yes | Yes | Yes (view) |
| Imports | The entity code of the import (users: employees.manage or users.manage; vendors, locations, licenses, opening stock, assets: their create code) | No | No | Yes (users) | Yes (vendors, licenses, assets) | Yes (vendors, opening stock, assets) | No | Yes | Yes (users) |
| Reports | reports.view | No | Team reports | HR reports | Asset and license | Stock | Finance | All | All |
| Notifications | Any | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Audit log and trail views (SCR-56, SCR-75 to SCR-78) | audit.read or audit.read.financial | No | No | No | No | No | Financial entities only | Yes | Yes (all, with export) |
| Settings | settings.manage, settings.read, users.manage, roles.manage, catalogue.manage or vendors.manage | No | No | No | No | No | No | Yes | Read only, plus Users (SCR-65, SCR-82, SCR-100) |
| System status, Jobs console | settings.read (status); jobs.run (jobs) | No | No | No | No | No | No | Yes | Status only |

The profile menu (SCR-71, SCR-72, SCR-99) is open to every signed-in user. The Super Admin sees operational menus as view-only: it holds no assign, fulfil, issue, adjust, receive, propose or configure code, so those buttons are not shown to it (BR-189).

"My team" (MANAGER) is a filtered view of Assets, Licenses and Tickets with scope TEAM.

### 5.2 API (REST, OpenAPI via Swagger at /api/docs)

#### 5.2.1 Conventions

| Topic | Rule |
| --- | --- |
| Base path | `/api/v1`. JSON request and response bodies, UTF-8. Swagger UI at `/api/docs`, OpenAPI JSON at `/api/docs-json`. Both are served only when `NODE_ENV` is not `production` (FR-CFG-038). Health checks are `GET /api/v1/health` and `GET /api/v1/health/ready`. |
| Authentication | Cookies `access_token` (JWT, 15 minutes, httpOnly, SameSite=Lax, Secure when HTTPS) and `refresh_token` (7 days, rotated on every use, stored hashed, path `/api/v1/auth`, so that logout, change-password and the sessions routes receive it as well as refresh; the token row carries a session family id). Reuse detection: presenting a refresh token that was already rotated revokes the whole family, except that the immediate predecessor is accepted for `auth.refreshGraceSeconds` (default 10) and answered with the same new pair, so parallel tabs do not log the user out. A refresh is refused when the session has been idle longer than `session.idleMinutes`. The access guard loads the user `status` and `tokenVersion` with the cached permissions (60 seconds), so a deactivated or force-signed-out user stops within 60 seconds. No bearer tokens in the browser. Swagger "Try it out" signs in through `POST /auth/login` and then sends the cookie (`addCookieAuth` on `access_token`). |
| CSRF | Every POST, PUT, PATCH and DELETE must carry an `Origin` header that matches the CORS allowlist. Otherwise 403 FORBIDDEN. The allowlist is `CORS_ORIGIN` (comma separated); when `NODE_ENV` is not `production` the API's own origin (for Swagger UI) is added. |
| Authorisation | Each route declares `@RequirePermission(code)`. `scopeFor(user, code)` returns OWN, TEAM or ALL and is applied to list and detail queries. A record outside scope returns 404, not 403, to avoid leaking existence. `scopeFor` also lets a user read a request, purchase request, disposal or stock adjustment when they are a current or past approver, or an active delegate, of that record, so an approver can always open what they must decide. Cost, tax, salvage, book value and depreciation fields are returned only when the caller holds `assets.cost.read` (or `reports.finance`); otherwise they are omitted and `costMasked` is true. While `mustChangePassword` is true every route except `/auth/me`, `/auth/change-password` and `/auth/logout` returns 403 PASSWORD_CHANGE_REQUIRED. |
| Pagination | `?page=1&pageSize=25` (max 100). Response `{ "items": [], "total": 0, "page": 1, "pageSize": 25 }`. |
| Sorting | `?sort=field:asc` or `field:desc`, comma separated, whitelisted fields only. |
| Search and filter | `?q=text`, `?filter[status]=ASSIGNED`, repeat or comma separate for lists, `filter[createdFrom]` and `filter[createdTo]` for ranges. Unknown filters return 400. |
| Dates | ISO 8601. Dates as `YYYY-MM-DD`, timestamps as UTC with `Z`, shown in Asia/Karachi by the client. Working days are computed using the Setting `calendar.weekend` (default Saturday and Sunday) and holiday list. |
| Money | Decimal strings with two places, for example `"125000.00"`, never JSON numbers. BigInt values (audit `sequence`, tag counters) are serialised as strings by a global serialiser. Every money field has a sibling `currency` (ISO 4217). USD licenses also carry `exchangeRate` to PKR. |
| IDs | UUID strings. Asset tags are separate: `OFT-MON-00123`. |
| Idempotency | Approve, reject, delegate, fulfil, assign, return, receive and run-job are safe to repeat. A repeated approve on a decided step returns 409 CONFLICT with the current state. Clients may send `Idempotency-Key` on POST create calls; the key is kept 24 hours in an in-process cache (one API instance in version 1) and a replay returns the first response. |
| Concurrency | Updates to Asset, Request, PurchaseRequest, PurchaseOrder and SoftwareLicense accept `If-Match` with the record `version` (an Int column on each, see section 4). A mismatch returns 409 CONFLICT. |
| Rate limits | Login: 5 attempts per 15 minutes per email and IP pair and 20 per 15 minutes per IP, then 429; one anonymous client therefore cannot block a named account for everyone else. After 10 failed logins in 30 minutes the account locks for 15 minutes (423 ACCOUNT_LOCKED); for accounts that hold admin permissions the lock grows by exponential delay instead, and an unlock (`POST /users/{id}/unlock`) notifies the user. Forgot password: 3 per hour per email and 10 per hour per IP. All other routes: 300 requests per minute per user (default, configurable). 429 carries `Retry-After`. |
| Request id | Every response has `x-request-id`. Errors include it in `details.requestId`. |
| Files | Multipart upload, 10 MB cap, content sniffed with `file-type`, random storage name; the original name is returned only in the download header. Allowed attachment types are PDF, PNG, JPEG and WEBP (CSV and XLSX are not attachments; CSV is accepted only by the import endpoints). At most 20 attachments per owner record (Setting `attach.maxPerOwner`). Every CSV export is a POST (`POST <list path>/export`, filters in the body, never a link that another site can trigger) and writes `export.csv`. When `ATTACH_SCAN=on` each upload passes the ClamAV hook first (422 FILE_REJECTED on a hit). `ownerType` is resolved through a typed registry that runs the parent record's scope check on upload and on download. Download via authenticated endpoint with `Content-Disposition: attachment`. |
| Constraint errors | A unique or check violation aborts the PostgreSQL transaction, so nothing is read after it in the same transaction. Services use `INSERT ... ON CONFLICT DO NOTHING RETURNING` followed by a `SELECT`, or a `SAVEPOINT`, and read the current holder or row from there. One helper maps the constraint name (`uq_*`, `ck_*`, section 4.6) or the trigger message prefix (for example `DISPOSAL_PENDING`) to the API error code and `details`; no code depends on a custom SQLSTATE. |
| Transactions | `PrismaService.runInTx(fn)` keeps the transaction in request-scoped storage (nestjs-cls); the audit service writes its row inside the same transaction. Transaction `maxWait` and `timeout` are 15 seconds and the pool size is at least 10. |
| Time travel | The `asOf` parameter of `POST /jobs/{name}/run` is accepted only when `NODE_ENV` is `development` or `test`, or `DEMO_MODE` is on, and never for destructive jobs (`anonymise-leavers`, `audit-purge`, `notification-purge`, `token-cleanup`, `import-cleanup`, `loan-ladder`). Otherwise 422 ENV_NOT_ALLOWED (NFR-SEC-42). |
| Error shape | `{ "statusCode": 409, "code": "CONFLICT", "message": "text", "details": {} }` |

Error codes:

| HTTP | code | When |
| --- | --- | --- |
| 400 | VALIDATION_FAILED | DTO or custom field validation failed. `details.fields` lists `{field, message}`. |
| 400 | INVALID_FILTER | Unknown filter, sort field or bad page size. |
| 401 | UNAUTHENTICATED | Missing, expired or invalid access token. |
| 401 | INVALID_CREDENTIALS | Wrong email or password. Message is identical for unknown email. |
| 403 | FORBIDDEN | Missing permission, bad Origin, or inactive account. |
| 403 | SELF_APPROVAL | The actor is the requester of the subject. |
| 403 | PASSWORD_CHANGE_REQUIRED | The account has `mustChangePassword` set. Only change-password, me and logout are allowed. |
| 404 | NOT_FOUND | Record missing or outside the user's scope. |
| 409 | CONFLICT | Duplicate unique value, asset already assigned, stale version, step already decided. |
| 409 | INVALID_TRANSITION | Status change outside the transition map. `details` has `from`, `to`, `allowed`. |
| 409 | DISPOSAL_PENDING | The asset has `disposalPending` set, so it cannot be assigned, loaned or put into a new disposal. `details` has `disposalId`. Not the same name as the notification type DISPOSAL_PENDING. |
| 409 | INSUFFICIENT_STOCK | Issue exceeds quantity on hand. `details` has `available`. |
| 409 | NO_FREE_SEAT | License has no free seat. `details` has `seatsBought`, `seatsAssigned`. |
| 409 | RECEIPT_EXCEEDS_ORDER | Goods receipt quantity above ordered. |
| 409 | NO_APPROVER | No approver resolves for a step and `approver.fallback` is unset or inactive. Nothing is saved. |
| 409 | CLEARANCE_BLOCKED | Open return lines or unrevoked seats. `details.openLines`. |
| 409 | DEPARTURE_OPEN | A leaver, or a manager or department head being deactivated, still has direct reports, a department, tickets, open requests, reservations or approval steps to hand over. `details` lists the open items. |
| 409 | REVERSAL_NOT_ALLOWED | A stock movement cannot be reversed (already reversed, outside `stock.reverseWindowDays`, not a receive or issue, or the level would go below zero). |
| 409 | RECEIPT_IN_USE | A goods receipt cannot be reversed because an asset from it is assigned, loaned, ticketed, moved or audited, or its stock is used. `details` lists the blocking records. |
| 409 | VOID_NOT_ALLOWED | An assignment cannot be voided (acknowledged and outside the window, or already closed). |
| 409 | NOT_FULLY_APPROVED | Purchase order or disposal needs approvals first. |
| 409 | IN_USE | Master data in use, can only be archived. |
| 413 | FILE_TOO_LARGE | Upload over 10 MB. |
| 415 | FILE_TYPE_NOT_ALLOWED | Content type not on the allowlist. |
| 422 | BUSINESS_RULE | Other rule failure, with `details.rule` set to a BR id. |
| 422 | QUOTES_REQUIRED | A purchase request at or above `purchase.quotesRequiredAbove` (gross) has fewer than 3 quotes and no written exception reason, or no selected quote. |
| 422 | IMPORT_HAS_ERRORS | A real import run was asked for a file that has error rows, or for a file with no passing dry run in the last 60 minutes. `details.errorRows`. |
| 422 | FILE_REJECTED | The antivirus hook rejected the file, or the per-record attachment limit was reached. |
| 422 | ENV_NOT_ALLOWED | The action is not allowed in this environment (time travel or seed reset in production). |
| 423 | ACCOUNT_LOCKED | Account locked after repeated failed logins. A holder of `users.manage` can unlock it with `POST /users/{id}/unlock`. |
| 429 | RATE_LIMITED | Too many attempts. |
| 500 | INTERNAL_ERROR | Unexpected error. No internals leaked. |
| 503 | SERVICE_BUSY | A transaction timed out waiting for the audit chain or the database (retry later). Nothing was saved. |
| 503 | UNAVAILABLE | Database down or migrations pending (health or readiness check fails). |

#### 5.2.2 Endpoint catalogue

Permission column shows the code and the scopes it may resolve to. "Any" means any signed-in user. "Public" needs no login. In every table, list endpoints accept the pagination, sort, `q` and filter parameters of 5.2.1, so these are not repeated. Response shows the type returned; `Page<T>` means the paged list shape.

##### Auth

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| POST | `/auth/login` | Public | `{email, password, returnTo?}` | 200 `{user, permissions, mustChangePassword}` and sets cookies | 401 INVALID_CREDENTIALS, 403 FORBIDDEN (inactive), 423 ACCOUNT_LOCKED, 429 RATE_LIMITED |
| POST | `/auth/logout` | Any | none | 204, cookies cleared, the current session's refresh token revoked (the cookie path `/api/v1/auth` makes it available) | none |
| POST | `/auth/refresh` | Refresh cookie | none | 204 and new cookies; old refresh token revoked. A repeat of the just-rotated token inside the grace window returns the same new pair | 401 UNAUTHENTICATED (reuse after the grace window revokes the whole family; `details.reason` IDLE when the idle limit passed) |
| POST | `/auth/forgot-password` | Public | `{email}` | 202 always, neutral message | 429 |
| POST | `/auth/reset-password` | Public | `{token, newPassword}` | 204; token single use, expires in 30 minutes; all sessions revoked | 400 VALIDATION_FAILED, 422 BUSINESS_RULE (expired or used) |
| GET | `/auth/me` | Any | none | `{user, roles, permissions: [{code, scope}], mustChangePassword}` | 401 |
| POST | `/auth/change-password` | Any (allowed while `mustChangePassword`) | `{currentPassword, newPassword}` | 204; clears `mustChangePassword`; other sessions revoked; ACCOUNT_SECURITY sent | 401 INVALID_CREDENTIALS, 400 |
| GET | `/auth/sessions` | Any (own) | none | `{id, createdAt, lastActivityAt, ip, userAgent, current}[]` for the caller | none |
| DELETE | `/auth/sessions/{id}` | Any (own) | none | 204; that session's refresh family revoked | 404 |
| POST | `/auth/sessions/revoke-others` | Any | none | 204; every session except the current one revoked | none |
| GET | `/auth/demo-accounts` | Public (only when DEMO_MODE is on and NODE_ENV is not production) | none | `{password, accounts: [{name, email, role}]}` for the login page picker (UI-023) | 404 when DEMO_MODE is off or in production |

##### Users, employees and employee events

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/users` | employees.read (OWN/TEAM/ALL) | filters: department, floor, status, managerId, role, employmentType, contractEndingBefore | Page<User> (no password fields) | 400 |
| GET | `/users/{id}` | employees.read | none | User with department, manager, desk location, roles | 404 |
| POST | `/users` | employees.manage or users.manage (ALL) | `{name, email, employeeCode, departmentId, managerId, floorLocationId, deskLocationId?, jobTitle?, phone?, joinedAt, employmentType, contractEndsAt?, roleIds?}`; floor is required and independent of the desk; `contractEndsAt` is required when `employmentType` is not EMPLOYEE; any password in the body is ignored | 201 User with `mustChangePassword` true. The server generates a one-time temporary password of at least 14 characters (only its argon2 hash is stored). With `MAIL_DRIVER=log` it is returned once as `temporaryPassword` to the creator (shown in SCR-101, never logged or audited); with SMTP configured it is emailed and not returned. `roleIds` is honoured only when the caller holds `users.manage`, and only for roles the caller may grant; any other caller creates an EMPLOYEE only user and a non-empty `roleIds` gets 422 BUSINESS_RULE (BR-188) with a `user.create.denied` row. SYSTEM_ADMIN or SUPER_ADMIN in `roleIds` always gets 422 BUSINESS_RULE; those roles go through `/admin-changes` | 400, 403, 409 (email or code exists), 422 |
| PATCH | `/users/{id}` | employees.manage (ALL) or own profile fields | partial User fields (including `employmentType`, `contractEndsAt`, `managerId`; `roleIds` follows the same rule as `POST /users`; setting `status` INACTIVE for a manager or department head follows the departure checklist) | User | 400, 404, 409 |
| POST | `/users/{id}/deactivate` | users.manage | `{reason}` | User; sessions revoked; blocked if the last SYSTEM_ADMIN or the last SUPER_ADMIN | 409 CONFLICT, 409 DEPARTURE_OPEN |
| POST | `/users/{id}/reset-password` | users.manage | `{reason}` | 202. Issues a new one-time temporary password (14 characters or more), sets `mustChangePassword`, revokes all sessions of the target, notifies the target (PASSWORD_RESET_BY_ADMIN) and writes `auth.password.reset.admin` with the reason. With `MAIL_DRIVER=log` the password is returned once as `temporaryPassword` to the authorised admin and never written to a log in production; with SMTP it is emailed. Refused with 422 BUSINESS_RULE (BR-188) when the target holds SYSTEM_ADMIN or SUPER_ADMIN: those go through `POST /admin-changes` with `changeType` PASSWORD_RESET, and the result is delivered by email only and never shown on screen | 404, 422 |
| POST | `/users/{id}/unlock` | users.manage | `{reason?}` | User; clears `lockedUntil` and the failed-login counter; audit row `user.unlock`; ACCOUNT_UNLOCKED sent | 404, 409 CONFLICT (not locked) |
| GET | `/users/{id}/sessions` | users.manage | none | Sessions of that user (same shape as `/auth/sessions`) | 404 |
| POST | `/users/{id}/revoke-sessions` | users.manage | `{reason}` | 204; every refresh token of the user revoked and `tokenVersion` raised (forced sign-out) | 404 |
| POST | `/users/bulk-department` | employees.manage | `{userIds: [] (max 200), departmentId, reason}` | `{changed}`; all or nothing: if any user fails nothing changes and the failures are listed; one audit row per user (`user.bulk_department`) | 400, 422 |
| GET | `/users/contracts-ending` | employees.manage | filter: days (default 30, from Setting `contract.alertDays`), employmentType | Page<User> with `contractEndsAt`, days left and holdings count | none |
| GET | `/employees/tree` | employees.read (ALL) | filter: departmentId | `{nodes: [{userId, name, managerId, status}], cycles: [], orphans: []}` for the reporting lines | none |
| GET | `/users/{id}/holdings` | employees.read | none | `{assets, seats, loans, openTickets}` held by the person | 404 |
| GET | `/employee-events` | employees.read | filter: type, status, userId, effectiveFrom, effectiveTo | Page<EmployeeEvent> | 400 |
| POST | `/employee-events` | employees.manage (ALL) | JOINER `{userId, effectiveDate, kitId?, toFloorLocationId, toDeskLocationId?}`; LEAVER `{userId, effectiveDate, note?}`; MOVER `{userId, effectiveDate, toDepartmentId?, toManagerId?, toFloorLocationId?, toDeskLocationId?, note?}` (floor and desk are changed independently; at least one field must change) | 201 EmployeeEvent. JOINER creates a pre-approved kit Request. LEAVER sets status NOTICE and creates the return request and ClearanceLines. MOVER stores the change, applied on the effective date by the job | 400, 409 (open event exists), 422 BUSINESS_RULE |
| GET | `/employee-events/{id}` | employees.read | none | EmployeeEvent with ClearanceLines and generated requests | 404 |
| GET | `/employee-events/{id}/departure` | employees.manage | none | Departure checklist: `{reports[], departmentsHeaded[], tickets[], openRequests[], reservations[], pendingApprovals[]}` with the chosen replacement for each open item | 404 |
| POST | `/employee-events/{id}/departure/reassign` | employees.manage | `{reports: [{userId, newManagerId}], departments: [{departmentId, newHeadId or null, reason?}], tickets: [{ticketId, assigneeId}], approvalsTo?: userId}`. Open requests of the leaver are cancelled with the reason "leaver" and reservations cancelled automatically | `{resolved, remaining}`; applied in one transaction, each change audited with the event `correlationId`; the leaver's delegations are ended; DEPARTURE_REASSIGNED sent | 400, 409 CONFLICT (new owner inactive or the leaver), 422 |
| POST | `/employee-events/{id}/cancel` | employees.manage | `{reason}` | EmployeeEvent | 409 INVALID_TRANSITION |
| GET | `/employee-events/{id}/clearance` | employees.read or clearance.signoff | none | ClearanceLine[] with ReturnLineStatus, seat revocations, sign-offs | 404 |
| PATCH | `/clearance-lines/{id}` | assets.assign or licenses.assign | `{status, note}` (ReturnLineStatus) | ClearanceLine | 409 INVALID_TRANSITION |
| POST | `/employee-events/{id}/signoff` | clearance.signoff | `{side: "IT" or "ADMIN", note?}` | EmployeeEvent | 403 |
| POST | `/employee-events/{id}/clear` | clearance.signoff | none | EmployeeEvent cleared. The user becomes INACTIVE on the day after the last working day (the login check refuses from 00:00 and the `employee-events` job sets the status) | 409 CLEARANCE_BLOCKED, 409 DEPARTURE_OPEN |

##### Roles, permissions and delegations

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/permissions` | roles.manage or settings.read | none | Permission[] `{code, description, scopesAllowed}` | 403 |
| GET | `/roles` | roles.manage or settings.read | none | Page<Role> with permissions | 403 |
| POST | `/roles` | roles.manage | `{name, description, permissions: [{code, scope}]}` | 201 Role | 400, 409 |
| GET | `/roles/{id}` | roles.manage or settings.read | none | Role | 404 |
| PUT | `/roles/{id}` | roles.manage | `{name, description, permissions: [{code, scope}]}` | Role; permission cache refreshed | 409 CONFLICT if it would remove settings.manage, users.manage or roles.manage from the last holder, 422 BUSINESS_RULE (BR-176) if it would give approvals.override, approvals.decide.any or superadmin.manage to a role other than SUPER_ADMIN or remove one from its last holder |
| DELETE | `/roles/{id}` | roles.manage | none | 204; only roles with no users | 409 IN_USE |
| PUT | `/users/{id}/roles` | users.manage; a change touching SUPER_ADMIN also needs superadmin.manage | `{roleIds: [], reason}` | User for ordinary roles. A grant or removal of SYSTEM_ADMIN or SUPER_ADMIN returns 202 with a PendingAdminChange (two-person rule, BR-186) | 409 CONFLICT (last SYSTEM_ADMIN or last SUPER_ADMIN), 422 BUSINESS_RULE (self-assignment, BR-188), 403 FORBIDDEN |
| GET | `/delegations` | requests.approve (OWN) or delegations.manage (ALL) | filter: mine, active | Page<Delegation> | none |
| POST | `/delegations` | requests.approve (OWN) or delegations.manage (for another approver) | `{delegatorId?, delegateId, startsAt, endsAt, reason?}` | 201 Delegation. Window at most 90 days (Setting `delegation.maxDays`) and one active window per delegator | 400 (end before start, self, window too long), 409 CONFLICT (overlapping window) |
| DELETE | `/delegations/{id}` | requests.approve (OWN) or delegations.manage | none | 204; sets `revokedAt` (early end, BR-010) | 404 |

##### Master data: departments, locations, categories, fields, models, vendors

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/departments` | Any | filter: archived | Page<Department> | none |
| POST | `/departments` | settings.manage | `{name, headId, defaultKitId?}` | 201 Department | 409 |
| PATCH | `/departments/{id}` | settings.manage | partial | Department | 404, 409 |
| POST | `/departments/{id}/archive` | settings.manage | none | Department | 409 IN_USE (active users) |
| GET | `/locations` | Any | filter: parentId, floor, type, tree=true | Location[] or tree | none |
| POST | `/locations` | settings.manage | `{name, type: SITE, BUILDING, FLOOR, ROOM, DESK, AREA, code?, parentId, site}` | 201 Location | 409 |
| PATCH | `/locations/{id}` | settings.manage | partial; move by parentId | Location | 409 (cycle) |
| POST | `/locations/{id}/archive` | settings.manage | none | Location | 409 IN_USE |
| GET | `/categories` | Any | filter: kind, parentId, tree | Category[] or tree | none |
| POST | `/categories` | settings.manage | `{name, kind, parentId, usefulLifeMonths, depreciationMethod, tagPrefix, salvagePercent, requiresDataWipe, isLoanPoolEligible, isDeskBound, managedByRoleId, sortOrder}` | 201 Category; creates TagSequence for the prefix | 409 (name or prefix) |
| PATCH | `/categories/{id}` | settings.manage | partial; `kind` cannot change once items exist | Category | 409 IN_USE |
| POST | `/categories/{id}/archive` | settings.manage | none | Category | 409 IN_USE if active children or items |
| GET | `/custom-fields` | Any | filter: categoryId, archived | Page<CustomFieldDefinition> | none |
| POST | `/custom-fields` | settings.manage | `{categoryId, target, key, label, type, options?, required, helpText?, sortOrder}` | 201 definition | 409 (key exists in category) |
| PATCH | `/custom-fields/{id}` | settings.manage | `{label, options, required, helpText, sortOrder}`; `type` and `key` immutable once values exist | definition | 409 IN_USE |
| POST | `/custom-fields/{id}/archive` | settings.manage | none | definition; values kept, hidden on forms | none |
| GET | `/item-models` | Any | filter: categoryId, q, isRequestable | Page<ItemModel> | none |
| POST | `/item-models` | catalogue.manage | `{categoryId, manufacturer, name, modelNumber?, sku?, specs, unit, packSize?, isSerialised, reorderPoint, reorderQuantity, defaultUnitCost, currency, preferredVendorId?, isLoanPoolModel, isRequestable, customFields}` | 201 ItemModel | 400, 409 |
| PATCH | `/item-models/{id}` | catalogue.manage | partial | ItemModel | 404, 409 |
| POST | `/item-models/{id}/archive` | catalogue.manage | none | ItemModel | none |
| GET | `/vendors` | Any (read), purchases.read for contact detail | filter: q, archived | Page<Vendor> | none |
| POST | `/vendors` | vendors.manage | `{name, contactName, phone, email, address, taxNumber, paymentTerms?, isRepairShop, notes}` | 201 Vendor; documents are attached through `/attachments` with ownerType VENDOR | 409 |
| PATCH | `/vendors/{id}` | vendors.manage | partial | Vendor | 404 |
| POST | `/vendors/{id}/archive` | vendors.manage | none | Vendor | none |

##### CSV imports

One shared import service covers users, vendors, locations, licenses, opening stock balances and assets (entity names `users`, `vendors`, `locations`, `licenses`, `opening-stock`, `assets`). Files are UTF-8 CSV with a header row, at most 5 MB and 5,000 rows (Setting `import.maxRows`). A real run is accepted only for the same file (matched by SHA-256) that passed a dry run in the last 60 minutes, and it is all or nothing: one transaction, one audit row per created or changed record. A rejected file changes nothing and is not stored. Permission per entity: users need `users.manage` or `employees.manage`; vendors `vendors.manage`; locations `settings.manage`; licenses `licenses.manage`; opening stock `stock.issue`; assets `assets.import`. No separate import code exists (see 5.5 rule 14).

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/imports/{entity}/template` | entity code | none | CSV template with the header row and one example row | 404 |
| POST | `/imports/{entity}` | entity code | multipart `file`, `dryRun` (default true) | Dry run: 200 ImportBatch `{id, entity, dryRun: true, fileHash, toCreate, toUpdate, rejected, errors[first 200: row, column, value, message]}`; writes nothing. Real run: 201 ImportBatch `{dryRun: false, created, updated}`. Users: the manager is matched by employee code, cycles are detected over the whole file, every user gets EMPLOYEE only and a temporary password, and the passwords come back once as a credentials CSV (`GET /imports/{id}/credentials.csv`, one download, not stored). Opening stock: one RECEIVE movement per row with reference "opening balance" and the batch id | 400 VALIDATION_FAILED (bad header), 403, 413, 415, 422 IMPORT_HAS_ERRORS |
| GET | `/imports` | any entity code (rows of entities the caller may import) | filters: entity, dryRun, byUserId | Page<ImportBatch> | none |
| GET | `/imports/{id}` | entity code of the batch | none | ImportBatch with counts and the first 200 errors | 404 |
| GET | `/imports/{id}/errors.csv` | entity code of the batch | none | CSV error report with every error row (formula-safe) | 404 |
| GET | `/imports/{id}/credentials.csv` | users.manage or employees.manage, the importer only | none | Credentials CSV of a users import, once | 404, 410 (already downloaded) |

##### Settings, approval rules, kits, request types

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/settings` | settings.manage or settings.read | filter: prefix | Setting[] `{key, value, type, description, updatedAt}` | 403 |
| GET | `/settings/public` | Any | none | Non-secret values the UI needs (thresholds, currency, loan days; the keys marked Public in section 4.3) | none |
| PUT | `/settings/{key}` | settings.manage | `{value, reason?}` validated by key type | Setting; audit logged. For keys `approver.*` the call returns 202 with a PendingAdminChange (changeType SETTING) and the value is applied only after a different System Admin or Super Admin confirms (R-22, BR-186). The fallback approver must be an active user who can decide approvals (holds `requests.approve`) and may not be the requester | 400 VALIDATION_FAILED, 422 BUSINESS_RULE (fallback cannot approve) |
| GET | `/approval-rules` | settings.manage or settings.read | filter: subject, active | Page<ApprovalRule> with steps | 403 |
| POST | `/approval-rules` | settings.manage | `{name, subject, requestTypeId?, categoryId?, departmentId?, minAmount?, maxAmount?, priority, isAdditive, active, steps: [{stepOrder, approverType, roleId?, userId?, positionKey?}]}` | 202 PendingAdminChange (changeType APPROVAL_RULE); the rule is created when a second administrator confirms | 400 (gap in order, unknown approver) |
| PUT | `/approval-rules/{id}` | settings.manage | same as create | 202 PendingAdminChange (changeType APPROVAL_RULE); after confirmation the rule changes and existing saved chains stay unchanged | 404 |
| POST | `/approval-rules/{id}/archive` | settings.manage | none | 202 PendingAdminChange (changeType APPROVAL_RULE) | none |
| POST | `/approval-rules/simulate` | settings.manage | `{subject, requestTypeId?, categoryId?, departmentId?, amount, requesterId}` | Chain preview `{steps, matchedRules}` | 400 |
| GET | `/kits` | Any (read), settings.manage (edit) | filter: departmentId | Page<Kit> with items | none |
| POST | `/kits` | settings.manage | `{name, description?, baseKitId?, departmentId?, roleId?, preApproved, items: [{itemModelId or softwareLicenseId, quantity, deskBound}]}` | 201 Kit | 400 |
| PUT | `/kits/{id}` | settings.manage | same | Kit | 404 |
| POST | `/kits/{id}/archive` | settings.manage | none | Kit | none |
| GET | `/request-types` | Any | filter: kind, active | Page<RequestType> | none |
| POST | `/request-types` | settings.manage | `{code, name, kind, formSchema: [{key, label, type, options, required}], approvalSubject, requiresApproval, approvalRuleId?, allowUrgent, description?}` | 201 RequestType | 409 |
| PATCH | `/request-types/{id}` | settings.manage | partial | RequestType | 404 |
| GET | `/tag-sequences` | settings.manage or settings.read | none | `{prefix, nextValue, categoryId}[]` | 403 |

##### Assets

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/assets` | assets.read (OWN/TEAM/ALL) | filters: categoryId, itemModelId, status, condition, locationId, holderId, warrantyEndBefore, needsLabel, customFields[key]=value | Page<Asset>; cost fields omitted without assets.cost.read | 400 |
| GET | `/assets/{id}` | assets.read | none | Asset with model, holder, location, customFields. `purchaseCost`, `taxAmount`, `salvageValue` and `bookValue` are present only with assets.cost.read or reports.finance (otherwise `costMasked: true`) | 404 |
| GET | `/assets/by-tag/{tag}` | assets.read | none | Asset (QR lookup; 404 if outside scope) | 404 |
| POST | `/assets` | assets.create (ALL, category owner roles) | `{itemModelId, serial, status?, condition, locationId, purchaseDate, purchaseCost, currency, vendorId, invoiceRef, warrantyEnd, salvageValue, usefulLifeMonthsOverride?, taxAmount?, inServiceDate, isLoanPool?, notes?, customFields}` | 201 Asset with generated tag | 400, 409 (serial duplicate), 403 |
| PATCH | `/assets/{id}` | assets.update (cost fields also need assets.cost.read) | partial; status excluded | Asset | 400, 404, 409 |
| POST | `/assets/{id}/status` | assets.update | `{toStatus, reason, ref?}` | Asset; writes an AssetHistory row | 409 INVALID_TRANSITION |
| POST | `/assets/{id}/assign` | assets.assign | `{userId or locationId, expectedReturnAt?, conditionOut, note, requestId?}` | 201 Assignment; asset status ASSIGNED in same transaction | 409 CONFLICT (already assigned, details has current holder), 409 INVALID_TRANSITION, 409 DISPOSAL_PENDING |
| POST | `/assets/{id}/transfer` | assets.assign | `{toUserId or toLocationId, reason, conditionOut?, expectedReturnAt?, requestId?}` | 201 new Assignment. The open assignment closes (closeReason TRANSFERRED, condition in recorded) and the new one opens in the same transaction; the new holder gets an acknowledgement task. A request of kind TRANSFER calls this on fulfil | 400, 409 CONFLICT (no open assignment, or same holder), 409 DISPOSAL_PENDING, 409 INVALID_TRANSITION |
| POST | `/assignments/{id}/void` | assets.assign | `{reason}` (10 to 1,000 characters) | Assignment with status VOIDED (kept, never deleted); asset back to its earlier status; the acknowledgement task is cancelled; ASSIGNMENT_VOIDED sent. Allowed before acknowledgement or inside Setting `assignment.voidWindowHours` | 409 VOID_NOT_ALLOWED, 404 |
| POST | `/assets/{id}/move` | assets.assign | `{locationId, reason}` | Asset; writes an AssetHistory row with the old and new location and `asset.move`. Only for assets with no holder (IN_STOCK, IN_REPAIR, LOST); an asset held by a person moves by transfer or when the holder's desk changes | 409 INVALID_TRANSITION, 409 DISPOSAL_PENDING, 404 |
| POST | `/assets/bulk-move` | assets.assign | `{ids: [] (max 200), locationId, reason, correlationId?}` (also used by scan-to-move, one shared reason and correlation id) | `{moved}`; all or nothing: if any asset fails nothing changes and the failures are listed | 400 (over 200), 422 |
| POST | `/assets/bulk-status` | assets.assign and assets.update | `{ids: [] (max 200), toStatus, reason}` | `{changed}`; each asset checked against the allowed manual transitions; all or nothing | 400 (over 200), 409 INVALID_TRANSITION |
| POST | `/assets/{id}/acknowledge` | assets.read (OWN) | `{condition?, note?}` | Assignment with `acknowledgedAt` | 403, 409 |
| POST | `/assets/{id}/return` | assets.assign | `{conditionIn, lineStatus, dataWipeMethod?, wipedById?, wipedAt?, note}` | Assignment closed; asset IN_STOCK, or IN_REPAIR when damaged. For categories with `requiresDataWipe` the `dataWipeMethod` (CLEAR, PURGE, DESTROY or NOT_APPLICABLE) and who wiped are required before the asset can go IN_STOCK | 409 CONFLICT (no open assignment), 422 BUSINESS_RULE (wipe record missing) |
| GET | `/assets/{id}/history` | assets.read | filter: type | Page of timeline items (AssetHistory, Assignment, Loan, MaintenanceTicket and AuditLog entries) | 404 |
| GET | `/assets/{id}/assignments` | assets.read | none | Page<Assignment> | 404 |
| GET | `/assets/{id}/depreciation` | assets.cost.read or reports.finance (ALL) | `asOf?` | `{method, usefulLifeMonths, salvageValue, monthlyCharge, accumulated, bookValue, schedule?}` | 404 |
| GET | `/assets/{id}/label` | assets.label | `?format=pdf` or `png`, `size` | Label file (QR plus tag text) | 404 |
| POST | `/assets/labels` | assets.label | `{ids: [], layout: "A4-3x8" or "ROLL-50x25", reprintReason?}` (a reason is required for a reprint) | PDF sheet (Unicode font that includes Urdu); sets `labelPrintedAt` and increments `labelPrintCount` on each asset | 400 (over 200 ids) |
| POST | `/assets/export` | assets.read | filters as in the list, in the body | CSV file (UTF-8 with BOM, formula-safe); writes `export.csv` | 400 (over 50,000 rows) |
| POST | `/assets/import` | assets.import | CSV upload, `dryRun` flag (the same as `POST /imports/assets`) | `{created, errors}` | 400, 422 IMPORT_HAS_ERRORS |
| GET | `/asset-audits` | assets.audit | filters: status, locationId | Page<AssetAudit> | none |
| POST | `/asset-audits` | assets.audit | `{locationId, note?}` (a floor or room) | 201 AssetAudit OPEN with the expected asset count | 409 CONFLICT (open audit for the location) |
| POST | `/asset-audits/{id}/scans` | assets.audit | `{tag, scannedLocationId?}` | 201 AssetAuditScan with result FOUND_OK, WRONG_PLACE or UNREGISTERED | 409 (audit closed) |
| POST | `/asset-audits/{id}/close` | assets.audit | none | AssetAudit CLOSED with counts, missing list and accuracy percent | 409 |
| GET | `/asset-audits/{id}` | assets.audit | none | AssetAudit with scans and the missing assets | 404 |

##### Loans and reservations

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/loans` | loans.manage (ALL) or assets.read (OWN) | filters: status, borrowerId, itemModelId, overdue, lossReviewPending | Page<Loan> | none |
| POST | `/loans/checkout` | loans.manage | `{assetId, borrowerId, dueAt?, conditionOut, note}`; due defaults to Setting `loan.periodWorkingDays` working days | 201 Loan, asset ON_LOAN | 409 CONFLICT, 409 INVALID_TRANSITION, 409 DISPOSAL_PENDING |
| POST | `/loans/{id}/extend` | loans.manage or borrower | `{reason}` | Loan EXTENDED with new due date | 409 CONFLICT (extension limit reached, BR-031), 422 BUSINESS_RULE |
| POST | `/loans/{id}/return` | loans.manage | `{conditionIn, lineStatus, note}` | Loan RETURNED; reservation queue offered | 409 |
| POST | `/loans/{id}/mark-lost` | loans.manage | `{reason}` | Loan LOST; the asset is flagged `lossReviewPending` and becomes LOST only when a reviewer confirms (BR-040) | 409 INVALID_TRANSITION |
| POST | `/loans/{id}/resolve-lost` | loans.manage | `{outcome: FOUND or WRITE_OFF, note}` | FOUND: asset IN_STOCK, Loan RETURNED. WRITE_OFF: asset LOST and a WRITE_OFF approval opens | 409 |
| GET | `/loan-reservations/calendar` | loans.manage or assets.read | filters: itemModelId (required), from, to | `{days: [{date, activeLoans, heldReservations, free}], queue[]}` for pool-eligible models of any category | 400 |
| GET | `/loan-reservations` | loans.manage or own | filters: itemModelId, status | Page<LoanReservation> | none |
| POST | `/loan-reservations` | requests.create | `{itemModelId, neededFrom?, note?}` | 201 LoanReservation (status WAITING) with queue position | 409 CONFLICT (duplicate) |
| DELETE | `/loan-reservations/{id}` | loans.manage or owner | none | 204 | 404 |
| POST | `/loan-reservations/{id}/fulfil` | loans.manage | `{assetId}` | Loan ACTIVE; the reservation is FULFILLED when the item is collected (it is OFFERED while the hold is open) | 409 |

##### Licenses and seats

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/licenses` | licenses.read (OWN/TEAM/ALL) | filters: vendorId, licenseType, renewalBefore, hasFreeSeats, hasReclaimCandidates | Page<SoftwareLicense> with seatsBought, seatsAssigned | none |
| GET | `/licenses/{id}` | licenses.read | none | SoftwareLicense with seats summary | 404 |
| POST | `/licenses` | licenses.manage | `{categoryId, name, vendorId, licenseType, seatsBought, costPerSeat, currency, exchangeRateToPkr? (default: Setting fx.usdToPkr for USD), exchangeRateDate?, billingCycle, startDate, renewalDate, autoRenew, ownerId, costDepartmentId?, adminAccount, customFields}` | 201 | 400 |
| PATCH | `/licenses/{id}` | licenses.manage | partial; lowering seatsBought below seatsAssigned refused | SoftwareLicense | 409 CONFLICT |
| GET | `/licenses/{id}/seats` | licenses.read | filter: active | Page<LicenseSeat> | 404 |
| POST | `/licenses/{id}/seats` | licenses.assign | `{userId, requestId?, note}` | 201 LicenseSeat (row lock on license; `lastUsedAt` starts empty) | 409 NO_FREE_SEAT, 409 CONFLICT (user already holds one, for PER_SEAT) |
| POST | `/license-seats/{id}/revoke` | licenses.assign | `{reason}` | LicenseSeat with `revokedAt` | 409 CONFLICT (already revoked) |
| POST | `/license-seats/{id}/confirm-access` | licenses.assign | `{confirmedAction: "GRANTED" or "REVOKED"}` | LicenseSeat (manual vendor step ticked) | 404 |
| POST | `/licenses/{id}/renew` | licenses.renew | `{newRenewalDate, seatsBought?, costPerSeat?, exchangeRateToPkr?}` | SoftwareLicense with a renewal record showing the rate and its date. When the annual cost converted to PKR exceeds Setting `license.renewalApprovalAmount` the renewal is PENDING_APPROVAL and returns 202 with an approval chain of subject LICENSE_RENEWAL (seeded rule: Finance head); it is applied when approved | 400, 409 CONFLICT (a renewal is already pending) |
| GET | `/licenses/reclaim-candidates` | licenses.assign | filters: licenseId, days (default Setting `license.reclaimDays`, 60) | Page of `{seatId, licenseId, product, userId, name, lastUsedAt, daysUnused, costPerSeat, noticeStatus}` for active seats not used for the period and every seat held by an INACTIVE user. When a notice period (Setting `license.reclaimNoticeDays`, 7) ends with no reply the `license-reclaim` job creates a revoke task for IT; the seat is freed only when IT revokes it | none |
| PATCH | `/license-seats/{id}` | licenses.assign | `{lastUsedAt}` | LicenseSeat with `lastUsedAt` updated by hand | 404, 400 |
| POST | `/licenses/{id}/usage-import` | licenses.assign | CSV `email,lastUsedAt` (multipart, `dryRun` flag) | `{matched, unmatched[]}` | 400, 413 |
| POST | `/license-seats/{id}/reclaim-notice` | licenses.assign | `{note?}` | LicenseSeat with `reclaimNoticeAt`; SEAT_RECLAIM_NOTICE sent to the holder and the line manager | 409 CONFLICT (notice already open) |
| POST | `/license-seats/{id}/reclaim-reply` | holder or line manager of the seat | `{stillNeeded: true, note?}` | LicenseSeat; the usage date is reset and the notice closed | 404, 409 |

##### Requests, approvals

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/requests` | requests.read (OWN/TEAM/ALL) | filters: kind, status, requesterId, urgent, createdFrom, createdTo | Page<Request> | none |
| GET | `/requests/{id}` | requests.read, or a current or past approver or active delegate of the request | none | Request with lines, approvals, comments, links | 404 |
| POST | `/requests` | requests.create (OWN); `requesterId` of another user needs requests.create.onbehalf | `{requestTypeId, reason, urgent, urgentReason?, requesterId?, beneficiaryId?, lines: [{itemModelId or softwareLicenseId or assetId, quantity, note}], formData, submit}` | 201 Request (DRAFT or, when `submit` true, PENDING_APPROVAL with saved chain). `estimatedUnitCost` and `estimatedValue` are never taken from the client: the server sets them from `ItemModel.defaultUnitCost` (or the last receipt cost) | 400, 422 BUSINESS_RULE |
| PATCH | `/requests/{id}` | requests.create (OWN) | editable only in DRAFT | Request | 409 INVALID_TRANSITION |
| POST | `/requests/{id}/submit` | requests.create (OWN) | none | Request with chain saved as Approval rows | 409 INVALID_TRANSITION |
| POST | `/requests/{id}/cancel` | requests.create (OWN, the requester, only before fulfilment starts) or requests.fulfil | `{reason}`; required (10 to 1,000 characters) only when requests.fulfil cancels | Request CANCELLED, open approvals CANCELLED. A request in IN_FULFILMENT can be cancelled only by a requests.fulfil holder, who must give a reason; reservations are released and issued items are returned or reversed | 403 FORBIDDEN (requester at IN_FULFILMENT), 409 INVALID_TRANSITION (already final) |
| PATCH | `/requests/{id}/lines/{lineId}/cost` | requests.fulfil or reports.finance | `{estimatedUnitCost, reason}` | RequestLine with the new cost and `estimatedValue`; audited with before and after | 404, 400 |
| POST | `/requests/{id}/fulfil` | requests.fulfil | `{lines: [{lineId, assetId or softwareLicenseId or stockLocationId, quantity}], urgentBeforeApproval?}` | Request IN_FULFILMENT or COMPLETED; creates assignments, seats or stock issues in one transaction | 409 NOT_FULLY_APPROVED (unless urgent and under limit), 409 NO_FREE_SEAT, 409 INSUFFICIENT_STOCK |
| GET | `/requests/{id}/comments` | requests.read | none | Comment[] | 404 |
| POST | `/requests/{id}/comments` | requests.read | `{body}` | 201 Comment (entity Comment, `requestId` set); notifies parties | 400 |
| GET | `/approvals` | requests.approve, or any user who holds a pending step or an active delegation; `all=true` needs approvals.decide.any | filters: status (PENDING, ESCALATED), subject (REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL), mine, delegatedToMe, all | Page<Approval> (inbox, or every pending step for a Super Admin) | 403 FORBIDDEN (all without the code) |
| GET | `/approvals/{id}` | requests.approve or subject owner | none | Approval with subject summary | 404 |
| POST | `/approvals/{id}/approve` | requests.approve (current step approver or active delegate), or approvals.decide.any (any current step) | `{comment?}` | Approval APPROVED; next step becomes PENDING or request APPROVED. A step in ESCALATED stays live: the escalation target and the original approver may both decide it, the first decision wins | 409 CONFLICT (not current step or already decided), 403 SELF_APPROVAL |
| POST | `/approvals/{id}/reject` | requests.approve, or approvals.decide.any (any current step) | `{comment}` required, at least 10 characters (Setting `approval.rejectMinChars`) | Approval REJECTED; subject REJECTED | 400 VALIDATION_FAILED (no reason or under 10 characters), 409 |
| POST | `/approvals/{id}/delegate` | requests.approve (current approver) | `{delegateId, endsAt?}` | Delegation created from now to `endsAt` (default end of the next working day) and linked to the step | 400 |
| POST | `/approvals/{id}/override` | approvals.override | `{reason}` (10 to 1,000 characters). `{id}` is the current step of the subject | 200 `{subjectType, subjectId, status: APPROVED, overrideApprovalId, skippedSteps[], overriddenAt}`; steps SKIPPED_BY_OVERRIDE; APPROVAL_OVERRIDDEN sent | 400 VALIDATION_FAILED (no or short reason), 403 FORBIDDEN, 403 SELF_APPROVAL (requester), 409 CONFLICT (step not current or already decided), 409 INVALID_TRANSITION (subject not PENDING_APPROVAL) |

##### Stock

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/stock-locations` | stock.read | filter: kind (STORE, PANTRY), floor | StockLocation[] | none |
| POST | `/stock-locations` | settings.manage | `{name, kind, locationId, responsiblePersonId?, responsibleName?}` | 201 | 409 |
| GET | `/stock/levels` | stock.read | filters: stockLocationId, itemModelId, categoryId, belowReorder | Page<StockLevel> | none |
| GET | `/stock/movements` | stock.read | filters: type, itemModelId, stockLocationId, from, to | Page<StockMovement> | none |
| POST | `/stock/receive` | stock.issue | `{stockLocationId, lines: [{itemModelId, quantity, unit: PACK or PIECE, unitCost}], reference}`; a PACK quantity is multiplied by `ItemModel.packSize` and stock is kept in pieces | StockMovement[] (RECEIVE) | 400 |
| POST | `/stock/issue` | stock.issue | `{stockLocationId, itemModelId, quantity, recipientUserId?, requestId?, reference}` | 201 StockMovement (ISSUE) | 409 INSUFFICIENT_STOCK |
| POST | `/stock/bulk-issue` | stock.issue | `{fromStockLocationId, toPantryId, recipientName, recipientUserId?, lines: [{itemModelId, quantity}]}` | StockMovement[] (BULK_ISSUE at the store paired with TRANSFER_IN at the pantry through `counterpartId`) | 409 INSUFFICIENT_STOCK |
| POST | `/stock/transfer` | stock.issue | `{fromStockLocationId, toStockLocationId, lines: [{itemModelId, quantity}], reason}` | StockMovement[] (TRANSFER_OUT, TRANSFER_IN; a return from a pantry to the store is TRANSFER_OUT paired with RETURN) | 409 INSUFFICIENT_STOCK |
| POST | `/stock/adjustments` | stock.adjust | `{stockLocationId, itemModelId, delta, reasonCode: AdjustmentReason (COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR, THEFT), note, attachmentId?}`; a proof attachment is required for EXPIRED and DAMAGED when the adjustment is over the approval limits (422 BUSINESS_RULE) | 201 StockAdjustment. Status APPLIED with its ADJUST StockMovement when under both limits (Settings `stock.adjustApprovalAmount`, `stock.adjustApprovalPercent`), otherwise PENDING_APPROVAL with an approval chain (subject STOCK_ADJUSTMENT) and no movement yet | 400, 409 INSUFFICIENT_STOCK |
| POST | `/stock/movements/{id}/reverse` | stock.adjust | `{reasonCode: RECEIPT_ERROR or ISSUE_ERROR, note}` | 201 StockAdjustment that writes an opposite ADJUST movement linked to the original (`reversesMovementId`); goes through approval when over the limits; the original is never edited. Only RECEIVE and ISSUE movements, once each | 409 REVERSAL_NOT_ALLOWED, 409 INSUFFICIENT_STOCK |
| GET | `/stock/adjustments` | stock.adjust or stock.approve (or a current or past approver) | filter: status, stockLocationId | Page<StockAdjustment> | none |
| POST | `/stock/adjustments/{id}/decision` | stock.approve | `{decision: APPROVE or REJECT, comment}` | StockAdjustment APPLIED (movement written in the same transaction, level re-checked) or REJECTED | 403 SELF_APPROVAL, 409 INSUFFICIENT_STOCK |
| GET | `/stock/counts` | stock.count | filters: stockLocationId, month, status | Page<StockCount> | none |
| POST | `/stock/counts` | stock.count | `{stockLocationId, month}` | 201 StockCount (periodMonth set) with lines prefilled with expected quantities | 409 (open count exists) |
| GET | `/stock/counts/{id}` | stock.count | none | StockCount with StockCountLines | 404 |
| PUT | `/stock/counts/{id}/lines` | stock.count | `{lines: [{lineId, countedQty, note}]}` | StockCount | 409 (submitted) |
| POST | `/stock/counts/{id}/submit` | stock.count | none | StockCount SUBMITTED; each non-zero variance becomes a StockAdjustment (COUNT_CORRECTION) through the approval rule, and the count becomes APPLIED when all are applied | 409 |

##### Tickets and maintenance schedules

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/tickets` | tickets.read (OWN/TEAM/ALL) | filters: status, priority, assetId, assigneeId, type | Page<MaintenanceTicket> | none |
| GET | `/tickets/{id}` | tickets.read | none | Ticket with asset, warranty end, costs, comments, loaner | 404 |
| POST | `/tickets` | tickets.create (OWN) | `{assetId, title?, description, priority, type?}` | 201 Ticket OPEN (`title` defaults to the first 150 characters of the description); asset IN_REPAIR | 409 INVALID_TRANSITION (asset already in repair is allowed and linked), 404 |
| PATCH | `/tickets/{id}` | tickets.manage | `{status, assigneeId, vendorId, warrantyClaim, warrantyClaimRef, diagnosis, partsCost, labourCost, downtimeHours, resolution}` | Ticket | 409 INVALID_TRANSITION |
| POST | `/tickets/{id}/loaner` | tickets.manage | `{assetId}` | Ticket; loaner assigned to holder | 409 CONFLICT |
| POST | `/tickets/{id}/close` | tickets.manage | `{resolution, returnTo: HOLDER or STOCK}` | Ticket CLOSED; asset back to the holder or stock, except that when `recommendRetire` is true the asset stays IN_REPAIR until the disposal is proposed or the recommendation is cleared. `recommendRetire` is true when total cost is over Setting `repair.replaceRatio` (default 50%) of book value (compared only when the caller may see cost) or the asset is past useful life | 409 |
| POST | `/tickets/{id}/reopen` | tickets.manage, or the reporter (OWN) | `{reason}` | Ticket reopened (OPEN). Allowed from RESOLVED or CLOSED within Setting `ticket.reopenDays` (default 7). RESOLVED tickets close automatically after `ticket.autoCloseDays` (default 3) | 409 INVALID_TRANSITION, 422 BUSINESS_RULE (window passed) |
| POST | `/tickets/{id}/comments` | tickets.read | `{body}` | Comment (`ticketId` set) | 400 |
| GET | `/maintenance-schedules` | tickets.manage | filter: active | Page<MaintenanceSchedule> | none |
| POST | `/maintenance-schedules` | tickets.manage | `{assetId or categoryId, title, checklist?, intervalDays, nextDueDate, leadDays?}` | 201 | 400 |
| PATCH | `/maintenance-schedules/{id}` | tickets.manage | partial | MaintenanceSchedule | 404 |

##### Purchasing

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/purchase-requests` | purchases.read (OWN/ALL), or a current or past approver | filters: status, vendorId | Page<PurchaseRequest> | none |
| POST | `/purchase-requests` | purchases.create | `{departmentId, vendorId, justification, currency, lines: [{itemModelId or softwareLicenseId, description, quantity, estimatedUnitCost, taxRate}], sourceStockLevelId?, requestId?, submit}` | 201 PurchaseRequest with totals `{net, salesTax, gross}`; approval bands use the gross total; chain saved on submit | 400, 422 QUOTES_REQUIRED (on submit) |
| PATCH | `/purchase-requests/{id}` | purchases.create | partial: `justification`, `lines`, `quoteExceptionReason` (at least 10 characters), `selectedQuoteId` | PurchaseRequest (DRAFT only) | 409 INVALID_TRANSITION |
| GET | `/purchase-requests/{id}` | purchases.read, or a current or past approver or active delegate | none | PurchaseRequest with lines, quotes, exception reason and approvals | 404 |
| GET | `/purchase-requests/{id}/quotes` | purchases.read | none | Quote[] `{id, vendorId, quoteRef, amount, currency, validUntil, attachmentId, selected}` | 404 |
| POST | `/purchase-requests/{id}/quotes` | purchases.create | multipart: `file` (kind QUOTE: PDF, PNG, JPEG), `vendorId`, `quoteRef`, `amount`, `currency`, `validUntil?` | 201 PurchaseQuote; at most 3 per request | 409 CONFLICT (already 3), 413, 415 |
| POST | `/purchase-requests/{id}/quotes/{quoteId}/select` | purchases.create | `{reason?}` (required when the quote is not the lowest) | PurchaseRequest with `selectedQuoteId`; the vendor and prices come from the quote | 404, 422 BUSINESS_RULE (reason missing) |
| DELETE | `/purchase-requests/{id}/quotes/{quoteId}` | purchases.create | none | 204 (DRAFT requests only) | 409 |
| POST | `/purchase-requests/{id}/submit` | purchases.create | none | Chain saved. When the gross total is at or above Setting `purchase.quotesRequiredAbove` (default PKR 100,000), 3 quotes and a selected quote are required, or a written `quoteExceptionReason` of at least 10 characters (set with `PATCH /purchase-requests/{id}`) | 409 INVALID_TRANSITION, 422 QUOTES_REQUIRED |
| POST | `/purchase-requests/{id}/cancel` | purchases.create | `{reason}` | CANCELLED | 409 |
| POST | `/purchase-requests/{id}/create-order` | purchases.create | none | 201 PurchaseOrder DRAFT | 409 NOT_FULLY_APPROVED |
| GET | `/purchase-orders` | purchases.read | filters: status, vendorId | Page<PurchaseOrder> | none |
| GET | `/purchase-orders/{id}` | purchases.read | none | PurchaseOrder with lines | 404 |
| PATCH | `/purchase-orders/{id}` | purchases.create | lines, delivery date | PurchaseOrder (DRAFT only) | 409 |
| POST | `/purchase-orders/{id}/issue` | purchases.create | none | PurchaseOrder ISSUED | 409 NOT_FULLY_APPROVED |
| POST | `/purchase-orders/{id}/cancel` | purchases.create | `{reason}` | CANCELLED | 409 |
| POST | `/purchase-orders/{id}/short-close` | purchases.receive | `{reason}` (10 to 1,000 characters) | PurchaseOrder SHORT_CLOSED (final) from PARTIALLY_RECEIVED; each line records `quantityShortClosed`, the PurchaseRequest becomes SHORT_CLOSED and requests waiting for the missing units are notified (PO_SHORT_CLOSED). When the value of the unreceived quantity exceeds Setting `purchase.shortCloseApprovalAmount` it returns 202 and the close is held until the Finance head approves it (subject PO_SHORT_CLOSE) | 409 INVALID_TRANSITION (not part-received), 422 BUSINESS_RULE |
| GET | `/goods-receipts` | purchases.read | filter: purchaseOrderId | Page<GoodsReceipt> | none |
| POST | `/goods-receipts` | purchases.receive | `{purchaseOrderId, invoiceRef, invoiceDate?, withholdingTaxAmount?, stockLocationId?, lines: [{purchaseOrderLineId, quantityReceived, quantityRejected?, unitCost, serials?, warrantyEnd?, locationId?}]}` | 201 GoodsReceipt; creates Assets IN_STOCK (with tags) or RECEIVE stock movements, one transaction; each rejected quantity opens a VendorReturn (status OPEN). The last unit price is stored on the ItemModel | 409 RECEIPT_EXCEEDS_ORDER, 409 NOT_FULLY_APPROVED, 400 (serial count mismatch) |
| POST | `/goods-receipts/{id}/reverse` | purchases.receive | `{reason}` | GoodsReceipt REVERSED, allowed only while none of its assets is assigned, loaned, ticketed, moved or audited and its stock is still on hand. Assets return from IN_STOCK to ORDERED (tags kept for the corrected receipt), RECEIVE movements are offset by ADJUST rows (RECEIPT_ERROR), unassigned seats added are removed, PO and request quantities and statuses are recomputed | 409 RECEIPT_IN_USE |
| GET | `/vendor-returns` | purchases.read | filters: status, vendorId, purchaseOrderId | Page<VendorReturn> | none |
| POST | `/vendor-returns` | purchases.receive | `{goodsReceiptId, lines: [{goodsReceiptLineId, quantity, reason}], debitNoteRef?}`, or `{stockLocationId, itemModelId, quantity, reason}` for faulty consumable stock (writes an ADJUST with reason VENDOR_RETURN) | 201 VendorReturn OPEN (rejected quantities on a receipt create one automatically) | 409 CONFLICT (quantity above received), 400 |
| GET | `/vendor-returns/{id}` | purchases.read | none | VendorReturn with lines, debit note reference, attachments | 404 |
| PATCH | `/vendor-returns/{id}` | purchases.receive | `{status: SENT, CREDITED, REPLACED or CLOSED, debitNoteRef?, creditAmount?, sentAt?, creditedAt?}` | VendorReturn; every status change audited; attach the debit note through `/attachments` | 409 INVALID_TRANSITION |

##### Disposals

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/disposals` | disposals.read | filters: status, method | Page<Disposal> | none |
| POST | `/disposals` | disposals.propose | `{assetId, reason, method: DisposalMethod}` | 201 Disposal PROPOSED; the Finance head approval is created here for RESALE, DONATION and SCRAP (for a WRITE_OFF of a LOST asset the line manager then Finance head chain created by `report-lost` is linked and no second approval is created); the asset status is not changed; `disposalPending` and `pendingDisposalId` are set in the same transaction (a LOST asset is allowed for a WRITE_OFF only) | 409 INVALID_TRANSITION, 409 DISPOSAL_PENDING (a disposal is already open), 409 CONFLICT (assigned or on loan) |
| GET | `/disposals/{id}` | disposals.read | none | Disposal with approvals | 404 |
| POST | `/disposals/{id}/wipe` | disposals.propose | `{dataWipeMethod, wipeDoneById, wipeDoneAt, note}` | Disposal | 400 |
| POST | `/disposals/{id}/decision` | disposals.approve | `{decision, comment}`; `comment` is the reason and is required for REJECTED | Disposal APPROVED (asset moves to RETIRED, except a LOST write-off) or REJECTED (flag cleared, status untouched) | 403 SELF_APPROVAL |
| POST | `/disposals/{id}/complete` | disposals.propose | `{proceeds, currency, counterparty?, certificateAttachmentId?}` | Disposal COMPLETED; `bookValueAtDisposal` is calculated and frozen by the server; asset DISPOSED; flag cleared | 409 NOT_FULLY_APPROVED, 422 BUSINESS_RULE (no wipe record for data-bearing item) |
| POST | `/assets/{id}/report-lost` | assets.update, or the current holder for their own item | `{reason, policeRef?, lastSeenAt?}` | Write-off approval chain (subject WRITE_OFF) created here: line manager, then Finance head, for any value. The asset keeps its status until the chain is approved | 409 INVALID_TRANSITION |

##### Notifications

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/notifications` | Any (own only) | filters: unread, type | Page<Notification> | none |
| GET | `/notifications/unread-count` | Any | none | `{count}` | none |
| POST | `/notifications/{id}/read` | Any (own) | none | Notification | 404 |
| POST | `/notifications/{id}/unread` | Any (own) | none | Notification | 404 |
| DELETE | `/notifications/{id}` | Any (own) | none | 204; dismissed from the inbox (kept for audit until the purge job) | 404 |
| GET | `/me/waiting` | Any | none | `{approvals[], acknowledgements[], clearances[], fulfilments[], reservationOffers[], reclaimNotices[], vendorReturns[], contractsEnding[], counts}` of the caller's open items with count, age and a link; items older than the escalation threshold are flagged | none |
| POST | `/notifications/read-all` | Any | none | `{updated}` | none |

##### Reports and dashboard

All report endpoints accept `from`, `to`, `locationId`, `departmentId`, `categoryId` where meaningful. CSV export of a report is a POST to the same path with `/export` added and the filters in the body (`POST /reports/assets-by-status/export`); it writes `export.csv`. A report needs `reports.view` plus its domain permission (shown).

| Method | Path | Permission | Response | Notes |
| --- | --- | --- | --- | --- |
| GET | `/dashboard` | Any | Role-shaped widgets for the user's permissions, each starting with the Waiting for me block. Cost and book value widgets appear only with assets.cost.read or reports.finance | Cached 60 seconds per user |
| GET | `/reports` | reports.view | Catalogue of reports the user may run | none |
| GET | `/reports/assets-by-status` | reports.view and assets.read | Counts by status, category, floor | none |
| GET | `/reports/assets-by-holder` | reports.view and assets.read | Asset count and list per holder or department | TEAM scope for managers |
| GET | `/reports/assets-by-location` | reports.view and assets.read | Counts per floor and room | none |
| GET | `/reports/warranty-expiring` | reports.view and assets.read | Assets with warranty ending in N days | `days` default 30 |
| GET | `/reports/register-accuracy` | reports.view and (assets.audit or assets.read ALL) | Audit scan result: found, wrong place, missing, unregistered | none |
| GET | `/reports/loans-overdue` | reports.view and (loans.manage or assets.read ALL) | Overdue loans with ladder stage | none |
| GET | `/reports/stock-levels` | reports.view and stock.read | Levels with reorder flag | none |
| GET | `/reports/stock-usage-by-floor` | reports.view and stock.read | Bulk issue quantity and value per floor and month | none |
| GET | `/reports/shrinkage` | reports.view and stock.read | Value lost per item, floor, reason | none |
| GET | `/reports/license-spend` | reports.view and licenses.read | Monthly spend per tool, team, employee | Currency converted to PKR |
| GET | `/reports/license-unused-seats` | reports.view and licenses.read | Unused seats and cost | none |
| GET | `/reports/license-renewals` | reports.view and licenses.read | Renewals due | `days` default 60 |
| GET | `/reports/approvals-turnaround` | reports.view | Time to decide per approver, share within 2 working days | none |
| GET | `/reports/executive-overrides` | reports.view | Overrides per Super Admin and period: subject, skipped approvers, reason, outcome (R27) | none |
| GET | `/reports/urgent-requests` | reports.view | Count and outcome per requester and approver | none |
| GET | `/reports/joiners-leavers` | reports.view and employees.read | Events, clearance date against last working day | HR reports |
| GET | `/reports/tickets` | reports.view and tickets.read | Tickets by status, repeat failures, downtime, cost | none |
| GET | `/reports/book-value` | reports.finance | Cost, accumulated depreciation, book value per category | none |
| GET | `/reports/depreciation-schedule` | reports.finance | Monthly charge per category and financial year (July to June); spend uses the purchase date and depreciation the in-service date | none |
| GET | `/reports/purchase-spend` | reports.finance | Purchases by vendor, category, month, net and gross | none |
| GET | `/reports/disposals` | reports.finance | Disposals with proceeds and book value | none |
| GET | `/reports/asset-ageing` | reports.view and assets.read | Assets past or near the end of useful life with age (R28); cost and book value columns only with assets.cost.read | filters: category, age band |
| GET | `/reports/idle-assets` | reports.view and assets.read ALL | Assets with no holder or movement for 90 days or more (R29) | `days` default 90 |
| GET | `/reports/warranty-expired-in-use` | reports.view and assets.read ALL | Assets in use whose warranty has ended, with holder and open tickets (R30) | filters: category, vendor |
| GET | `/reports/department-spend` | reports.finance | Purchases, license cost and repair cost per department and financial year (R31) | filters: department, financial year, kind |
| GET | `/reports/holdings-sheet` | employees.read and assets.read; `userId` required | PDF of one person's assets, loans and seats with signature lines (R32); cost columns only with assets.cost.read; writes `export.pdf` | CSV not offered |
| GET | `/reports/seat-reclaim-candidates` | reports.view and licenses.read | Seats unused for the period with last used, seat cost and notice status (R34) | `days` default 60 |
| GET | `/reports/contracts-ending` | reports.view and employees.manage | Non-permanent staff with contract end date, items held and event status (R35) | `days` default 30 |
| GET | `/reports/year-end-snapshot` | reports.finance | Stored read-only snapshot of register count, cost, accumulated depreciation, book value and stock value for a financial year (R33), written by the `year-end-snapshot` job | `financialYear` such as 2025-26 |
| GET | `/reports/purchase-exceptions` | reports.finance | Short-closed POs, reversed receipts, rejected goods, open vendor returns and withholding tax total (R36) | filters: period, vendor |

##### Audit log, attachments, jobs, health

| Method | Path | Permission | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | `/audit` | audit.read, or audit.read.financial (rows of financial entities only) | filters: actorId, onBehalfOfId, entityType, entityId, action, outcome, correlationId, sessionId, from, to | Page<AuditLog> (reason, outcome, correlationId, sessionId, sequence and hashes included); writes `audit.view` | 403 |
| GET | `/audit/users/{id}/activity` | audit.read | filters: action, entityType, from, to | Page<AuditLog> done by or on behalf of the user, plus `sessions[]` | 404 |
| GET | `/audit/entities/{type}/{id}` | audit.read, or audit.read.financial for financial entities | none | Oldest-first Page<AuditLog> for the record, including its denied attempts | 404 |
| GET | `/custody?assetId=&date=` | audit.read | `date` is a calendar date (Asia/Karachi) | `{assetId, date, holders[{userId, name, from, to, source, auditId}]}` from Assignment, Loan and audit rows | 404, 400 VALIDATION_FAILED |
| GET | `/custody?userId=&date=` | audit.read | `date` as above | `{userId, date, items[{kind: ASSET or LICENSE_SEAT, id, tag or product, from, to, source, auditId}]}` | 404, 400 VALIDATION_FAILED |
| POST | `/audit/export` | audit.export | `{filters, reason}` where filters are the same as for `/audit`; `reason` required (10 to 1,000 characters). A POST because it writes an audit row | CSV (cells starting with `=`, `+`, `-`, `@`, tab or carriage return are escaped unless the column is numeric); writes `audit.export` with filters and row count | 400, 403 |
| GET | `/audit/verify` | audit.read | none | `{lastRunAt, lastSequence, status: OK, BROKEN or NEVER_RUN, breaks[{sequence, kind}]}` | 403 |
| POST | `/jobs/audit-verify/run` | jobs.run | none | `{runId, itemsProcessed, status}`; a break also raises AUDIT_CHAIN_BROKEN | 403 |
| GET | `/admin-changes` | users.manage | filters: status, roleCode, changeType | Page<PendingAdminChange> | 403 |
| POST | `/admin-changes` | users.manage; superadmin.manage for roleCode SUPER_ADMIN | `{changeType: ROLE (default) or PASSWORD_RESET, targetUserId, roleCode: SYSTEM_ADMIN or SUPER_ADMIN, change: GRANT or REVOKE (ROLE only), reason}`. PASSWORD_RESET is the only way to reset the password of an account that holds SYSTEM_ADMIN or SUPER_ADMIN | 201 PendingAdminChange PENDING (expires in 48 hours); ADMIN_CHANGE_PENDING sent to the eligible confirmers. Changes of type SETTING and APPROVAL_RULE are created by `PUT /settings/{key}` and the approval-rule endpoints, and appear here too | 409 CONFLICT (last SUPER_ADMIN or SYSTEM_ADMIN), 422 BUSINESS_RULE (self-assignment) |
| POST | `/admin-changes/{id}/confirm` | users.manage (confirmer is an active SUPER_ADMIN or SYSTEM_ADMIN holder, not the requester) | none | PendingAdminChange CONFIRMED and the change applied (role change, setting, approval rule, or a new temporary password sent by email to the target; with `MAIL_DRIVER=log` a PASSWORD_RESET cannot be completed and returns 422 BUSINESS_RULE, and the password is never shown on screen) | 403 SELF_APPROVAL (requester confirms own), 409 CONFLICT (expired or decided) |
| POST | `/admin-changes/{id}/reject` | users.manage | `{reason}` | PendingAdminChange REJECTED | 409 CONFLICT |
| POST | `/attachments` | attachments.manage, or write permission on the parent record, or the user created the parent (own fault ticket, own request) | multipart: `file`, `ownerType` (ASSET, LICENSE, VENDOR, PURCHASE_REQUEST, PURCHASE_ORDER, GOODS_RECEIPT, TICKET, REQUEST, DISPOSAL, STOCK_ADJUSTMENT, VENDOR_RETURN, PURCHASE_QUOTE, IMPORT_BATCH), `ownerId`, `kind?` (INVOICE, QUOTE, CERTIFICATE, CONTRACT, PHOTO, PROOF, OTHER) | 201 Attachment `{id, name, size, contentType}` | 413, 415, 403, 422 FILE_REJECTED |
| GET | `/attachments` | Read permission on the parent (INVOICE and CERTIFICATE kinds are listed only to holders of assets.cost.read, reports.finance, or purchases.read for purchase records) | filters: ownerType, ownerId | Attachment[] | 404 |
| GET | `/attachments/{id}/download` | Read permission on the parent, and for kind INVOICE or CERTIFICATE also assets.cost.read, reports.finance, or purchases.read for purchase records | none | File stream, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` | 404 |
| DELETE | `/attachments/{id}` | attachments.manage or write permission on the parent | none | 204 (soft; audit logged) | 403 |
| GET | `/jobs` | jobs.run | none | Job[] `{name, schedule, lastRunAt, lastStatus}` | 403 |
| GET | `/jobs/runs` | jobs.run | filters: name, status, from, to | Page<JobRun> (entity JobRun) | 403 |
| POST | `/jobs/{name}/run` | jobs.run | `{asOf?: date}` for time travel in non-production environments only | `{runId, itemsProcessed, itemsCreated, itemsSkipped}` | 404 (unknown job), 422 ENV_NOT_ALLOWED (asOf in production, or on a destructive job) |
| GET | `/admin/status` | settings.read | none | `{lastBackupAt, backupAgeHours, uploadDiskFreeBytes, jobs: [{name, lastRunAt, lastStatus}], auditChain, pendingMigrations, version}` | 403 |
| POST | `/admin/demo/reset` | jobs.run | `{confirm: "RESET", redate?: true}` | 202; runs the same reset helper as `pnpm db:reset` (owner connection, audit triggers disabled inside one transaction, `audit_chain_head` reset, seed reloaded through the services, optional shift of seeded dates to today); written to the new chain as `demo.reset`. Only when DEMO_MODE is on; never in production | 422 ENV_NOT_ALLOWED, 400 |
| GET | `/health` | Public | none | `{status: "ok", version, time}`; liveness only, no database call | none |
| GET | `/health/ready` | Public | none | `{status: "ok", db: "up", migrations: "applied"}`; readiness for Compose and the proxy | 503 UNAVAILABLE |

#### 5.2.3 Worked examples

##### Example 1: create and submit a license request

Employee Hira Siddiqui (Product team, line manager Bilal Ahmed) asks for a Jira seat. Request:

```http
POST /api/v1/requests
Origin: https://ims.example.pk
Content-Type: application/json
Cookie: access_token=...

{
  "requestTypeId": "0b7f2c1e-5a3d-4f55-9a6b-2f8a7d1c0001",
  "reason": "Need Jira access for the Payments sprint board",
  "urgent": false,
  "lines": [
    { "softwareLicenseId": "5d1e9a40-7c2b-4b0a-8e33-6a1f9c2d0004", "quantity": 1, "note": "Standard user seat" }
  ],
  "submit": true
}
```

Response 201:

```json
{
  "id": "a3c4d5e6-1111-4222-8333-444455556666",
  "number": "REQ-000087",
  "kind": "LICENSE",
  "status": "PENDING_APPROVAL",
  "requester": { "id": "u-hira", "name": "Hira Siddiqui" },
  "reason": "Need Jira access for the Payments sprint board",
  "urgent": false,
  "submittedAt": "2026-12-17T08:42:10Z",
  "lines": [
    { "id": "l-1", "softwareLicenseId": "5d1e9a40-7c2b-4b0a-8e33-6a1f9c2d0004", "product": "Jira", "quantity": 1 }
  ],
  "approvals": [
    {
      "id": "ap-1",
      "stepOrder": 1,
      "approverType": "LINE_MANAGER",
      "approver": { "id": "u-bilal", "name": "Bilal Ahmed" },
      "status": "PENDING",
      "decidedAt": null,
      "ruleId": "r-seat-request",
      "ruleName": "Item or software seat request"
    }
  ],
  "chainSavedAt": "2026-12-17T08:42:10Z",
  "version": 1
}
```

Notes for the developer. The chain is saved as Approval rows at submit and is never recomputed. If the requester were also the line manager, the step would resolve to the next level and carry status SKIPPED with the skipped user named in `details`. The approver Bilal Ahmed receives an APPROVAL_NEEDED notification in the same transaction.

##### Example 2: assign conflict

Request:

```http
POST /api/v1/assets/7e8f9a0b-2222-4333-8444-555566667777/assign
Origin: https://ims.example.pk
Content-Type: application/json

{
  "userId": "u-hira",
  "conditionOut": "GOOD",
  "note": "Second monitor for desk 2-14"
}
```

Response 409:

```json
{
  "statusCode": 409,
  "code": "CONFLICT",
  "message": "Asset OFT-MON-00123 is already assigned to Sana Malik since 2026-11-03",
  "details": {
    "rule": "ONE_OPEN_ASSIGNMENT",
    "assetId": "7e8f9a0b-2222-4333-8444-555566667777",
    "tag": "OFT-MON-00123",
    "currentHolder": { "id": "u-sana", "name": "Sana Malik" },
    "assignmentId": "as-4412",
    "assignedAt": "2026-11-03T09:15:00Z",
    "requestId": "9f2c1d7a-6b4e-4a18-9d70-0c3b5e8a1f22"
  }
}
```

The UI shows the holder name and offers Return first. The check is made by the partial unique index on open Assignment rows, so two parallel calls give exactly one 201 and one 409. The service inserts with `ON CONFLICT DO NOTHING RETURNING` and reads the holder afterwards, so the failed insert does not abort the transaction.

### 5.3 Notifications catalogue

Channel "In-app" is always on. "Email when enabled" means the same template is also sent through SMTP when `MAIL_DRIVER=smtp` is configured; email is off by default (`MAIL_DRIVER=log`), so the in-app bell and the Waiting for me block (SCR-97) are the primary route. Every notification has a `dedupeKey`; a second create with the same key is ignored. Recipients are resolved at send time. Messages use `{placeholders}` filled from the record.

| Type | Trigger | Recipients | Channel | Message template | Dedupe key |
| --- | --- | --- | --- | --- | --- |
| APPROVAL_NEEDED | Approval step becomes PENDING | The approver, or active delegate | In-app, email when enabled | `{requester} needs your approval: {summary} ({number})` | `APPROVAL_NEEDED:{approvalId}` |
| REQUEST_DECIDED | Request approved or rejected | Requester | In-app, email when enabled | `Your request {number} was {decision}. {comment}` | `REQUEST_DECIDED:{requestId}:{status}` |
| REQUEST_FULFILLED | Request completed | Requester | In-app, email when enabled | `Your request {number} is ready: {items}. Please acknowledge receipt.` | `REQUEST_FULFILLED:{requestId}` |
| REQUEST_COMMENT | Comment added | Requester and participants except author | In-app | `{author} commented on {number}` | `REQUEST_COMMENT:{commentId}` |
| URGENT_REQUEST | Urgent request submitted | IT_ASSET_MANAGER or ADMIN_STORE holders and the approver | In-app, email when enabled | `Urgent: {number} from {requester}. Reason: {urgentReason}` | `URGENT_REQUEST:{requestId}` |
| APPROVAL_REMINDER | Step pending 2 working days (Setting) | The approver | In-app, email when enabled | `Reminder: {number} has waited {days} working days for your decision` | `APPROVAL_REMINDER:{approvalId}:{date}` |
| APPROVAL_OVERRIDDEN | A Super Admin uses an executive override (FR-REQ-041) | Every skipped approver, their active delegate, and the requester | In-app, email when enabled | `{superAdmin} approved {number} ahead by executive override and skipped your step. Reason: {reason}` | `APPROVAL_OVERRIDDEN:{overrideApprovalId}:{recipientId}` |
| ESCALATION | Step pending 4 working days (Setting) | Next level approver and requester | In-app, email when enabled | `{number} was escalated to you after {days} working days` | `ESCALATION:{approvalId}` |
| DELEGATION_STARTED | Delegation window opens | Delegate and delegator | In-app | `{delegator} delegated approvals to you until {endsOn}` | `DELEGATION_STARTED:{delegationId}` |
| ASSET_ASSIGNED | Asset assigned | New holder | In-app, email when enabled | `{tag} {model} was assigned to you. Please acknowledge.` | `ASSET_ASSIGNED:{assignmentId}` |
| ASSET_RETURNED | Return recorded | Former holder | In-app | `Return receipt: {tag} returned on {date}, condition {condition}` | `ASSET_RETURNED:{assignmentId}` |
| LOAN_DUE | Loan due tomorrow (default, configurable) | Borrower | In-app, email when enabled | `{tag} is due back on {dueOn}` | `LOAN_DUE:{loanId}:{dueOn}` |
| LOAN_OVERDUE | Overdue +1 working day | Borrower | In-app, email when enabled | `{tag} is {days} day overdue. Please return it.` | `LOAN_OVERDUE:{loanId}:1` |
| LOAN_OVERDUE_MANAGER | Overdue +3 working days | Borrower's manager | In-app, email when enabled | `{borrower} has not returned {tag} ({days} days overdue)` | `LOAN_OVERDUE:{loanId}:3` |
| LOAN_OVERDUE_ADMIN | Overdue +7 working days | ADMIN_STORE holders | In-app, email when enabled | `{tag} borrowed by {borrower} is {days} days overdue` | `LOAN_OVERDUE:{loanId}:7` |
| LOAN_LOST_REVIEW | Overdue +14 working days (the loan is flagged only; the asset becomes LOST after IT confirms, BR-040) | IT_ASSET_MANAGER, ADMIN_STORE, HR | In-app, email when enabled | `{tag} flagged for lost review. Borrower {borrower}. IT must confirm.` | `LOAN_OVERDUE:{loanId}:14` |
| RESERVATION_AVAILABLE | Pool laptop returned and queue not empty | First person in queue | In-app, email when enabled | `A {model} is available for you. Collect it within 2 working days.` | `RESERVATION_AVAILABLE:{reservationId}` |
| LOW_STOCK | Stock at or below reorder point | ADMIN_STORE holders | In-app, email when enabled | `{item} at {location} is low: {qty} left (reorder at {reorderPoint}). Raise a purchase request.` | `LOW_STOCK:{itemModelId}:{locationId}:{date}` |
| STOCK_ADJUST_PENDING | Adjustment needs approval | Approver per rule | In-app | `Adjustment of {delta} {item} awaits your approval` | `STOCK_ADJUST:{adjustmentId}` |
| WARRANTY_ENDING | Warranty ends within 30 days (Setting) | IT_ASSET_MANAGER or ADMIN_STORE by category owner | In-app, email when enabled | `Warranty for {tag} ends on {date}` | `WARRANTY_ENDING:{assetId}:{warrantyEnd}` |
| LICENSE_RENEWAL | 30 and 7 days before renewal | License owner and FINANCE holders | In-app, email when enabled | `{product} renews on {date} ({days} days). Cost {amount}.` | `LICENSE_RENEWAL:{licenseId}:{renewalDate}:{30 or 7}` |
| LICENSE_UNUSED | Monthly, seats unused over 5% | License owner | In-app | `{product} has {n} unused seats costing {amount} a month` | `LICENSE_UNUSED:{licenseId}:{yyyymm}` |
| TICKET_UPDATED | Ticket status change or comment | Reporter and assignee | In-app, email when enabled | `Ticket {number} for {tag} is now {status}` | `TICKET_UPDATED:{ticketId}:{status}` |
| TICKET_ASSIGNED | Ticket assigned | Assignee | In-app | `Ticket {number} ({priority}) was assigned to you` | `TICKET_ASSIGNED:{ticketId}:{assigneeId}` |
| MAINTENANCE_DUE | Preventive schedule due | IT or Admin by category | In-app | `Preventive maintenance due: {title}` | `MAINTENANCE_DUE:{scheduleId}:{dueDate}` |
| RETIRE_RECOMMENDED | Ticket closed with repair cost over 50% of book value | IT_ASSET_MANAGER | In-app | `Repair of {tag} cost {cost}, over 50% of book value. Consider retirement.` | `RETIRE_RECOMMENDED:{ticketId}` |
| CLEARANCE_PENDING | Leaver notice starts, 5 working days before the last working day, and daily on the last 2 working days while lines are open | IT, ADMIN_STORE, HR holders | In-app, email when enabled | `{employee} leaves on {date}. {n} lines still open.` | `CLEARANCE_PENDING:{eventId}:{stage}` |
| JOINER_UPCOMING | Joiner event created | IT and ADMIN_STORE holders | In-app | `{employee} joins on {date}. Kit request {number} is ready.` | `JOINER_UPCOMING:{eventId}` |
| MOVER_APPLIED | Mover effective date reached | Employee, old and new manager, IT | In-app | `{employee} moved to {department}. Review kit changes.` | `MOVER_APPLIED:{eventId}` |
| PURCHASE_DECIDED | Purchase approved or rejected | Requester | In-app, email when enabled | `Purchase request {number} was {decision}` | `PURCHASE_DECIDED:{purchaseId}:{status}` |
| GOODS_RECEIVED | Goods receipt saved | Purchase requester | In-app | `{n} items from PO {number} were received` | `GOODS_RECEIVED:{receiptId}` |
| RECEIPT_EXCESS | Receipt tried above order | FINANCE and purchase requester | In-app | `Receipt on PO {number} exceeded the order by {n}. Review.` | `RECEIPT_EXCESS:{poId}:{date}` |
| DISPOSAL_PENDING | Disposal proposed | Finance head | In-app, email when enabled | `Disposal of {tag} proposed. Book value {value}.` | `DISPOSAL_PENDING:{disposalId}` |
| LOSS_REVIEW_HR | Two losses in 12 months or negligence flag | HR holders | In-app, email when enabled | `{employee} has {n} losses in 12 months. HR review needed.` | `LOSS_REVIEW:{userId}:{assetId}` |
| ACCOUNT_SECURITY | Password changed, reset or issued as a temporary password, or other sessions signed out | The user | In-app, email when enabled | `Your password was changed on {date}. Contact IT if this was not you.` | `ACCOUNT_SECURITY:{userId}:{eventId}` |
| AUDIT_CHAIN_BROKEN | The `audit-verify` job finds a missing, altered or out-of-order audit row (critical) | All SYSTEM_ADMIN and SUPER_ADMIN holders | In-app (red, pinned), email when enabled | `Audit chain broken at sequence {sequence}. Investigate now.` | `AUDIT_CHAIN_BROKEN:{sequence}` |
| TRANSFER_RECEIVED | Asset transferred to another person or place (FR-ASG-042) | New holder, and the previous holder gets a notice | In-app, email when enabled | `{tag} was transferred from {from} to {to}. Please acknowledge.` | `TRANSFER_RECEIVED:{assignmentId}` |
| ASSIGNMENT_VOIDED | Assignment voided | The person it was assigned to | In-app | `The assignment of {tag} to you was cancelled by {actor}. Reason: {reason}` | `ASSIGNMENT_VOIDED:{assignmentId}` |
| PO_SHORT_CLOSED | Purchase order closed short | Purchase requester and FINANCE holders | In-app | `PO {number} was closed short: {n} items will not arrive. Reason: {reason}` | `PO_SHORT_CLOSED:{poId}` |
| VENDOR_RETURN_OPEN | Vendor return created (rejected goods or a return to vendor) | Purchase requester, FINANCE and ADMIN_STORE holders | In-app | `{n} items from PO {number} go back to {vendor}. Debit note: {ref}` | `VENDOR_RETURN_OPEN:{returnId}` |
| DEPARTURE_REASSIGNED | Departure checklist item resolved (report, department, ticket or approval step reassigned) | The new owner, and HR holders when the last item is resolved | In-app, email when enabled | `{employee} is leaving. {n} items were handed to you.` | `DEPARTURE_REASSIGNED:{eventId}:{recipientId}` |
| CONTRACT_ENDING | Contract end date within Setting `contract.alertDays` (14) | HR holders and the person's manager | In-app, email when enabled | `{employee} ({employmentType}) contract ends on {date}. {n} items held.` | `CONTRACT_ENDING:{userId}:{contractEndsAt}` |
| SEAT_RECLAIM_NOTICE | IT sends a reclaim notice for a seat unused for Setting `license.reclaimDays` (FR-LIC-025) | The seat holder and the line manager | In-app, email when enabled | `Your {product} seat was not used for {days} days. Reply within {noticeDays} days if you still need it.` | `SEAT_RECLAIM_NOTICE:{seatId}:{noticeAt}` |
| ADMIN_CHANGE_PENDING | A two-person change is proposed (role, admin password reset, approver setting, approval rule) | SYSTEM_ADMIN and SUPER_ADMIN holders except the proposer | In-app (pinned), email when enabled | `{proposer} proposed {summary}. Confirm or reject within 48 hours.` | `ADMIN_CHANGE_PENDING:{changeId}` |
| ACCOUNT_UNLOCKED | An administrator unlocks the account | The user | In-app, email when enabled | `Your account was unlocked by {actor}.` | `ACCOUNT_UNLOCKED:{userId}:{eventId}` |
| ACCOUNT_LOCKED | The account locks after repeated failed logins | The user and SYSTEM_ADMIN holders | In-app, email when enabled | `The account of {name} was locked after repeated failed sign-ins.` | `ACCOUNT_LOCKED:{userId}:{lockedAt}` |
| PASSWORD_RESET_BY_ADMIN | An administrator resets the password (non-admin account) or a two-person reset of an admin account is confirmed | The target user | In-app, email when enabled | `An administrator issued a new temporary password for your account. Sign in and change it.` | `PASSWORD_RESET_BY_ADMIN:{userId}:{eventId}` |
| DAILY_DIGEST | Something waits for the user at 08:30 on a working day (FR-NTF-023) | The user, unless opted out | In-app | `You have {n} items waiting: {approvals} approvals, {other} others.` | `DAILY_DIGEST:{userId}:{date}` |
| IMPORT_FINISHED | A real CSV import run reaches APPLIED or FAILED (SCR-93) | The user who ran the import | In-app | `Import {entity}: {created} created, {updated} updated, {rejected} rejected.` | `IMPORT_FINISHED:{batchId}` |
| REASSIGNMENT_NEEDED | A LEAVER event is created and the leaver still has reports, headships, tickets, approval steps or other items to hand over (SCR-91) | HR holders | In-app, email when enabled | `{employee} is leaving. {n} items need a new owner before clearance.` | `REASSIGNMENT_NEEDED:{eventId}` |
| JOB_FAILED | A job run fails, or `consistency-check` finds a mismatch | SYSTEM_ADMIN holders | In-app (pinned) | `Job {job} {outcome}: {n} findings. See the jobs console.` | `JOB_FAILED:{job}:{date}` |
| BACKUP_FAILED | `backup-check` finds the latest dump over 26 hours old or missing | SYSTEM_ADMIN holders | In-app (pinned), email when enabled | `The latest database backup is {hours} hours old.` | `BACKUP_FAILED:{date}` |

### 5.4 Scheduled jobs

All jobs use `@nestjs/schedule` with time zone Asia/Karachi. Each job writes a `JobRun` row `{jobName, startedAt, finishedAt, status, itemsProcessed, error, triggeredBy}` and logs with the request id. Idempotency rests on notification dedupe keys and on "already applied" checks, so running a job twice in one day changes nothing. Manual trigger is `POST /api/v1/jobs/{name}/run` (permission `jobs.run`). The optional `asOf` date follows the time travel rule in 5.2.1 (not in production unless DEMO_MODE, never for destructive jobs). A job that fails writes a JobRun with the error and a JOB_FAILED notification.

| Job | Schedule (cron, Asia/Karachi) | What it does | Idempotency | Manual trigger |
| --- | --- | --- | --- | --- |
| `low-stock` | `0 8 * * 1-5` | Finds StockLevel at or below reorder point and creates LOW_STOCK notifications | Dedupe key includes date | `POST /jobs/low-stock/run` |
| `warranty-ending` | `5 8 * * *` | Finds assets whose warranty ends within the alert days (default 30) and notifies | Dedupe key includes warranty end | `POST /jobs/warranty-ending/run` |
| `license-renewals` | `10 8 * * *` | Notifies at 30 and 7 days before renewal; on the renewal date rolls an auto-renew license forward one billing cycle and records an "auto-renewed, review" renewal, and marks a license without auto-renew EXPIRED (FR-LIC-026) | Dedupe key includes renewal date and lead | `POST /jobs/license-renewals/run` |
| `loan-ladder` | `15 8 * * 1-5` | Sends LOAN_DUE and the +1, +3, +7 working-day notices; at +14 working days sets Loan LOST and flags the asset `lossReviewPending`; the asset becomes LOST only after IT confirms (BR-040) | Each rung has its own dedupe key and `Loan.overdueStage`; status change only if not yet LOST | `POST /jobs/loan-ladder/run` with `asOf` |
| `approval-reminders` | `0 9 * * 1-5` | Sends reminders after 2 working days and escalates after 4: marks step ESCALATED and adds the next level as approver; an ESCALATED step stays live and can still be decided by the escalation target or the original approver | Step stores `escalatedAt`; reminder dedupe per date | `POST /jobs/approval-reminders/run` with `asOf` |
| `delegation-window` | `0 0 * * *` | Activates and expires Delegation windows and notifies | Computed from dates, no state changes if already correct | `POST /jobs/delegation-window/run` |
| `employee-events` | `30 0 * * *` | On the effective date applies MOVER changes (department, floor, manager, license cost owner) and, on the day after the last working day, sets cleared leavers INACTIVE and ends their sessions; the login check already refuses a leaver from 00:00 that day | Event has `appliedAt`; skipped when set | `POST /jobs/employee-events/run` with `asOf` |
| `clearance-reminders` | `0 9 * * 1-5` | Notifies about leavers with open lines near the last working day | Dedupe by event and stage | `POST /jobs/clearance-reminders/run` |
| `maintenance-schedules` | `0 7 * * *` | Creates PREVENTIVE tickets for schedules due and moves `nextDueDate` | Unique on schedule and due date | `POST /jobs/maintenance-schedules/run` |
| `license-unused-report` | `0 9 1 * *` | Monthly notice of unused seats | Dedupe by license and month | `POST /jobs/license-unused-report/run` |
| `reservation-expiry` | `0 8 * * 1-5` | Expires offered reservations not collected in 2 working days and offers the next in queue | Status checks | `POST /jobs/reservation-expiry/run` |
| `anonymise-leavers` | `0 2 1 * *` | Anonymises personal fields of users inactive over 3 years (Setting); keeps asset history | `anonymisedAt` set once | `POST /jobs/anonymise-leavers/run` |
| `token-cleanup` | `0 3 * * *` | Deletes RefreshToken and PasswordResetToken rows 30 days after expiry (NFR-RET-05) | Delete where expired | `POST /jobs/token-cleanup/run` |
| `stock-count-reminder` | `0 8 * * 1-5` | On the first working day of each month, notifies ADMIN_STORE to open a StockCount for each StockLocation (BR-087) | Dedupe by location and month | `POST /jobs/stock-count-reminder/run` |
| `consistency-check` | `45 3 * * *` | Reports assets ASSIGNED with no open Assignment (or the reverse), licenses with seats used above bought, and StockLevel not equal to the movement sum (NFR-REL-08, NFR-REL-17) | Read only; writes a JobRun and a JOB_FAILED notification on findings (also raised when any job run fails) | `POST /jobs/consistency-check/run` |
| `notification-purge` | `15 3 * * *` | Deletes notifications 180 days after they were read, and unread ones after 365 days (Setting `retention.notificationReadDays`) | Delete where older than the limit | `POST /jobs/notification-purge/run` |
| `backup-check` | `30 3 * * *` | Records the age of the latest `pg_dump` file and alerts SYSTEM_ADMIN with BACKUP_FAILED if over 26 hours; the age feeds the status page (SCR-102) | Notification dedupe by date | `POST /jobs/backup-check/run` |
| `audit-verify` | `0 3 * * *` | Recomputes the audit hash chain from the last anchor, checks sequence gaps, links and the chain head, writes a JobRun and an `audit.verify` row, and raises AUDIT_CHAIN_BROKEN on any break | Read only; notification dedupe by first broken sequence | `POST /jobs/audit-verify/run` |
| `audit-purge` | `0 4 2 1 *` | Once a year (FR-AUD-009). Runs under the `ims_retention` database role (`DATABASE_RETENTION_URL`). Exports audit rows older than the retention period (Setting `retention.auditYears`, default 7) to the archive volume, writes an anchor row in `audit_chain_anchor` with the last purged sequence and hash, then deletes the exported rows and writes an `audit.purge` row. The retention years are read from the settings table by the trigger, not hardcoded | Anchor row and archive file are written before any delete; a second run finds nothing older than the limit | `POST /jobs/audit-purge/run` (no `asOf`) |
| `contract-expiry` | `20 8 * * *` | Notifies HR and the manager CONTRACT_ENDING 14 days (Setting `contract.alertDays`) before `contractEndsAt`, and on the end date creates a LEAVER EmployeeEvent for the person when none is open | Dedupe key includes the end date; no second event when one is open | `POST /jobs/contract-expiry/run` with `asOf` |
| `import-cleanup` | `20 3 * * *` | Deletes ImportBatch rows of dry runs, their stored error reports and any undelivered credentials file older than Setting `import.retentionDays` (default 14); applied batches keep their counts | Delete where older than the limit | `POST /jobs/import-cleanup/run` (no `asOf`) |
| `license-reclaim` | `45 8 * * *` | For notices past Setting `license.reclaimNoticeDays` (default 7) with no reply, creates a revoke task for IT with the reason "reclaimed, unused"; seats are freed only when IT revokes them. Refreshes reclaim candidates for R34 | Notice and task keyed by seat and notice date | `POST /jobs/license-reclaim/run` with `asOf` |
| `daily-digest` | `30 8 * * 1-5` | Sends each user with open items one DAILY_DIGEST in-app notice (FR-NTF-023) | Dedupe by user and date | `POST /jobs/daily-digest/run` |
| `ticket-auto-close` | `30 7 * * *` | Closes tickets that have been RESOLVED for Setting `ticket.autoCloseDays` (default 3) days with no reopen (`ticket.autoclose`) | Status check; closed tickets are skipped | `POST /jobs/ticket-auto-close/run` with `asOf` |
| `admin-change-expiry` | `0 * * * *` | Marks PendingAdminChange rows past their 48 hour expiry as EXPIRED and notifies the proposer | Status check | `POST /jobs/admin-change-expiry/run` |
| `year-end-snapshot` | `55 23 30 6 *` | On 30 June writes the read-only financial year snapshot (book value by category, spend by department) used by the year-end report | Unique on financial year | `POST /jobs/year-end-snapshot/run` |

### 5.5 Permission catalogue

Permission codes are fixed in code. Which roles hold them, and at which scope, is data. Scopes: OWN (records of the user), TEAM (records of direct reports and own), ALL. A role gets the highest scope listed in its cell. Every user also holds the EMPLOYEE column. "Domain limit" means the role may only act on categories it owns (IT categories for IT_ASSET_MANAGER, non-IT for ADMIN_STORE), set in `Category.managedByRoleId`. "Any" under scopes allowed means no scope applies.

Default role legend: E EMPLOYEE, M MANAGER, H HR, IT IT_ASSET_MANAGER, AS ADMIN_STORE, F FINANCE, SA SYSTEM_ADMIN, SU SUPER_ADMIN (Super Admin (Executive), the CEO).

| Permission code | Description | Scopes allowed | Default roles holding it |
| --- | --- | --- | --- |
| assets.read | View assets, history, depreciation | OWN, TEAM, ALL | E (OWN), M (TEAM), H (ALL), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| assets.create | Register assets, generate tags | ALL | IT (domain limit), AS (domain limit), SA |
| assets.update | Edit asset data, change status, report lost | ALL | IT (domain limit), AS (domain limit), SA |
| assets.assign | Assign, transfer, void an assignment, move unassigned assets (single, bulk and scan-to-move), return, check in, clear return lines | ALL | IT (domain limit), AS (domain limit), SA |
| assets.label | Print QR labels in bulk | ALL | IT, AS, SA |
| assets.cost.read | See purchase cost, tax, salvage value, book value and depreciation on assets, and open INVOICE attachments. Without it these fields are omitted by the API | ALL | IT, AS, F, SA, SU |
| assets.audit | Run physical audit sessions (scan tags per floor) | ALL | IT, AS, SA |
| assets.import | Import assets from CSV through the import wizard | ALL | IT, AS, SA |
| loans.manage | Check out, extend, return, mark lost, resolve lost, fulfil reservations in the pool | ALL | IT, AS, SA |
| licenses.read | View licenses and seats | OWN, TEAM, ALL | E (OWN), M (TEAM), H (ALL), IT (ALL), F (ALL), SA (ALL), SU (ALL) |
| licenses.manage | Create and edit licenses | ALL | IT, SA |
| licenses.assign | Assign and revoke seats, confirm vendor access, record last used, reclaim unused seats | ALL | IT, SA |
| licenses.renew | Record a license renewal and approve a renewal over the Setting limit (replaces the code licenses.approve) | ALL | IT, F, SA |
| requests.create | Create and submit own requests, cancel own, reserve a pool laptop (replaces loans.request) | OWN | E (OWN), SA (OWN), and every other role through EMPLOYEE |
| requests.create.onbehalf | Log a walk-up request for another user (`requesterId`) | ALL | IT, AS, H, SA |
| requests.read | View requests | OWN, TEAM, ALL | E (OWN), M (TEAM), H (ALL), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| requests.approve | Open the approvals inbox, decide steps assigned to the user (or to an active delegation), delegate. The inbox also opens for any user who holds a pending step, whatever their role | Any | M, F, AS (adjustments), SA, SU (any current step through approvals.decide.any) |
| requests.fulfil | Fulfil approved requests, issue loaners | ALL | IT (domain limit), AS (domain limit), SA |
| delegations.manage | Create or end a delegation for another approver | ALL | SA |
| stock.read | View stock levels and movements | ALL | IT, AS, F, SA, SU |
| stock.issue | Receive, issue, bulk issue, transfer | ALL | AS, SA |
| stock.adjust | Create stock adjustments and reverse a wrong receipt or issue | ALL | AS, SA |
| stock.approve | Approve adjustments over the limits | ALL | AS (any holder, narrow with a custom role), F, SA, SU |
| stock.count | Create and submit stock counts | ALL | AS, SA |
| tickets.create | Report a fault on an asset | OWN, ALL | E (OWN), IT (ALL), AS (ALL), SA (ALL) |
| tickets.read | View maintenance tickets | OWN, TEAM, ALL | E (OWN), M (TEAM), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| tickets.manage | Triage, update, close tickets, manage schedules, issue loaners | ALL | IT (domain limit), AS (domain limit), SA |
| purchases.read | View purchase requests, orders, receipts | OWN, ALL | M (OWN), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| purchases.create | Create purchase requests and orders, attach quotes | OWN, ALL | M (OWN), IT (ALL), AS (ALL), SA (ALL) |
| purchases.approve | Needed in addition to requests.approve to decide a PURCHASE step (department head, Finance head, CTO, CEO are resolved by position) | Any | M, F, SU, SA |
| purchases.receive | Record goods receipts, short-close a PO, reverse a receipt, manage vendor returns | ALL | AS, SA |
| disposals.read | View disposals | ALL | IT, AS, F, SA, SU |
| disposals.propose | Propose, record wipe, complete disposals | ALL | IT, AS, SA |
| disposals.approve | Approve disposals and write-offs | ALL | F, SU, SA |
| employees.read | View people (the employee directory) | OWN, TEAM, ALL | E (OWN), M (TEAM), H (ALL), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| employees.manage | Create and edit employees (employment type, contract end), start joiner, leaver, mover, reassign a leaver's reports, bulk change department, view contracts ending | ALL | H, SA, SU |
| clearance.signoff | Sign off clearance as IT or Admin, clear leaver | ALL | IT, AS, SA |
| reports.view | Open reports (domain permission also needed, see 5.2.2) | TEAM, ALL | M (TEAM), H (ALL), IT (ALL), AS (ALL), F (ALL), SA (ALL), SU (ALL) |
| reports.finance | Cost, depreciation, book value, purchase and disposal reports | ALL | F, SA, SU |
| users.manage | Manage accounts, assign ordinary roles, unlock accounts, reset passwords of non-admin accounts, end sessions, propose admin changes | ALL | SA, SU |
| roles.manage | Create and edit roles and their permissions | ALL | SA |
| vendors.manage | Create, edit and archive vendors | ALL | IT, AS, SA |
| catalogue.manage | Create, edit and archive item models | ALL | IT, AS, SA |
| attachments.manage | Upload and remove attachments on any record the user can read | ALL | IT, AS, F, SA |
| settings.manage | Manage categories, custom fields, locations, departments, stock locations, rules, kits, request types, limits, approver positions, tag prefixes | ALL | SA |
| audit.read | Search the audit log and open the per-user, per-record, custody and verification views (all entities). Every use is itself audited | ALL | SA, SU |
| audit.read.financial | Read audit rows of financial entities only (PurchaseRequest, PurchaseOrder, GoodsReceipt, Disposal, StockAdjustment, SoftwareLicense, Approval of PURCHASE, DISPOSAL, WRITE_OFF and STOCK_ADJUSTMENT). Read only, no export | ALL | F, SA, SU |
| audit.export | Export the audit log to CSV. A reason is required and the export is audited | ALL | SA, SU |
| jobs.run | Trigger scheduled jobs on demand, read job runs, reset seed data outside production | ALL | SA |
| approvals.decide.any | Approve or reject the current step of any approval chain in place of the assigned approver, and see every pending step. Protected permission (BR-176) | Any | SU only |
| approvals.override | Executive override: approve ahead and skip the remaining steps, with a mandatory reason. Protected permission (BR-176) | Any | SU only |
| superadmin.manage | Propose a grant or removal of the SUPER_ADMIN role (two-person rule, BR-186). Protected permission (BR-176) | ALL | SU only |
| settings.read | View settings, approval rules, limits, approver positions, roles, permissions and the system status page without changing them (read-only screens and GET endpoints) | ALL | SA, SU |

This table is the single catalogue of permission codes. Section 3 uses only these codes. The seed creates one `Permission` row per code (53 rows; 3 are protected). The code `users.read` is not used: employee and account reads use `employees.read`.

Codes per role, counted from the table above (53 codes in total):

| Role | Codes in the column above | Effective codes (adds the 7 EMPLOYEE codes every user holds) |
| --- | --- | --- |
| E (EMPLOYEE) | 7 | 7 |
| M (MANAGER) | 10 | 12 |
| H (HR) | 7 | 10 |
| IT (IT_ASSET_MANAGER) | 30 | 31 |
| AS (ADMIN_STORE) | 32 | 34 |
| F (FINANCE) | 18 | 20 |
| SA (SYSTEM_ADMIN) | 50 | 50 |
| SU (SUPER_ADMIN) | 24 | 26 |

SYSTEM_ADMIN holds 50 codes, which is every code except the 3 protected ones. SUPER_ADMIN holds 24 listed codes and, like every user, the EMPLOYEE codes `requests.create` and `tickets.create` (26 effective). The EMPLOYEE codes are `assets.read`, `licenses.read`, `requests.create`, `requests.read`, `tickets.create`, `tickets.read` and `employees.read`, all at OWN scope.

Rules for the permission model:

1. Approval authority comes from the approval chain, not from holding `requests.approve`. The code only lets a user open the inbox. A user who is not the current approver or active delegate cannot decide.
2. `settings.manage`, `users.manage` and `roles.manage` can never be removed from the last user who holds them. The same holds for `approvals.override` and `superadmin.manage` (the last active Super Admin, BR-187).
3. Notifications, profile, change password and the dashboard need no permission beyond sign-in.
4. Vendor read and master data read (categories, locations, departments, item models, kits, request types) are open to any signed-in user because forms need them.
5. Attachments follow the permission of the parent record. `attachments.manage` lets a holder attach to and remove from any record they can read; the creator of a record may always attach to it.
6. The seeded role to permission mapping above is the default only. SYSTEM_ADMIN edits it in SCR-64.
7. `scopeFor` returns the widest scope the user holds for a code across all roles (FR-AUTH-021). A code that lists only ALL has no OWN or TEAM form.
8. `audit.read`, `audit.read.financial` and `audit.export` are never held by EMPLOYEE implicitly and are not granted to any role except those in the table. No role, including SYSTEM_ADMIN and SUPER_ADMIN, can delete or edit audit rows with any code, because none exists (FR-AUD-012, BR-184).
9. The seed grants SYSTEM_ADMIN every code in this table except the three protected codes (section 4.9.10): 50 codes. The column above shows SA on every such row, so the table, this rule, the seed, T-43 and the navigation map (5.1.3) all give the same set. Approval authority still comes from the chain (rule 1), except for the Super Admin, whose `approvals.decide.any` and `approvals.override` let it decide or skip any step (BR-178, BR-179).
10. The protected permissions are `approvals.decide.any`, `approvals.override` and `superadmin.manage`. The role editor (SCR-64) shows them locked on SUPER_ADMIN and hidden on every other role, and `PUT /roles/{id}` returns 422 `BUSINESS_RULE` (BR-176) if asked to grant them elsewhere. This is the same protection pattern as `settings.manage` on SYSTEM_ADMIN.
11. SUPER_ADMIN holds 24 codes by default: assets.read, assets.cost.read, licenses.read, requests.read, requests.approve, stock.read, stock.approve, tickets.read, purchases.read, purchases.approve, disposals.read, disposals.approve, employees.read, employees.manage, reports.view, reports.finance, users.manage, settings.read, audit.read, audit.read.financial, audit.export, approvals.decide.any, approvals.override, superadmin.manage. It holds no `settings.manage`, `roles.manage` or `jobs.run`, so technical configuration stays with SYSTEM_ADMIN (BR-189). The Super Admin holds no assign, transfer, void, fulfil, issue, adjust, receive, propose, import or job code: it views, approves and manages people only.
12. Approvers can read what they must decide. `scopeFor` treats a user who is a current or past approver, or an active delegate, of a request, purchase request, disposal or stock adjustment as having read access to that record, even when their normal scope (for example `purchases.read` OWN or `requests.read` TEAM) would hide it.
13. Cost fields follow `assets.cost.read`, not `assets.read`. HR, employees (for their own items), managers and any role without the code see masked values. Finance reports and the depreciation tab also accept `reports.finance`. The same applies to dashboards, exports and INVOICE attachments.
14. Imports have no code of their own. Each import needs the code that normally creates that kind of record: `users.manage` or `employees.manage` for users, `vendors.manage`, `settings.manage` for locations, `licenses.manage`, `stock.issue` for opening stock and `assets.import` for assets. The import menu and wizard show only the entities the user may import.
15. The fallback approver (Setting `approver.fallback`) must be an active user who holds `requests.approve` and the approve code of each subject it can receive. The seed uses the Finance head, not the System Admin. A change to `approver.*` settings or to approval rules is a two-person change (SCR-82).
16. `POST /users` accepts `roleIds` only from a holder of `users.manage`, only for roles that caller may grant, and never SYSTEM_ADMIN or SUPER_ADMIN. HR (`employees.manage` only) creates EMPLOYEE only users.

### 5.6 Software and hardware interfaces

| Interface | Direction | Requirement |
| --- | --- | --- |
| PostgreSQL 16 | API to database | Accessed through Prisma 5 or later using a connection pool. Raw SQL migration adds partial unique indexes, CHECK constraints, tag sequences, GIN index on `customFields`, and the AuditLog trigger that rejects UPDATE and DELETE and checks `prevHash` against `audit_chain_head` and the sequence (the application sets `createdAt` and computes `row_hash`). Connection string from env `DATABASE_URL` (role `ims_app`); the yearly `audit-purge` job uses `DATABASE_RETENTION_URL` (role `ims_retention`), and migrations and the reset helper use the owner role `ims_owner`. The roles and grants are created by the bootstrap SQL in the migration section (4.6). Time zone of the session is UTC; conversion happens in the app. |
| SMTP | API to mail server | Optional and off by default (`MAIL_DRIVER=log`). Interface `MailService.send({to, subject, text, html})` with a `LogMailer` (writes to log; in production it never writes reset links or temporary passwords) and an `SmtpMailer` (nodemailer) selected by env `MAIL_DRIVER`. Settings `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Failures retry 3 times with backoff and never block the business transaction. Templates reuse the notification messages in 5.3. |
| File storage | API to disk or object store | Interface `StorageService` with `put(stream, meta) -> key`, `get(key) -> stream`, `delete(key)`. Default driver `LocalDiskStorage` under a directory outside the web root (`FILE_STORAGE_PATH`). Later driver `S3Storage` for any S3-compatible service (`S3_ENDPOINT`, `S3_BUCKET`, keys). Keys are random UUIDs; the original name lives in the Attachment row. |
| QR generation | API library | Use the `qrcode` npm package. QR payload is the full URL `https://{host}/scan?tag=OFT-MON-00123` so any phone camera opens the app, and the scan page also accepts the bare tag. Error correction level M. Minimum printed size 18 mm. |
| PDF and label generation | API library | Use `pdfkit` (or Puppeteer if layouts need HTML) for label sheets: A4 3 columns by 8 rows, and a 50 x 25 mm roll size. Each label has the QR, the tag in text, the item model name and the company name. The PDF embeds a Unicode font that includes Urdu so Urdu names print correctly. PNG output through the same QR library. Generation of 200 labels must finish in under 5 seconds. |
| Browser camera | Web app to device | The scan page uses `navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}})` and a JS decoder (`@zxing/browser` or `jsQR`). It needs HTTPS or `localhost`. If permission is denied or no camera exists, the page shows the manual tag field. |
| Browser support | Web | Latest two versions of Chrome, Edge and Firefox, Safari on desktop and on iOS 15 or later, and Chrome on Android 10 or later. No Internet Explorer. The camera scan needs a modern browser with `getUserMedia`. |
| Hash and crypto | API library | `argon2` for passwords. Random tokens from `crypto.randomBytes(32)`; only SHA-256 hashes of refresh and reset tokens are stored. JWT signed with `JWT_SECRET` from env. |
| Reverse proxy | Deployment | HTTPS terminated at a proxy (for example Caddy or Nginx). Proxy forwards `X-Forwarded-For` and `X-Forwarded-Proto`. Only the proxy exposes ports. |
| Docker | Deployment | Docker Compose with three containers: `web`, `api`, `postgres`. Health checks use `GET /api/v1/health` (liveness) and `GET /api/v1/health/ready` (readiness). Environment through `.env`. Seed and reset by one command (`pnpm db:reset`), which runs as `ims_owner` and is refused when `NODE_ENV=production`. |
| Backup | Operations | Nightly `pg_dump` at 02:00 PKT to a mounted volume, kept 30 days with one monthly backup kept 12 months (NFR-BAK-01), attachments backed up with it, restore tested before go-live and each quarter. |
| Logging | Operations | `nestjs-pino` JSON logs to stdout with `reqId`, user id, route, status and duration. No passwords, tokens or personal data beyond ids in logs. |
| Antivirus | API to scanner | Optional ClamAV hook behind `ATTACH_SCAN=on`; a file that fails the scan is refused with 422 FILE_REJECTED. |
| OpenAPI | Build | `@nestjs/swagger` generates the spec. The web app runs `openapi-typescript` against it to produce types, so a build fails on drift. |
## 6. Non-functional requirements

Verification methods: Test (automated test), Inspection (code or config review), Demo (shown to the owner), Analysis (calculation or tool report), Audit (manual checklist).

### 6.1 Usability (USA)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-USA-01 | An employee shall raise a request in under 1 minute using at most 5 fields (item, reason, urgent flag, urgent reason, comment) | Demo: timed run on the demo script and in user acceptance |
| NFR-USA-02 | Navigation shall show only the menus the user has permission for. Roles with no access to a module never see its menu item | Test: per-role menu snapshot |
| NFR-USA-03 | Every list page shall offer search, filters, sorting, pagination and CSV export (CSV export is built, audit logged and formula-safe, NFR-SEC-28) | Demo |
| NFR-USA-04 | Every form shall show validation errors next to the field, in plain words, and keep the user's input | Test: form error cases |
| NFR-USA-05 | A destructive or irreversible action (reject, write off, dispose, revoke, cancel) shall ask for confirmation and, where the rule needs it, a written reason | Demo |
| NFR-USA-06 | Every status shall show a label and an icon or text, not colour alone | Inspection |
| NFR-USA-07 | The My items, My requests, Approvals inbox and QR scan pages shall work at 360 px width without horizontal scrolling | Test: viewport check at 360 px |
| NFR-USA-08 | Empty lists shall explain what to do next, for example "No requests yet. Create one." | Inspection |
| NFR-USA-09 | After a save, the user shall see a success message and stay in context. Long actions show a loading state | Demo |
| NFR-USA-10 | Every asset page shall be reachable from its QR code in at most 2 taps after login | Demo |
| NFR-USA-11 | Terminology shall match the glossary in section 1.3 throughout the UI | Inspection |
| NFR-USA-12 | Supported browsers shall be the latest two versions of Chrome, Edge, Firefox and Safari on desktop, Safari on iOS 15 or later and Chrome on Android 10 or later. The QR scan page needs a browser with camera access | Test: smoke run per browser |
| NFR-USA-13 | Every role dashboard shall show a "Waiting for me" block (approvals, clearances, acknowledgements, overdue items) so work does not depend on email. Overdue approvals show a banner (Setting `ntf.showBanner`) | Test, Demo |
| NFR-USA-14 | A user with `mustChangePassword` shall see only the change-password screen until the password is changed. No other menu or route works | Test |
| NFR-USA-15 | Scanning a QR code with a phone camera opens `/scan?tag=...`. If the user is not signed in, the app sends them to login and then back to the same page (`returnTo`). The phone operating system camera is the supported scan path | Test |

### 6.2 Accessibility (ACC)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-ACC-01 | The web app shall meet WCAG 2.1 level AA for contrast: 4.5:1 for normal text, 3:1 for large text and UI controls | Analysis: automated contrast check (axe) |
| NFR-ACC-02 | All functions shall work by keyboard alone, with a visible focus indicator and a logical tab order | Test: manual keyboard run of the demo story |
| NFR-ACC-03 | Status shall never be shown by colour alone. Each status has a text label | Inspection |
| NFR-ACC-04 | Form fields shall have programmatic labels. Errors shall be linked to fields with `aria-describedby` and announced | Test: axe and manual screen reader check |
| NFR-ACC-05 | Images and icons that carry meaning (QR label preview) shall have text alternatives | Inspection |
| NFR-ACC-06 | Pages shall use semantic landmarks and one `h1`. Data tables shall use header cells with scope | Inspection |
| NFR-ACC-07 | Modal dialogs shall trap focus, close with Escape and return focus to the trigger | Test |
| NFR-ACC-08 | The UI shall be usable at 200% browser zoom without loss of content | Test: manual |
| NFR-ACC-09 | Toast messages shall remain long enough to read (at least 6 seconds) or persist until dismissed, and use `role="status"` | Inspection |

### 6.3 Performance (PERF)

Reference load: 2,000 assets, 200 users, 50 concurrent users on one server with 2 vCPU and 4 GB RAM. The 2,000 asset data set is created with the seed parameter `SEED_ASSETS=2000`.

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-PERF-01 | List pages (assets, requests, licenses) shall return the first page in under 1 second at the 95th percentile with 2,000 assets | Test: timed API run on the full seed with `SEED_ASSETS=2000` |
| NFR-PERF-02 | Search (`q`) shall return results in under 1 second at the 95th percentile | Test |
| NFR-PERF-03 | Single-record reads and writes shall complete in under 300 ms at the 95th percentile, excluding file upload | Test |
| NFR-PERF-04 | The dashboard shall load in under 2 seconds at the 95th percentile | Test |
| NFR-PERF-05 | The system shall support 50 concurrent users with no more than 1% request errors | Test: load script (k6 or autocannon) |
| NFR-PERF-06 | Each list query shall be covered by an index on its filter and sort columns. No list endpoint shall do a full table scan above 1,000 rows | Inspection: `EXPLAIN` on list queries |
| NFR-PERF-07 | Daily jobs shall finish in under 5 minutes at 2,000 assets and 200 users | Test |
| NFR-PERF-08 | A page shall reach interactive state in under 3 seconds on a normal office connection (10 Mbps) | Analysis: Lighthouse |
| NFR-PERF-09 | Uploads up to 10 MB shall complete in under 10 seconds on a 10 Mbps connection | Test |
| NFR-PERF-10 | Printing a QR label sheet of 65 labels shall render in under 5 seconds | Test |
| NFR-PERF-11 | A CSV import dry run of 5,000 rows shall finish in under 60 seconds. The real import runs in one transaction per file | Test |
| NFR-PERF-12 | A bulk action on up to 200 selected assets (move, status, label print) shall finish in under 10 seconds | Test |

### 6.4 Security (SEC)

Baseline: OWASP ASVS level 1, with the additional items below.

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-SEC-01 | Passwords shall be hashed with argon2id. Plain text and reversible encryption are forbidden | Inspection, Test |
| NFR-SEC-02 | Passwords shall have at least 10 characters, shall be checked against a common-password list, and shall not equal the email or name. No forced composition rules | Test |
| NFR-SEC-03 | Access token lifetime shall be 15 minutes. Refresh token lifetime 7 days, stored hashed, rotated on each use. Reuse of a rotated token outside the grace window of NFR-SEC-37 shall revoke the whole token family | Test |
| NFR-SEC-04 | Tokens shall be in `httpOnly`, `Secure` (when HTTPS), `SameSite=Lax` cookies. The refresh cookie path is `/api/v1/auth`, so that logout and change-password also receive it and can identify the session. No token in local storage or URLs | Inspection, Test |
| NFR-SEC-05 | Every state-changing request (POST, PUT, PATCH, DELETE) shall pass an Origin check against the configured allowlist. A missing or foreign Origin returns 403. Exports that create an audit row are POST requests, never GET | Test |
| NFR-SEC-06 | Login shall be rate limited to 5 failed attempts per 15 minutes per email and IP pair and 20 per 15 minutes per IP, so a stranger cannot lock out a named account from other addresses. Password reset requests are limited to 3 per hour per email and 10 per hour per IP. Over the limit returns 429 | Test |
| NFR-SEC-07 | After 10 failed logins in 30 minutes the account shall lock for 15 minutes. For an account that holds an admin or approval permission the lock grows by delay (15 minutes, then 1 hour, then 4 hours) and the account owner and System Admins are notified. A holder of `users.manage` can unlock at once with `POST /users/{id}/unlock`, which writes a `auth.account.unlock` audit row (BR-201) | Test |
| NFR-SEC-08 | Login and password reset messages shall never reveal whether an email exists. Response time shall not differ by more than 100 ms between known and unknown emails | Test |
| NFR-SEC-09 | Password reset links shall be single use, expire after 30 minutes and be stored hashed. A successful reset revokes all refresh tokens | Test |
| NFR-SEC-10 | Every route shall carry a permission guard (`@RequirePermission`). A route with no guard shall fail a startup check unless marked public. Public routes are limited to login, refresh, password reset and the two health paths (`/api/v1/health`, `/api/v1/health/ready`) | Test: route inventory test |
| NFR-SEC-11 | Record-level scope (OWN, TEAM, ALL) shall be applied in the database query of every list and read, using one `scopeFor` helper. Direct object access by id outside scope returns 404. The only widening is BR-196: a current or past approver, or active delegate, of a request, purchase, disposal or adjustment can read that subject | Test: data-driven permission matrix |
| NFR-SEC-12 | The permission matrix test shall run in CI and cover every role, endpoint and expected 200 or 403 | Test |
| NFR-SEC-13 | All input shall be validated with `class-validator` DTOs using a whitelist. Unknown properties are rejected. Custom field values are validated against their definitions | Test |
| NFR-SEC-14 | Database access shall use Prisma parameterised queries. Raw SQL shall use bound parameters only | Inspection |
| NFR-SEC-15 | File uploads: allowed types are PDF, PNG, JPEG and WEBP only, checked by content (magic bytes, `file-type`), not by extension. CSV and XLSX are not allowed as attachments. Maximum 10 MB and 20 attachments per owner record. Files are stored under a random name outside the web root. The original file name is returned only in the download header | Test |
| NFR-SEC-16 | Files shall be served only through an authenticated endpoint with permission check, `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. No inline rendering | Test |
| NFR-SEC-17 | The web app shall set security headers through `helmet` and Next.js config: `Content-Security-Policy` (no inline script without nonce), `Strict-Transport-Security` (when HTTPS), `X-Content-Type-Options`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` | Test: header check |
| NFR-SEC-18 | CORS shall use an explicit allowlist from configuration. No wildcard with credentials | Test |
| NFR-SEC-19 | Secrets (database URL, JWT keys, cookie secret, SMTP password) shall come from environment variables or a secret store, never from the repository. `.env.example` holds names only | Inspection |
| NFR-SEC-20 | Seeded demo passwords shall work only when `NODE_ENV` is not `production`. The API shall refuse to start in production if a seeded demo user still has a known password. A deployed seeded copy is controlled by NFR-SEC-45 | Test |
| NFR-SEC-21 | Errors returned to clients shall not contain stack traces, SQL or internal paths. Details are logged with the request ID | Test |
| NFR-SEC-22 | The audit log shall be append-only, enforced by a database trigger that rejects UPDATE and DELETE. Passwords and tokens are stripped from before and after copies | Test |
| NFR-SEC-23 | Sessions shall end on logout by revoking the refresh token. A deactivated user's tokens shall stop working within 60 seconds: the guard loads the user `status` and `tokenVersion` together with the cached permissions (cache of 60 seconds at most) | Test |
| NFR-SEC-24 | Dependencies shall be scanned in CI (`pnpm audit`). High and critical findings block the build unless documented | Inspection |
| NFR-SEC-25 | Output shall be encoded by default (React escaping). `dangerouslySetInnerHTML` is forbidden without review | Inspection: lint rule |
| NFR-SEC-26 | Personal data in logs shall be limited to user id. Emails and names are not logged except at login failure events (email hash) | Inspection |
| NFR-SEC-27 | Idle session timeout: a user inactive for 30 minutes shall be signed out (default, configurable). The server stores `lastActivityAt` on the refresh token row and refuses a refresh when the idle time is longer than the setting. The web app also asks the user to sign in again | Test |
| NFR-SEC-28 | CSV export shall escape any cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return by a leading apostrophe, except in columns typed as numbers, so that negative numbers stay valid. Every export is a POST with a reason and writes an audit row | Test |
| NFR-SEC-29 | No shared or generic account shall exist. Each user account maps to one person. Jobs and imports use a system actor that cannot sign in | Test, Inspection |
| NFR-SEC-30 | The database role used by the app (`ims_app`) shall have only INSERT and SELECT on `audit_logs`. The audit chain head shall not be updatable by the app role except through the guard trigger. The guard function is `SECURITY DEFINER` with a fixed `search_path` and schema-qualified names | Test |
| NFR-SEC-31 | The permissions `approvals.override`, `approvals.decide.any` and `superadmin.manage` shall be held only by the SUPER_ADMIN role. The role editor and `PUT /roles/{id}` shall refuse to add them to any other role, even for a user who holds `roles.manage`. The refusal is audited | Test: role API negative cases |
| NFR-SEC-32 | First login: a new user shall get a generated one-time temporary password (at least 16 random characters, valid for 72 hours, Setting `security.tempPasswordHours`) and `mustChangePassword` true. Until the password is changed the API shall allow only change-password, logout and the "my sessions" read. Create without a password never leaves a blank or default password (BR-200) | Test |
| NFR-SEC-33 | Mail and one-time secrets: with `MAIL_DRIVER=log` (default) the temporary password or reset link is shown once on screen to the authorised admin who created or reset the account. It is never shown for accounts that hold SYSTEM_ADMIN or SUPER_ADMIN and is never written to a log in production. With `MAIL_DRIVER=smtp` it is emailed and not shown. Every issue is an audit row without the secret | Test |
| NFR-SEC-34 | `POST /users` shall accept `roleIds` only for roles the caller may grant. SYSTEM_ADMIN and SUPER_ADMIN can never be set through it. Users created by HR (`employees.manage` only) get EMPLOYEE only (BR-198). A negative test covers both | Test |
| NFR-SEC-35 | A password reset for an account that holds SYSTEM_ADMIN or SUPER_ADMIN shall use the two-person flow of BR-165. Every reset sets `mustChangePassword`, notifies the account owner and writes an audit row with a reason (BR-199) | Test |
| NFR-SEC-36 | A user shall be able to list their own active sessions and sign out the others (`GET /auth/sessions`, `DELETE /auth/sessions/{id}`). A holder of `users.manage` shall be able to revoke all sessions of a user, for example after a suspected compromise (BR-202) | Test |
| NFR-SEC-37 | Refresh rotation shall tolerate parallel requests: a refresh token that was rotated in the last 10 seconds returns the same new token pair instead of counting as reuse. The web API client sends one refresh at a time (single flight) | Test: parallel refresh |
| NFR-SEC-38 | Attachments shall carry a kind (INVOICE, CERTIFICATE, QUOTE, PHOTO, OTHER). Reading an INVOICE or QUOTE needs `assets.cost.read` or `reports.finance`. The owner type of an attachment is resolved through one typed registry that runs the parent's scope check on both upload and download | Test |
| NFR-SEC-39 | The server shall compute cost-bearing values itself: `estimatedUnitCost`, request value and line value come from the item model or last receipt (BR-192), never from the client | Test |
| NFR-SEC-40 | A change to any `approver.*` setting or to an approval rule shall need a second person to confirm, using the same flow as BR-165 with change type SETTING. The change takes effect only after confirmation (BR-197) | Test |
| NFR-SEC-41 | An optional virus-scan hook (ClamAV) shall run on every upload when `ATTACH_SCAN=on`. An infected file is rejected and the event is audit logged. With the flag off, uploads still pass the type and size checks | Test |
| NFR-SEC-42 | `POST /jobs/{name}/run` shall accept the `asOf` date override only when `NODE_ENV` is `development`, `test` or the system is in DEMO_MODE, and never for destructive jobs (`anonymise-leavers`, `notification-purge`, `token-cleanup`, `audit-purge`, `loan-ladder`). Otherwise it returns 422 | Test |
| NFR-SEC-43 | Swagger and `/api/docs-json` shall be disabled or password protected when `NODE_ENV=production`. In other environments the API origin is added to the Origin allowlist, and Swagger defines cookie authentication with a login example | Test, Inspection |
| NFR-SEC-44 | A bootstrap SQL script in the first migration set shall create the database roles `ims_owner`, `ims_app` and `ims_retention` and their grants (including default privileges for `ims_app` on all tables and sequences, then explicit REVOKE of UPDATE and DELETE on the audit tables). The app connects as `ims_app`. `ims_owner` is used only by migrations and the seed reset path. `ims_retention` is used only by the audit purge job and has its own connection string `DATABASE_RETENTION_URL` | Test, Inspection |
| NFR-SEC-45 | A flag `DEMO_MODE` shall mark a seeded deployed copy. When on, every page shows a "Demo data" banner and the login page may show a demo accounts panel. When off, none of these appear. A deployed copy in DEMO_MODE shall sit behind basic auth or an IP allowlist. The build refuses to start with the shared seed password when `NODE_ENV=production` | Test, Inspection |

### 6.5 Reliability and data integrity (REL)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-REL-01 | Every multi-step change (assignment, return, goods receipt, disposal, stock issue, seat assignment, approval decision) shall run in one database transaction together with its audit log row. Failure rolls everything back | Test |
| NFR-REL-02 | At most one open Assignment per asset shall be enforced by a partial unique index where `returnedAt` is null. A conflict returns 409 `CONFLICT` and names the current holder, read after the failed statement by the method of NFR-REL-20 | Test: two parallel assignments |
| NFR-REL-03 | Stock quantity shall never go below zero: `CHECK (quantity >= 0)` on StockLevel and a conditional update `WHERE quantity >= n`. A failed issue returns 409 `INSUFFICIENT_STOCK` | Test: two parallel issues of the last unit |
| NFR-REL-04 | Seats used shall never exceed seats bought. The license row is locked with `SELECT ... FOR UPDATE` while a seat is assigned. A full license returns `NO_FREE_SEAT` | Test |
| NFR-REL-05 | Asset status changes shall use one transition map in code, unit tested, used by every service. An illegal move returns `INVALID_TRANSITION` and changes nothing | Test |
| NFR-REL-06 | Tags shall come from a per-prefix counter row (TagSequence) updated atomically, never from "highest plus one". Tags are unique and never reused | Test: parallel creates |
| NFR-REL-07 | All money shall be `Decimal(14,2)` with a currency code. No floating point in code or database | Inspection |
| NFR-REL-08 | StockMovement is append-only. StockLevel shall equal the sum of its movements. A test shall verify this after each stock test and in the nightly check job | Test |
| NFR-REL-09 | Foreign keys shall be enforced for all relations. Deleting a referenced row is refused (`ON DELETE RESTRICT`) | Inspection |
| NFR-REL-10 | Master data (categories, models, locations, vendors, fields) shall use soft delete (`archivedAt`). Names are unique among active rows through partial unique indexes. Assets are never archived | Test |
| NFR-REL-11 | Approval decisions shall be idempotent. A double click or repeat request shall not approve twice, checked by the step status and request version | Test |
| NFR-REL-12 | Scheduled jobs shall be safe to run twice. Notifications carry a unique key (type, item, date) so a rerun creates no duplicates | Test |
| NFR-REL-13 | Optimistic concurrency: updates to Request, Asset, PurchaseRequest, PurchaseOrder and SoftwareLicense shall carry a `version` check (`If-Match`). A stale update returns 409 | Test |
| NFR-REL-14 | API errors shall use one shape `{statusCode, code, message, details}` from a global exception filter. Database conflicts map to 409, missing records to 404 | Test |
| NFR-REL-15 | `GET /api/v1/health` shall be a public liveness check without a database call. `GET /api/v1/health/ready` shall be public, check the database and return 200 or 503, and fail if migrations are pending. The Compose health checks use these two paths | Test |
| NFR-REL-16 | Migrations shall be forward-only and run with `prisma migrate deploy`. The raw SQL migration adds all constraints the schema cannot declare and sorts after the table-creating migration. Developers use `migrate dev --create-only` and review the diff. A CI step fails when `prisma migrate diff` shows a dropped `uq_`, `ix_` or `ck_` object. The shadow database uses the same role bootstrap | Inspection, Test: CI |
| NFR-REL-17 | A consistency check job shall report assets with status ASSIGNED and no open Assignment, or the reverse, and licenses with seats used above bought | Test |
| NFR-REL-18 | Status and holder shall be updated in the same transaction as the Assignment or Loan row | Test |
| NFR-REL-19 | If an external dependency (SMTP, when switched on) is down, the system shall queue and retry, and the main flow shall still succeed | Test |
| NFR-REL-20 | Unique-violation handling: code shall never read from the database after a failed statement in the same transaction. It shall use `INSERT ... ON CONFLICT DO NOTHING RETURNING` and then `SELECT`, or a `SAVEPOINT`. Database errors shall be mapped to API error codes by constraint name, not by custom SQLSTATE | Test: parallel conflict cases |
| NFR-REL-21 | Writes that target partial or expression unique indexes (settings, license seats, reservations) shall use raw `INSERT ... ON CONFLICT (cols) WHERE predicate` statements, never find-then-create. Each has a parallel test | Test |
| NFR-REL-22 | The business transaction and the audit row shall share one transaction. A `PrismaService.runInTx(fn)` helper backed by request-scoped storage (`nestjs-cls`) lets `AuditService` join it. Transaction `maxWait` and `timeout` are 15 seconds and the connection pool is at least 10 | Test, Inspection |
| NFR-REL-23 | BigInt columns (audit `sequence`, tag counters) shall be serialised as strings by one global serialiser. Raw SQL that updates a row shall set `updated_at` itself | Test |
| NFR-REL-24 | Mistakes shall be corrected by explicit compensating actions: void assignment (BR-212), reverse stock movement (BR-213), reverse goods receipt (BR-208), short close (BR-207). None deletes or edits an earlier row | Test |

### 6.6 Data retention and privacy (RET)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-RET-01 | The audit log shall be kept 7 years (Settings). No screen, API or role can edit or delete audit rows. The only removal is the `audit-purge` job, run as `ims_retention`, for rows older than the retention period and only after a chain anchor row is written (BR-154) | Test, Inspection |
| NFR-RET-02 | Leaver user accounts shall be deactivated, never deleted | Test |
| NFR-RET-03 | Personal fields of a leaver (name, email, phone, employee code) shall be anonymised 3 years after the last working day (Settings). Asset, assignment and audit history stays, linked to the anonymised record | Test: job run with a date override |
| NFR-RET-04 | Asset, Assignment, StockMovement, Disposal and Approval history shall be kept forever | Inspection |
| NFR-RET-05 | Expired password reset tokens and revoked refresh tokens shall be purged 30 days after expiry | Test |
| NFR-RET-06 | Attachments shall be kept as long as their owner record. A disposal certificate is kept forever | Inspection |
| NFR-RET-07 | The system shall store only business-needed personal data: name, work email, employee code, department, manager, desk, dates, optional work phone. No national ID, home address or salary | Inspection |
| NFR-RET-08 | A user shall see only their own profile, items and requests unless their role grants wider scope | Test |
| NFR-RET-09 | Notifications shall be purged 180 days after being read (Setting `retention.notificationReadDays`) and 365 days after creation if never read (Setting `retention.notificationUnreadDays`) | Test |
| NFR-RET-10 | Exports (CSV) shall be audit logged with the user, report name and filters | Test |
| NFR-RET-11 | Anonymisation shall be irreversible and shall be audit logged | Test |
| NFR-RET-12 | Attachments of a disposed asset shall be kept as long as the Disposal record, which is forever. Vendor documents are kept while the vendor exists | Inspection |
| NFR-RET-13 | Audit snapshots (`before`, `after`, `reason`) shall hold ids and masked values for email and phone, not full personal data, so anonymisation of a leaver does not need to edit hashed rows | Test, Inspection |
| NFR-RET-14 | The retention years shall be read from Settings by the purge job and checked by the database trigger from a configuration table, not hardcoded as 7 | Test |

### 6.7 Backup and recovery (BAK)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-BAK-01 | A full PostgreSQL backup (`pg_dump`) shall run nightly (default 02:00 PKT) and be kept 30 days, with one monthly backup kept 12 months | Inspection: cron and file list |
| NFR-BAK-02 | Recovery point objective shall be 24 hours. Recovery time objective shall be 4 hours | Test: timed restore |
| NFR-BAK-03 | The attachment folder shall be backed up with the database, in the same schedule | Inspection |
| NFR-BAK-04 | A restore shall be tested once before go-live and then each quarter. The result is recorded in the admin runbook | Audit |
| NFR-BAK-05 | Backups shall be stored on a different disk or host from the database. They are encrypted at rest if stored off-site | Inspection |
| NFR-BAK-06 | A failed backup shall raise an alert to the System Admin role | Test |
| NFR-BAK-07 | A one-command seed reset shall exist for the demo system and never be enabled in production. It does not `TRUNCATE` `audit_logs`. It runs as `ims_owner` in one transaction, disables the audit triggers inside it, clears audit tables, resets `audit_chain_head` to its start state and reloads the seed. It is also available to a System Admin in DEMO_MODE with a typed confirmation, with an option to shift all seeded dates to the present | Test |
| NFR-BAK-08 | The admin runbook shall document backup, restore, key rotation and the order of service restart | Audit |
| NFR-BAK-09 | An admin status page shall show the age of the last backup (from the `backup-check` job), free disk space for the database and the attachment volume, and the last run time and result of every scheduled job | Test |

### 6.8 Availability (AVL)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-AVL-01 | The system shall be available 99% of office hours (09:00 to 19:00 PKT, Monday to Friday), about 6 hours of allowed downtime per quarter | Analysis: uptime monitor |
| NFR-AVL-02 | Planned maintenance shall be done outside office hours and announced in an in-app banner at least 24 hours before | Audit |
| NFR-AVL-03 | The system shall start with one command (`docker compose up`) and recover automatically after a server restart (`restart: unless-stopped`) | Test |
| NFR-AVL-04 | A daily job shall not block the API. Jobs run in a separate scheduler context or at low priority | Test |
| NFR-AVL-05 | The API shall shut down gracefully, finishing in-flight requests for up to 30 seconds | Test |
| NFR-AVL-06 | During database downtime, the web app shall show a clear message and the API shall return 503, not a crash | Test |
| NFR-AVL-07 | Database migrations shall be written to run in under 5 minutes at the reference data size | Test |

### 6.9 Maintainability (MNT)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-MNT-01 | Code shall be TypeScript in strict mode in both apps. `any` is forbidden except with a documented reason | Inspection: lint |
| NFR-MNT-02 | ESLint and Prettier shall run in CI. The build fails on any lint or type error | Test: CI |
| NFR-MNT-03 | The API shall be a modular monolith with one Nest module per business module (controller, service, DTOs). A module shall not read another module's tables directly. It calls that module's service | Inspection |
| NFR-MNT-04 | Prisma shall be used through one shared `PrismaService`. Schema and migrations live in the repository. Schema changes are new forward-only migrations | Inspection |
| NFR-MNT-05 | Web API types shall be generated from the OpenAPI spec with `openapi-typescript`. The CI build fails if the generated file is out of date | Test: CI |
| NFR-MNT-06 | Swagger shall document every endpoint, DTO and error code at `/api/docs` | Inspection |
| NFR-MNT-07 | The focused tests listed in section 8 shall prove the rules that cost money or trust (see the Testing approach in [PROP]). The ten proposal tests T-01 to T-10 are the core set. Each test names its requirement ID | Inspection |
| NFR-MNT-08 | Integration tests shall run against a real PostgreSQL in Docker with `prisma migrate deploy` | Test: CI |
| NFR-MNT-09 | CI shall run lint, type check, unit, integration and API tests on every pull request | Test |
| NFR-MNT-10 | Business thresholds, limits and lead times shall be read from Setting, never written as constants in service code | Inspection |
| NFR-MNT-11 | The repository shall contain a README with setup steps, demo logins, reset steps and the URLs of `/api/docs` and `/api/v1/health`, an ERD, a decision log, a user guide per role and an admin runbook. The README skeleton exists from the first commit and grows with each phase | Audit |
| NFR-MNT-12 | The deterministic seed script shall load the same names and values on each run (ids and timestamps are new) and scale by parameter (employees, assets) | Test |
| NFR-MNT-13 | Each file shall have one clear purpose. Files over 400 lines need review. Functions over 60 lines need review | Inspection |
| NFR-MNT-14 | A decision log shall record every design decision and every change request and what it changed | Audit |
| NFR-MNT-15 | Environment configuration shall be validated at startup (for example with `zod`). The app refuses to start on missing or invalid configuration | Test |
| NFR-MNT-16 | New asset categories, fields, roles and rules shall need no code change. A test shall add all four through the API and use them | Test: FR-CFG |
| NFR-MNT-17 | Every mutating handler shall carry an `@Audited(action)` decorator. A route inventory test fails when a mutating route lacks it, and feature tests assert the audit row (replaces the idea of calling every route with generated payloads) | Test: CI |

### 6.10 Logging and observability (LOG)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-LOG-01 | The API shall write structured JSON logs with `nestjs-pino`. Each line has timestamp, level, request ID, user id (if any), route, status and duration | Inspection |
| NFR-LOG-02 | A request ID shall be created or accepted from `X-Request-Id`, returned in the response header and included in error bodies | Test |
| NFR-LOG-03 | Passwords, tokens, cookies and authorisation headers shall be redacted from logs | Test |
| NFR-LOG-04 | Log levels: ERROR for failed requests (5xx) and job failures, WARN for 4xx security events (login failure, 403, 429), INFO for requests and job runs, DEBUG off in production | Inspection |
| NFR-LOG-05 | Each scheduled job shall log start, end, items processed and errors. A job run summary is kept in the `JobRun` table with the date | Test |
| NFR-LOG-06 | Business history is kept in the AuditLog (who, what, when, before, after, IP), separate from technical logs | Test |
| NFR-LOG-07 | `GET /api/v1/health/ready` shall report database status and the app version (NFR-REL-15) | Test |
| NFR-LOG-08 | Logs shall rotate daily and be kept 30 days (default, configurable) | Inspection |
| NFR-LOG-09 | Slow queries over 500 ms shall be logged at WARN with the route | Test |
| NFR-LOG-10 | Audit completeness: 100% of mutating endpoints shall write at least one AuditLog row. A CI route inventory test fails if a mutating route has no `@Audited` decorator (NFR-MNT-17), and the feature tests assert the audit row (FR-AUD-028) | Test: CI coverage test |
| NFR-LOG-11 | Audit integrity: audit rows shall be hash chained (`prevHash`, `rowHash`, `sequence`). The daily `audit-verify` job shall detect a changed, removed or inserted row and alert every System Admin and Super Admin within 24 hours | Test: tamper simulation |
| NFR-LOG-12 | Audit time accuracy: `createdAt` shall be generated by the application in UTC with millisecond precision and passed in the INSERT. `row_hash` is computed over the exact stored values. The database trigger only verifies `prevHash` against `audit_chain_head` and the sequence. Servers shall run NTP and drift shall stay under 1 second. Display is Asia/Karachi | Test, Inspection |
| NFR-LOG-13 | Audit retention: audit rows shall be kept 7 years (default, configurable). The `audit-purge` job may remove older rows only after a chain anchor row is written | Test, Inspection |
| NFR-LOG-14 | Audit access: reading audit data shall need `audit.read`, `audit.read.financial` or `audit.export`, and every read or export shall itself write an audit row | Test |
| NFR-LOG-15 | Audit write failure shall abort the business action. No change is saved without its audit row | Test: fault injection |
| NFR-LOG-16 | Audit write cost: writing the audit row shall add under 20 ms at the 95th percentile and the chain lock shall be held only at the end of the transaction | Test: load run |
| NFR-LOG-17 | Every audit row shall hold who (actor, session), what (action, entity, before, after), when (UTC time), why (reason where required), from where (IP, user agent) and which action it belongs to (correlation id) | Test, Inspection |
| NFR-LOG-18 | Audit search by user, record or correlation id over the full seed shall return the first page in under 1.5 seconds | Test: timed |
| NFR-LOG-19 | Audit tamper resistance: the row hash shall be HMAC-SHA-256 with a key held outside the database (environment or secret store). The daily head (sequence and hash) shall be exported to a place the database administrator cannot write (log shipper, email to the Super Admin, or append-only file) | Test, Inspection |
| NFR-LOG-20 | The SRS and the admin runbook shall state plainly what verification proves: it detects a changed, removed or inserted row by anyone without the signing key, and a rewind of the newest rows when compared with the exported head. It does not prove anything against a person who holds both the database and the key | Inspection |
| NFR-LOG-21 | Denied-attempt rows shall be written after the business transaction has rolled back, never inside it. Repeated denied rows from one actor within one minute shall be aggregated with a counter. Sensitive reads (BR-170) are written as one row per user, record type and minute | Test |
| NFR-LOG-22 | A flood of failed logins or 403 responses shall not block business writers. The audit write of anonymous events shall not hold the chain lock longer than a normal row | Test: load run |

### 6.11 Localisation and formats (LOC)

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-LOC-01 | The UI language shall be English. All text (screens, validation messages, notification and email templates, error messages) shall be stored in message files with keys, not inline, so another language can be added later. A Setting `ui.locale` holds `en` only | Inspection |
| NFR-LOC-02 | Money shall show as `PKR 1,234,567.00` with thousands separators and two decimals. USD amounts show `USD 1,234.00` and, where converted, the exchange rate and PKR amount | Test |
| NFR-LOC-03 | Dates shall show as `DD MMM YYYY`, for example `17 Dec 2026`. Date and time shows `17 Dec 2026, 14:30`. The 24-hour clock is used | Test |
| NFR-LOC-04 | All timestamps shall be stored in UTC (`timestamptz`) and shown in Asia/Karachi | Test |
| NFR-LOC-05 | Scheduled jobs shall run on Asia/Karachi time. "Today", working days and fiscal year are computed in Asia/Karachi | Test |
| NFR-LOC-06 | The week shall start on Monday. Working days are Monday to Friday minus holidays in Settings (default, configurable) | Test |
| NFR-LOC-07 | The fiscal year shall be 1 July to 30 June and labelled `FY2026-27` | Test |
| NFR-LOC-08 | Text fields shall accept Unicode (including Urdu names) and the database shall use UTF-8. Right-to-left layout is not supported in version 1 | Test |
| NFR-LOC-09 | Numbers in forms shall accept plain digits only and shall display with separators | Test |
| NFR-LOC-10 | CSV exports shall use UTF-8 with BOM and ISO dates (`YYYY-MM-DD`) so machines can read them | Test |
| NFR-LOC-11 | Label PDFs shall embed a Unicode font that includes Urdu, so an Urdu name prints correctly. CSV files use UTF-8 with BOM | Test |
| NFR-LOC-12 | Sorting and search shall be case-insensitive. Urdu names are stored and found by substring search. No Urdu interface and no right-to-left layout in version 1 | Test |
| NFR-LOC-13 | PKR is the only company currency. A USD amount appears only as a license price with its stored rate (BR-218, BR-231) | Test |

---

## 7. Business rules

Each rule is binding. The Default column holds the seeded value. Configurable says whether management can change it in Settings (Yes) or it is fixed in code or by the database (No). Working days exclude Saturday, Sunday and listed holidays.

### 7.1 Approvals

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-001 | No self-approval. If the requester is the next approver, that step is skipped and the chain moves to the approver's own next level. The skipped step is stored with status SKIPPED and the reason | Skip to next level | No |
| BR-002 | A request by the CEO (or by any holder of SUPER_ADMIN), where no higher level exists, goes to the Finance head. BR-183 adds the fallback when the Finance head cannot decide it | CEO request goes to FINANCE_HEAD | No |
| BR-003 | If skipping leaves no approver in the chain, the request goes to the fallback approver | Fallback approver | No |
| BR-004 | The approver chain is saved as Approval rows when the request is submitted. Later rule edits never recalculate it | Snapshot at submit | No |
| BR-005 | At submit, the highest-priority active base rule that matches the subject sets the chain. Additive rules (for example the CTO step for IT and software purchases) append steps. Steps are strictly sequential | One base rule plus additive rules | Yes (rules) |
| BR-006 | Rule conditions can use request type, category, department and amount range. A rule with no condition on a field matches any value | Match on type, category, department, amount | Yes |
| BR-007 | If an approver appears twice in a chain, only the first step stays. Later duplicates are SKIPPED | Remove duplicates | No |
| BR-008 | An approver can name a delegate with a start date and an end date. The delegate may act only inside that window. The log records both names | Dated window, one delegate at a time | Yes (per approver) |
| BR-009 | A delegate cannot approve a request they raised, or one the delegating approver could not approve | Applies BR-001 to the delegate | No |
| BR-010 | A delegation can be ended early by the approver or a System Admin. Pending steps stay with the approver | Early end allowed | No |
| BR-011 | Reminder to the approver after 2 working days pending | 2 working days | Yes |
| BR-012 | Escalation to the next level after 4 working days pending. The step status becomes ESCALATED and the next approver is alerted. An ESCALATED step is not final: it stays live and can be decided by the escalation target and by the original approver until one of them decides. The first decision wins and the other gets 409 | 4 working days | Yes |
| BR-013 | Fallback approver: if no rule matches, or the approver has no account, is inactive or has left, the step goes to the user in `approver.fallback`. That user must be active and able to decide approvals (BR-195) | Finance head, named in Settings | Yes |
| BR-014 | If the approver of a pending step leaves or becomes inactive, pending steps move to the fallback approver and the log records the change | Reassign to fallback | No |
| BR-015 | The requester can cancel a request until the final decision is recorded and until it reaches IN_FULFILMENT. Pending approvals become CANCELLED. A request in IN_FULFILMENT can be cancelled only by the fulfiller (IT or Admin Store, permission `requests.fulfil`) with a reason, which releases all reservations. The requester cannot cancel at that stage | Cancel until fulfilment starts | No |
| BR-016 | A rejection must carry a written reason of at least 10 characters (Setting `approval.rejectMinChars`, default 10, same as BR-163). The requester sees it. A rejection ends the chain and the request becomes REJECTED | Reason required | Yes (minimum length) |
| BR-017 | Approving a step checks that the request is still at that step and in PENDING_APPROVAL. A repeat or stale decision is refused with 409 | Check step and version | No |
| BR-018 | Joiner kit requests are pre-approved (status APPROVED at creation, with a system approval row) because the kit is a standing decision. Items outside the kit follow normal rules | Kit is pre-approved | Yes (per kit flag) |
| BR-019 | Purchase approval bands use the gross amount (BR-204). Bands are lower bound inclusive, upper bound exclusive. Under PKR 100,000: department head. PKR 100,000 up to but not including 500,000: department head then Finance head. PKR 500,000 and above: department head, Finance head, then CEO. A total of exactly 100,000 uses the middle band and exactly 500,000 uses the top band | 100,000 and 500,000 | Yes |
| BR-020 | CTO additive rule: any software, cloud or IT hardware purchase adds the CTO as an extra step after the band approvers (additive, not a replacement) | CTO added | Yes |
| BR-021 | Approval by subject: item and seat requests need the line manager. Stock adjustments over the limit need an ADMIN_STORE holder other than the requester. Loss write-off needs the line manager, then the Finance head, for any value (BR-076). Disposal (retire, sell, scrap) needs the Finance head (BR-129). One definition, repeated in BR-233 | Line manager, Admin Store holder, Finance head | Yes |
| BR-022 | The approval history (who, decision, comment, time, delegate) is kept forever and shown on the request timeline | Kept forever | No |

### 7.2 Urgent requests

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-023 | A requester can tick Urgent. A reason is required | Reason required | No |
| BR-024 | On an urgent request, IT and the first approver are alerted at once, and the request shows an Urgent badge in queues | Immediate alert | No |
| BR-025 | IT may fulfil before approval when the request value is under the limit. The limit applies to the total value of the request lines | PKR 50,000 | Yes |
| BR-026 | Above the limit, an urgent request still waits for approval but sorts first in queues | Sort first | No |
| BR-027 | The approval is still recorded after urgent fulfilment. A rejection after fulfilment raises a flag for review by the System Admin and the approver's manager. The item is not taken back automatically | Flag for review | No |
| BR-028 | An Urgent requests report shows count and outcome per requester and per approver, to spot misuse. A requester with more than 3 urgent requests in 30 days is highlighted | 3 in 30 days | Yes |

### 7.3 Shared laptop loans

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-029 | Only assets in categories flagged as shared pool (laptops and Macs by default) can be loaned. The flag is data on the Category | Laptop and Mac categories | Yes |
| BR-030 | The loan period counts working days from checkout to the expected return date | 5 working days | Yes |
| BR-031 | One extension is allowed, if no one is waiting in the reservation queue for that item model. The loan status becomes EXTENDED | 1 extension of 5 working days | Yes |
| BR-032 | If the pool is empty, the request joins a reservation queue for that item model, first come first served. A LoanReservation has status WAITING (the Loan row carries RESERVED when an asset is held) | FIFO queue | No |
| BR-033 | When an asset returns and the queue is not empty, the first person in the queue is notified and the asset is held for them for 2 working days | Hold 2 working days | Yes |
| BR-034 | An unclaimed reservation expires after the hold time and the next person is offered the asset | Expire after hold | Yes |
| BR-035 | A person can hold at most one active loan at a time | 1 active loan | Yes |
| BR-036 | A borrower with an overdue loan cannot start a new loan or reservation | Blocked while overdue | No |
| BR-037 | Overdue working day +1: reminder to the borrower. All ladder steps count working days (calendar settings) | +1 working day | Yes |
| BR-038 | Overdue working day +3: alert to the borrower's line manager | +3 working days | Yes |
| BR-039 | Overdue working day +7: alert to Admin | +7 working days | Yes |
| BR-040 | Overdue working day +14: the job only flags the loan (`lossReviewPending`) and notifies IT. Nothing else changes. The asset status becomes LOST only after IT confirms in review (`POST /loans/{id}/resolve-lost`) | +14 working days | Yes |
| BR-041 | The borrower is accountable for the asset until check-in is recorded by IT or Admin. Accountability does not end on the due date | Until check-in | No |
| BR-042 | IT checks and records condition (NEW, GOOD, FAIR, DAMAGED, MISSING_PARTS) at return. A returned DAMAGED asset goes to the repair flow | Condition at check-in | No |
| BR-043 | A laptop or Mac is wiped and re-imaged before it returns to the pool. IT records the wipe (BR-216) at check-in. The asset is not available for loan until recorded | Wipe record required | Yes (per category) |
| BR-044 | Check-out requires the borrower to acknowledge receipt and condition in the app. If not acknowledged in 2 working days, a reminder goes to the borrower | Acknowledge, reminder at 2 days | Yes |

### 7.4 Assignments and returns

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-045 | An asset has at most one open assignment. A second assignment is refused and shows the current holder | One open assignment | No |
| BR-046 | An asset in status ON_LOAN, IN_REPAIR, LOST, RETIRED or DISPOSED cannot be assigned. Only IN_STOCK, or a repaired asset returning to its holder, can be. An asset with `disposalPending` set cannot be assigned or loaned either (BR-161) | IN_STOCK only | No |
| BR-047 | An assignment goes to a user or to a location (for example a meeting room). A desk-bound item is assigned to the desk location | User or location | No |
| BR-048 | The employee acknowledges each handover in the app. The acknowledgement records the condition seen and the time | Acknowledge in app | Yes (reminder days) |
| BR-049 | A return starts three ways: the employee, IT (upgrade or swap), or HR through offboarding | Three entry points | No |
| BR-050 | The inspector (IT or Admin) scans the tag and records the condition. GOOD or FAIR returns the asset to IN_STOCK. DAMAGED goes to repair. MISSING_PARTS needs a note | Condition at return | No |
| BR-051 | PCs and laptops are wiped and re-imaged before they return to IN_STOCK. The wipe record follows BR-216 | Wipe before reuse | Yes (per category) |
| BR-052 | A closed assignment is never changed or deleted. Corrections are made by a new row and an audit entry | Append-only | No |
| BR-053 | The employee receives a return receipt (in-app, email later) when the return is closed | Receipt on close | No |
| BR-054 | Each return line gets exactly one status: OPEN, RETURNED, RETURNED_DAMAGED, MISSING, WAIVED or ESCALATED_HR. WAIVED needs a reason and a manager approval | Six statuses | No |

### 7.5 Offboarding clearance

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-055 | HR sets a last working day. The system creates a leaver EmployeeEvent and a return request listing every asset, loan and software seat the person holds, with a ClearanceLine for each | One line per item and seat | No |
| BR-056 | Clearance needs every ClearanceLine closed (not OPEN) and every software seat revoked | All closed and revoked | No |
| BR-057 | An asset in open repair counts as closed for clearance when the company holds the asset. The line is closed as RETURNED with a note | Open repair counts as closed | Yes |
| BR-058 | IT and Admin must both sign off. The system records who and when. HR sees status but does not sign off | IT and Admin sign-off | Yes (sign-off roles) |
| BR-059 | A MISSING line needs a loss report (BR-074) and goes to HR review. Clearance can close with the line ESCALATED_HR | Escalate to HR | No |
| BR-060 | The leaver's status becomes NOTICE when the last working day is set. It becomes INACTIVE on the day after the last working day, once clearance is done. The leaver EmployeeEvent can complete from PLANNED or IN_PROGRESS as soon as clearance is done. If clearance is not done, login is still blocked but the clearance stays open | NOTICE then INACTIVE | No |
| BR-061 | A leaver's login stays active until the end of the last working day. Login is refused from 00:00 PKT the next day by a check at sign-in. The 00:30 `employee-events` job then sets the status INACTIVE and ends sessions. Pending approvals they hold move to the fallback approver or their delegate | Deactivate next day | Yes |
| BR-062 | Items assigned to the leaver while clearance is open cannot be reassigned to another person until the line is closed | Lock until closed | No |
| BR-063 | An alert goes to HR, IT and Admin 5 working days before the last working day if any line is open. A daily alert follows on the last 2 days | 5 days before | Yes |
| BR-064 | Leaver clearance is reported against the last working day. The target is 100% cleared by that day | 100% target | No |

### 7.6 Employee transfers (mover)

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-065 | HR changes department, floor or manager and sets an effective date, which may be in the future. A mover EmployeeEvent is created | Effective date required | No |
| BR-066 | On creation, the system lists the items and software seats the employee holds, and the differences between the old and new kit | List holdings and kit diff | No |
| BR-067 | Desk-bound items stay with the desk by default: desk, chair, monitors and tower PC. The employee takes the new desk's set. Categories can be flagged desk-bound | Flag on category | Yes |
| BR-068 | Items that are not desk-bound (laptop, headset, webcam) stay with the employee unless the kit says otherwise | Stay with employee | Yes |
| BR-069 | Kit differences create requests. Joining a product team adds Claude Code and VPS seats. Leaving one revokes them with a clearance-style checklist for IT | Kit diff requests | Yes (kits) |
| BR-070 | On the effective date, a daily job switches the manager and department. Approvals and team visibility follow the new manager from that date | Daily job | No |
| BR-071 | License costs move to the new department on the effective date, never backdated. Reports by department use the department valid on the report date | Effective date, not backdated | No |
| BR-072 | Pending requests and approvals the mover raised keep their saved chain. Pending approvals the mover holds as an approver pass to the fallback approver if the mover is no longer eligible | Chain unchanged | No |
| BR-073 | If the new manager is not set on the effective date, the job reports a warning and the old manager stays until HR fixes it | Warn and keep | No |
| BR-160 | An employee's floor is its own field, set by HR, and is never derived from the desk. Desks can move between floors and an employee can work on a different floor from their desk; a mismatch shows a notice but is allowed. Floor pantry use and floor reports follow the employee's floor field | Floor required, desk optional | No |

### 7.7 Loss and damage

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-074 | The employee reports loss or damage within 24 hours of finding it. A late report is accepted but flagged "late" | 24 hours | Yes |
| BR-075 | Theft needs a police report reference (FIR number) before the case can close | FIR required | Yes |
| BR-076 | Write-off chain, for any asset value: the employee's line manager approves, then the Finance head approves. There is no value split. The WRITE_OFF approval record is created at the loss report, not at a later disposal proposal | Line manager then Finance head | No |
| BR-077 | Normal wear and accidents are written off after line manager and Finance head approval. No charge is made | Write off | No |
| BR-078 | Two loss events in 12 months by one employee, or a finding of negligence, goes to HR review | 2 in 12 months | Yes |
| BR-079 | The system never deducts salary automatically. Any recovery is an HR decision outside the system | No automatic deduction | No |
| BR-080 | A lost asset moves to status LOST. If found, it returns to IN_STOCK through an audited action. If written off, it goes to DISPOSED with method WRITE_OFF | LOST then IN_STOCK or DISPOSED | No |
| BR-081 | A damage report opens a maintenance ticket and sets the asset to IN_REPAIR. The report keeps photos as attachments | Ticket and status | No |
| BR-082 | The loss report records who, when, where, circumstances and the last known holder, and cannot be edited after approval | Locked after approval | No |

### 7.8 Stock

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-083 | Stock never goes below zero. An issue larger than the quantity on hand is refused and stock is unchanged | No negative stock | No |
| BR-084 | Every change to stock is a StockMovement of type RECEIVE, ISSUE, BULK_ISSUE, TRANSFER_OUT, TRANSFER_IN, ADJUST or RETURN. Movements are append-only. StockLevel is derived from them | Ledger | No |
| BR-085 | Every adjustment needs a reason code: COUNT_CORRECTION, DAMAGED, EXPIRED, WASTAGE, RECEIPT_ERROR, ISSUE_ERROR or THEFT | Reason required | No |
| BR-086 | An adjustment over a value limit or over a percentage of the item's stock at that location needs approval by an ADMIN_STORE holder other than the requester. Either limit alone triggers approval | PKR 5,000 or 10% | Yes |
| BR-087 | Admin counts pantry and store stock every month. The count shows the expected quantity and records the counted quantity. Differences become ADJUST movements through the adjustment rule | Monthly | Yes |
| BR-088 | A StockCount is frozen when started. Movements made during a count are allowed and are listed as "moved during count" | Freeze snapshot | No |
| BR-089 | Pantry consumables are issued in bulk per floor. The BULK_ISSUE movement names the floor pantry and the office boy as recipient. Store stock drops and pantry stock rises (TRANSFER pair) | One movement pair | No |
| BR-090 | No per-employee pantry requests. Stationery requests by employees are issued one by one with an ISSUE movement | Pantry bulk, stationery per request | No |
| BR-091 | Unused pantry stock can be returned to the store as a recorded transfer (RETURN) | Return to store | No |
| BR-092 | Each item model and location has a reorder point and a reorder quantity. When quantity falls to or below the reorder point, a LOW_STOCK alert goes to the store keeper, with a link to raise a purchase request | Reorder point per item model | Yes |
| BR-093 | The LOW_STOCK alert is sent once when the level crosses the reorder point, then once a day while it stays at or below | Once, then daily | Yes |
| BR-094 | Expired stock (items with an expiry date, for example tea or ink) is listed 30 days before expiry. It is removed only through an EXPIRED adjustment | 30 days | Yes |
| BR-095 | A shrinkage report lists value lost per item, per floor and per reason code | Report | No |

### 7.9 Licenses

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-096 | Seats used never exceed seats bought. An assignment beyond the limit is refused with NO_FREE_SEAT and offers a purchase request | Hard limit | No |
| BR-097 | A seat is assigned to one user. A user holds at most one seat per license, except licenses of type SERVER or PER_ACCOUNT, which allow an owner and a team | One seat per user per license | Yes (per license) |
| BR-098 | A VPS server is tracked as a license with one seat, assigned to the employee or team that owns it | One seat per VPS | No |
| BR-099 | Seat assignment records who, when and which approved request. Seat history is kept after revocation | History kept | No |
| BR-100 | The system records seats but does not grant vendor access. IT grants access by hand in the vendor tool and ticks the seat as "access granted" | Manual tick | No |
| BR-101 | When an employee leaves, all their seats are listed on the clearance and IT revokes each one by hand and ticks it | List and tick | No |
| BR-102 | When an employee moves out of a team, seats that the new kit does not include are listed for revocation on the effective date | Listed on effective date | Yes (kit) |
| BR-103 | A revoked seat returns to the free pool. The `revokedAt` time is stored | Free again | No |
| BR-104 | Renewal alerts go to the license owner 30 days and 7 days before the renewal date | 30 and 7 days | Yes |
| BR-105 | A license with auto-renew shows the renewal as expected spend. One without it shows "expires" and the date, and a final alert on the day | Auto-renew flag | Yes |
| BR-106 | Cost per seat has a currency. For USD, an exchange rate (USD to PKR) is stored on the license and on each monthly report, so spend can be shown in PKR | Rate stored per license | Yes |
| BR-107 | Monthly cost per seat = cost per seat for MONTHLY, cost divided by 12 for YEARLY. ONE_TIME has no monthly cost and is shown as one-off spend | Normalise to month | No |
| BR-108 | Unused seats (bought minus assigned) are listed with their cost in the monthly report. The target is under 5% unused | Under 5% | Yes |

### 7.10 Assets

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-109 | An item is tracked as an asset if it has a serial number or its unit cost is over the threshold. Otherwise it is a consumable. The Category kind decides which at setup, and this rule guides new categories | PKR 10,000 or has serial | Yes |
| BR-110 | An item type that is both tracked and under the threshold (for example a keyboard with a serial) follows the category kind. The category kind is the final decision | Category decides | Yes |
| BR-111 | Each asset has a unique tag `OFT-<PREFIX>-<5 digits>`, from a per-prefix database sequence. A tag is never reused or changed | Format from Settings | Yes (prefix, format) |
| BR-112 | The manufacturer serial is stored. It must be unique per item model when present. A duplicate serial is refused with 409 CONFLICT and the existing tag is shown (unique index) | Refuse duplicate | No |
| BR-113 | An asset has exactly one status from AssetStatus. Allowed moves: ORDERED to IN_STOCK. IN_STOCK to ASSIGNED, ON_LOAN, IN_REPAIR, RETIRED or LOST. ASSIGNED to IN_STOCK, IN_REPAIR or LOST. ON_LOAN to IN_STOCK, IN_REPAIR or LOST. IN_REPAIR to IN_STOCK, ASSIGNED or RETIRED. LOST to IN_STOCK or DISPOSED. RETIRED to DISPOSED | Fixed map | No |
| BR-114 | Every status change records who, when and why, and appears on the asset timeline | Recorded | No |
| BR-115 | Assets are never deleted or archived. They end as DISPOSED. Wrong entries are corrected by edit with audit | Never deleted | No |
| BR-116 | Warranty end date is stored per asset. A WARRANTY_ENDING alert goes to the asset's owner team 30 days before the date | 30 days | Yes |
| BR-117 | The warranty end date is shown on every maintenance ticket for the asset | Shown | No |
| BR-118 | Repair or replace: if repair cost is more than 50% of current book value, or the asset is past its useful life, the system recommends retirement when the ticket closes. IT decides. When a ticket is RESOLVED with `recommendRetire` true, the asset stays IN_REPAIR until disposal is proposed or the flag is cleared | 50% of book value | Yes |
| BR-119 | Depreciation is straight-line and calculated, not stored. Monthly amount = (purchase cost minus salvage value) divided by useful life in months | Straight-line | No |
| BR-120 | Months count in whole in-service months. The in-service date is the first assignment or loan date (or the received date if none). The month of the in-service date counts as month 1 only if the date is on or before the 15th. Otherwise counting starts the next month | Half-month convention at the 15th | Yes |
| BR-121 | Accumulated depreciation = monthly amount times months in service, capped at cost minus salvage value. Book value = cost minus accumulated depreciation and is never below salvage value | Floor at salvage value | No |
| BR-122 | Useful life is set per category (laptops and PCs 36 months, monitors and peripherals 60, furniture 84, ACs and appliances 96). It can be overridden per asset with a reason | By category | Yes |
| BR-123 | Salvage value defaults to 0 PKR (default, configurable per category as a percentage of cost) and can be set per asset | 0% | Yes |
| BR-124 | Assets in status ORDERED and not yet in service do not depreciate. Assets in LOST, RETIRED and DISPOSED stop depreciating on the date of that status. Assets IN_REPAIR continue to depreciate | Stop at LOST, RETIRED, DISPOSED | No |
| BR-125 | The fiscal year runs 1 July to 30 June. Reports by year use it. Purchases carry a sales tax field, and cost excludes recoverable tax | July to June | Yes |
| BR-126 | Purchase cost and in-service date cannot be changed after the asset has depreciated for 1 full month, except by Finance with a reason, audit logged | Finance edit only | Yes |
| BR-127 | An asset's custom field values are validated against the active definitions of its category at every save | Validate on write | No |

### 7.11 Disposal

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-128 | IT or Admin proposes disposal with a reason (end of life, beyond repair, obsolete, lost) and a method (RESALE, DONATION, SCRAP, WRITE_OFF). The asset must be IN_STOCK or IN_REPAIR, or LOST for a write-off. The proposal does not change the asset status. It sets the flag `disposalPending` | Propose, then approve | No |
| BR-129 | The Finance head approves every disposal (retire, sell, scrap, donate), because it removes the asset from the books. The DISPOSAL approval record is created at the disposal proposal. A write-off of a lost asset is approved by the chain in BR-076, created at the loss report, and its completion does not create a second approval | Finance head | Yes (approver) |
| BR-130 | A data-bearing device (category flag, default PCs, laptops, phones, servers, drives) must have a recorded data wipe before it can become DISPOSED | Wipe required | Yes (category flag) |
| BR-131 | The wipe is to NIST SP 800-88 level: CLEAR or PURGE, or DESTROY for physical destruction. The record has method, who, when and a certificate if any. NOT_APPLICABLE is for non-data devices only | CLEAR, PURGE, DESTROY | No |
| BR-132 | A lost or stolen data-bearing device is written off with wipe method NOT_APPLICABLE and a flag "data at risk". It is reported to the CTO | Flag and alert CTO | Yes |
| BR-133 | Scrap goes through an approved local e-waste dealer, recorded as a vendor. The certificate or receipt is uploaded as an Attachment | Dealer and receipt | No |
| BR-134 | The disposal records final book value, proceeds (PKR), buyer or recipient and date. Proceeds above book value are a gain and below are a loss, both shown to Finance | Recorded | No |
| BR-135 | The Disposal record is kept forever and never deleted. The asset stays in the register with status DISPOSED | Kept forever | No |
| BR-136 | A proposer cannot approve their own disposal (BR-001 applies) | No self-approval | No |
| BR-137 | A rejected disposal clears the `disposalPending` flag and records the reason. The asset status is never changed by a proposal or a rejection, so there is no reverse move and no exception to the transition map | Flag cleared, status untouched | No |
| BR-138 | An asset with an open assignment or loan cannot be proposed for disposal. An open maintenance ticket also blocks it, unless the ticket is RESOLVED with `recommendRetire` true | Block while open | No |
| BR-161 | While `disposalPending` is true the asset cannot be assigned, loaned or put into a second disposal. Screens show a "Disposal pending" badge. Finance approval moves the asset to RETIRED (IN_STOCK or IN_REPAIR) and completion moves it to DISPOSED. A LOST asset stays LOST until a write-off completes | Block until decided | No |

### 7.12 Configuration guard rails

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-139 | A category, item model, location, vendor, department or custom field that is in use can be archived but not deleted. Archived rows stay visible on old records | Archive only | No |
| BR-140 | A custom field with saved values cannot change type. Archiving is offered. A DROPDOWN option in use cannot be removed, only hidden | No type change | No |
| BR-141 | A category cannot change kind (ASSET, CONSUMABLE, LICENSE) once it has items | No kind change | No |
| BR-142 | Lifecycle statuses and enum values are fixed. Management can rename their display labels but not add, remove or re-order transitions | Fixed | No |
| BR-143 | The last user holding SYSTEM_ADMIN cannot be deactivated, demoted or deleted. The `settings.manage` permission cannot be removed from the last role that holds it | At least one | No |
| BR-144 | Only users with `settings.manage` can change configuration. Every change writes an audit row with before and after values | Permission and audit | No |
| BR-145 | Permission codes are fixed in code. Roles are sets of codes and can be created, renamed and changed. A seeded role can be edited but not deleted | Roles editable | Yes |
| BR-146 | Names of active categories, locations and models are unique inside their parent. Tag prefixes are unique across categories | Unique among active | No |
| BR-147 | The location tree cannot form a loop and has at most 6 levels (site, building, floor, room, area, desk) | 6 levels | No |
| BR-148 | A rule or kit change applies to new records only. Saved chains, requests and assignments keep their values | New records only | No |
| BR-149 | A setting must pass type and range validation (thresholds not negative, percentages 0 to 100, days between 0 and 365) before save | Validated | No |
| BR-150 | Approval rules must not leave a gap: the settings screen warns if some request type, amount range has no matching rule. The fallback approver covers the gap at run time | Warn on gap | No |

### 7.13 Data and privacy

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-151 | Leaver accounts are deactivated, never deleted | Deactivate | No |
| BR-152 | Personal fields of leavers are anonymised after 3 years: name, email, phone, employee code become "Former employee <id>" and a masked value | 3 years | Yes |
| BR-153 | Asset history (assignments, loans, tickets, movements) stays after anonymisation and shows "Former employee" | Kept | No |
| BR-154 | The audit log is kept 7 years. After that only the `audit-purge` job (database role `ims_retention`) may remove rows, after a chain anchor row is written. Rows are never edited. Older rows may be archived to cold storage first | 7 years | Yes |
| BR-155 | Employees see only their own assets, seats, requests and profile. Managers see direct reports only. Higher scope needs a role permission | OWN and TEAM scope | Yes (role) |
| BR-156 | The system stores no salary, national ID or home address | Not stored | No |
| BR-157 | Reading a personal profile of another person is audit logged when done by HR, IT, System Admin or Super Admin | Logged | No |
| BR-158 | An employee code and a work email are unique across all users, active or not | Unique | No |
| BR-159 | An anonymisation job is idempotent and logs the count of records changed | Idempotent | No |

### 7.14 Rule index by flow

| Flow | Rules |
| --- | --- |
| Request a new item | BR-001 to BR-007, BR-015, BR-016, BR-018, BR-021, BR-192, BR-196 |
| Urgent fulfilment | BR-023 to BR-028 |
| Pool laptop loan | BR-029 to BR-044, BR-225 |
| Assignment and return | BR-045 to BR-054, BR-210 to BR-212, BR-216 |
| Leaver | BR-055 to BR-064, BR-101, BR-214, BR-215 |
| Mover | BR-065 to BR-073, BR-102 |
| Fault, loss and damage | BR-074 to BR-082, BR-118, BR-220, BR-232, BR-233 |
| Pantry and stock | BR-083 to BR-095, BR-213, BR-223, BR-224 |
| Licenses | BR-096 to BR-108, BR-217 to BR-219 |
| Asset lifecycle and depreciation | BR-109 to BR-127, BR-193, BR-221, BR-228, BR-229 |
| Purchase approval | BR-019, BR-020, BR-204 to BR-209 |
| Disposal | BR-128 to BR-138, BR-161 |
| Configuration | BR-139 to BR-150, BR-194, BR-195, BR-197, BR-230, BR-231 |
| Privacy and retention | BR-151 to BR-159 |
| Accountability and separation of duties | BR-162 to BR-174, BR-212, BR-233 |
| Super Admin (Executive) | BR-175 to BR-191, BR-203, with BR-002, BR-157, BR-165 |
| Accounts, sign-in and imports | BR-198 to BR-202, BR-226, BR-227 |
| Vendors and tax | BR-205, BR-206, BR-222 |

### 7.15 Accountability, reasons and separation of duties

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-162 | A reason is mandatory for rejections, write-offs, stock adjustments, overrides, disposal proposals and completions, status changes made by IT, role and permission changes, setting changes, voids, reversals, short closes, transfers and moves, leaver reassignments and manual corrections. The list is the "Reason required" column of 3.14.1. No reason is asked when a requester cancels their own request before fulfilment, when IT revokes a seat as part of clearance, or when a loan is extended within the rule | Reason required | No |
| BR-163 | A reason has 10 to 1,000 characters, is not blank, and is stored on the audit row. It cannot be edited later. A correction is a new row | 10 characters | Yes (minimum length) |
| BR-164 | Nobody approves their own request, stock adjustment, write-off or disposal. This extends BR-001 and BR-136. A refusal is logged as a denied attempt | No self-approval | No |
| BR-165 | A change that grants or removes SYSTEM_ADMIN or SUPER_ADMIN needs a second, different person to confirm it within 48 hours. BR-186 says who may propose and confirm. If fewer than two eligible people are active, the rule is skipped and the row records it | Two people | Yes (on or off) |
| BR-166 | There are no shared or generic accounts. One account per person. Scheduled jobs and imports act as the system actor with the job or source name | One person, one account | No |
| BR-167 | A delegate acts as themselves. The audit row holds the delegate as actor and the approver as `onBehalfOfId`. A user can never act as another user | Both named | No |
| BR-168 | A walk-up request raised for someone else holds the entering user as actor and the employee as `onBehalfOfId`, and the request shows both names | Both named | No |
| BR-169 | Audit rows cannot be changed or deleted by anyone, including System Admin and the database application role. The only removal is the retention purge of BR-154. Any break in the hash chain is a security incident | Immutable | No |
| BR-170 | Viewing sensitive data is logged: asset cost and financial reports, another person's personal profile, audit views and every CSV export | Logged | No |
| BR-171 | Records are never overwritten to fix a mistake. A correction is a new action with a reason, and the earlier state stays visible in history | Compensate, do not edit | No |
| BR-172 | An action done after the fact (a return recorded for an earlier date) needs a reason and is marked "backdated" in the row. The time of entry is still the real time | Reason and flag | No |
| BR-173 | Custody history is never deleted: Assignment, Loan and LicenseSeat rows stay forever, so "who held X on date D" can always be answered | Kept forever | No |
| BR-174 | A broken audit chain is a critical incident. A System Admin investigates, records the cause in a Setting note within 1 working day, and the banner stays until the break is explained | 1 working day | Yes |

### 7.16 Super Admin (Executive)

The Super Admin (Executive) role, code SUPER_ADMIN, is held by the CEO. These rules say what it can do and, just as important, what nobody can do, including the Super Admin.

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-175 | SUPER_ADMIN is a system role (`isSystem` true), seeded at install and held by the CEO user. It can never be deleted or archived. Its permission set is seeded and can be edited only within BR-176 | Seeded, not deletable | No |
| BR-176 | The protected permissions are `approvals.override`, `approvals.decide.any` and `superadmin.manage`. Only SUPER_ADMIN holds them. The role editor and the roles API refuse to add them to any other role, including SYSTEM_ADMIN and custom roles, and refuse to remove them from the last role that grants them to an active user. This follows the same pattern as `settings.manage` for SYSTEM_ADMIN (BR-143) | Fixed to SUPER_ADMIN | No |
| BR-177 | A Super Admin sees everything: all assets, stock, licenses, tickets, purchases, disposals, employees, costs and book values, every report, and the full audit log including the financial audit view and the audit export. Seeing is read access only. Every sensitive read and export is logged as in BR-170 | All read permissions plus `audit.read`, `audit.read.financial`, `audit.export` | Yes (role data, within BR-176) |
| BR-178 | A Super Admin can approve or reject the current step of any chain, for any subject, even when they are not the resolved approver. The step keeps the assigned approver in `approverId`. The Super Admin is stored as `decidedById` and the step is marked as an executive decision. Later steps stay in force | Any current step | No |
| BR-179 | Executive override: in an urgent case a Super Admin can approve ahead. The override marks the current step and every later PENDING step of the chain SKIPPED_BY_OVERRIDE, records one APPROVED step in the Super Admin's own name, and sets the subject APPROVED at once. It works on all five approval subjects (REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF) and only while the subject is PENDING_APPROVAL | Allowed while PENDING_APPROVAL | No |
| BR-180 | Every override needs a written reason of 10 to 1,000 characters (BR-163, Setting `audit.reasonMinLength`). Without it the API returns 400 `VALIDATION_FAILED`. The reason is stored on the override step and on the `approval.override` audit row, cannot be edited, and shows on the request history | 10 characters | Yes (minimum length) |
| BR-181 | A skipped approver is never recorded as having approved. A skipped step has status SKIPPED_BY_OVERRIDE, no decision, and the history reads "Skipped by executive override of {name}". If the Super Admin is themselves an approver on a later step, that step is APPROVED in their own name, not skipped | Skipped, not approved | No |
| BR-182 | An override notifies every skipped approver (and an active delegate of a skipped approver) and the requester with APPROVAL_OVERRIDDEN. The override, who did it, when and why stays visible on the request, purchase, disposal or adjustment history forever (BR-022) | Notify and show | No |
| BR-183 | Hard limit: nobody approves their own request, purchase, disposal, stock adjustment or write-off, and this includes the Super Admin (BR-164). A Super Admin cannot decide or override a chain they started. If the CEO is the requester, the step that would fall to the CEO goes to the Finance head (BR-002). If the Finance head is the requester or cannot decide, the step goes to the fallback approver in `approver.fallback` (BR-003), which the board can set to a board-designated approver. A refusal returns 403 `SELF_APPROVAL` and writes a denied row | Finance head, then fallback | No |
| BR-184 | Hard limit: nobody edits or deletes audit records, not the Super Admin, not the System Admin, not the database application role. No permission exists for it. This restates BR-169 for the top role | Immutable | No |
| BR-185 | Hard limit: nobody acts without their own name on the record. There is no impersonation and no "act as" function, for any role. A Super Admin decision, override or role change is always stored with the Super Admin as `actorId`. Acting for someone stores both names as in BR-167 and BR-168 | Own name always | No |
| BR-186 | A Super Admin can grant or remove any role, including SYSTEM_ADMIN and SUPER_ADMIN. A grant or removal of SYSTEM_ADMIN or SUPER_ADMIN is a `PendingAdminChange` (BR-165). The proposer and the confirmer must be two different people, and each must be an active holder of SUPER_ADMIN or SYSTEM_ADMIN. A change to SUPER_ADMIN can be proposed only by a holder of `superadmin.manage`. The CEO can be the proposer or the confirmer of a change, never both. Other roles are changed directly by a holder of `users.manage` | Two people, 48 hours | Yes (on or off, Setting `security.twoPersonAdminChange`) |
| BR-187 | There is always at least one active Super Admin. The last holder of SUPER_ADMIN cannot be deactivated, demoted, deleted, or have the role removed. The refusal is 409 `CONFLICT` and writes a denied row. This extends BR-143 | At least one | No |
| BR-188 | The SUPER_ADMIN and SYSTEM_ADMIN roles cannot be self-assigned. A user cannot propose or confirm a change that grants either role to themselves. The refusal is 422 `BUSINESS_RULE` with `details.rule` BR-188 and a `user.role.change.denied` row | No self-assignment | No |
| BR-189 | Day-to-day technical settings stay with SYSTEM_ADMIN: categories, custom fields, locations, departments, item models, vendors, kits, request types, tag prefixes, job schedules, notification configuration, integrations, role permission sets, approval rules and purchase limits. A Super Admin holds `settings.read` and can view all of them, but cannot change them. Approval rules and limits are edited by SYSTEM_ADMIN, viewed by SUPER_ADMIN, and every change is audited with before and after values (BR-144) | View only | No |
| BR-190 | An override completes the approval only. It does not skip other controls: stock availability, the data wipe record and the asset status transitions of a disposal, goods receipt checks and the asset lifecycle rules still apply as for a normal final approval | Approval only | No |
| BR-191 | An override uses the same step check as a normal decision (BR-017). If another decision lands on the same step at the same moment, one wins and the other gets 409 `CONFLICT`. An override of a subject that is not PENDING_APPROVAL is refused with 409 `INVALID_TRANSITION` | Check step and version | No |

### 7.17 Rules added in version 1.3

These rules come from the version 1.3 review. They apply together with the rules above. Where a rule above was changed, the change is stated in the changed row itself.

| ID | Rule | Default value | Configurable |
| --- | --- | --- | --- |
| BR-192 | The server sets `estimatedUnitCost` on each request line from the item model default cost (or the last receipt cost). The client cannot send it. Only IT or Finance may edit it, with an audit row. The request value is computed on the server and drives the urgent limit (BR-025), approval amounts and the asset threshold | Server computed | No |
| BR-193 | Cost, salvage value, book value, depreciation and invoice attachments need the permission `assets.cost.read` (or `reports.finance` on reports). HR, employees and others who hold only `assets.read` see these fields masked, also on their own items | Masked without `assets.cost.read` | No |
| BR-194 | SYSTEM_ADMIN holds 50 of the 53 permission codes: every code except the three protected Super Admin codes (BR-176). This is the one definition used in the permission catalogue, the seed, the navigation map and the tests | 50 codes | No |
| BR-195 | The fallback approver (`approver.fallback`) must be an active user who holds `requests.approve` and the approve code of every subject type that can reach the fallback. Settings refuse any other user. It is seeded as the Finance head, not the System Admin | Finance head | Yes (user) |
| BR-196 | A user who is the current or a past approver, or an active delegate, of a request, purchase, disposal or stock adjustment can open that subject even outside their normal scope. The access is read only and is added to `scopeFor` | Approver can read | No |
| BR-197 | A change to any `approver.*` setting or to an approval rule needs a second, different holder of SYSTEM_ADMIN or SUPER_ADMIN to confirm it within 48 hours (PendingAdminChange type SETTING). If fewer than two eligible people are active the rule is skipped and the row records it, as in BR-165 | Two people | Yes (on or off) |
| BR-198 | `POST /users` accepts `roleIds` only for roles the caller may grant. SYSTEM_ADMIN and SUPER_ADMIN are never set through it. They use the two-person change (BR-165, BR-186). A user created by HR gets EMPLOYEE only | Caller grant limit | No |
| BR-199 | A password reset for an account that holds SYSTEM_ADMIN or SUPER_ADMIN uses the two-person flow. For other accounts with `MAIL_DRIVER=log` the reset link is shown once on screen to the authorised admin. It is never shown for admin-role accounts and never written to a production log. Every reset sets `mustChangePassword`, notifies the owner and writes an audit row with a reason | Two people for admins | No |
| BR-200 | A new user gets a generated one-time temporary password, shown once to HR or the admin who created the account, or emailed when mail is configured, and `mustChangePassword` true. Before any other action the user must set a new password that differs from the temporary one. The temporary password expires after 72 hours | Temporary password, change at first login | Yes (expiry hours) |
| BR-201 | An account locked by failed logins can be unlocked by a holder of `users.manage` (`POST /users/{id}/unlock`). The unlock writes a `auth.account.unlock` row and notifies the user | Admin unlock | No |
| BR-202 | A user can see their active sessions and sign out the others. A holder of `users.manage` can revoke every session of a user. Deactivation also revokes all sessions | My sessions list | No |
| BR-203 | The Super Admin (CEO) performs no hands-on operational action: no assigning, issuing, receiving, counting, repairing, completing disposals or editing master data. The role sees everything and can approve, override (BR-178, BR-179) and manage people (BR-186) only | View and decide only | No |
| BR-204 | Purchase request and order totals show net, sales tax and gross. Approval bands (BR-019) and limits compare the gross amount. Licenses priced in USD are converted to PKR first (BR-218) | Gross | Yes |
| BR-205 | A goods receipt may record a withholding tax amount and the vendor NTN is stored on the vendor. Withholding tax does not change the approval band | Optional field | No |
| BR-206 | A purchase whose gross total is at or above Setting `purchase.quotesRequiredAbove` needs at least 3 quotes attached (kind QUOTE, at most 3) and one marked as selected, with a quote reference, unless a written exception reason is given | PKR 100,000 | Yes |
| BR-207 | A PARTIALLY_RECEIVED purchase order that the vendor will not complete can be closed short with a reason. If the unreceived value is above Setting `purchase.shortCloseApprovalAmount` the Finance head approves it. Received lines are untouched | PKR 50,000 | Yes |
| BR-208 | A goods receipt can be reversed only before any asset from it is assigned or any of its stock is issued. The reversal needs a reason, writes opposite stock movements and voids the unassigned assets it created. The receipt is marked REVERSED, never deleted | Before use only | No |
| BR-209 | A rejected quantity at goods receipt creates a vendor return record with a debit note reference. Rejected goods do not create assets or stock | Vendor return record | No |
| BR-210 | An asset can be transferred directly from one holder to another person or location (`POST /assets/{id}/transfer`, permission `assets.assign`, reason required). The old Assignment closes and the new one opens in one transaction, and the new holder acknowledges. A request of kind TRANSFER calls the same action after approval | One transaction, new acknowledgement | No |
| BR-211 | An unassigned asset can be moved to another floor or room (`POST /assets/{id}/move`, reason required). The move is written to the asset history. The scan page and the asset list can move many assets at once (BR-229) | Reason and history | No |
| BR-212 | A wrong assignment can be voided (`assets.assign`, reason required) before the employee acknowledges it, or within Setting `assignment.voidWindowHours`. The row gets status VOIDED and stays. The asset returns to its earlier status. A voided assignment is not counted as custody held, but it stays visible | Before acknowledgement or 24 hours | Yes (window) |
| BR-213 | A wrong stock receipt or issue is corrected by a reverse movement: an opposite ADJUST linked to the original, with a reason. A movement can be reversed once. The adjustment limits of BR-086 still apply | Linked ADJUST | No |
| BR-214 | When a LEAVER event is saved, HR must reassign each direct report to a new manager, the department head if the leaver is one, and each ticket assigned to the leaver. The leaver's open requests and reservations are cancelled. The user cannot become INACTIVE while any of these remains | All reassigned before INACTIVE | No |
| BR-215 | Every user has an employment type (EMPLOYEE, INTERN, CONTRACTOR, CONSULTANT). Non-employees have a required contract end date. HR is alerted 14 days before it and the leaver flow starts on that date. Non-employees cannot be a line manager, department head or named approver, and kits can be limited by employment type | Alert 14 days before | Yes (alert days) |
| BR-216 | A returned laptop, phone or drive (category flag `requiresDataWipe`) needs a wipe record before it becomes IN_STOCK: method (CLEAR, PURGE, DESTROY or NOT_APPLICABLE), who and when. It is not available for assignment or loan without it | Wipe method recorded | Yes (category flag) |
| BR-217 | A license seat stores `lastUsedAt` (entered by hand or by CSV). Seats unused for Setting `license.reclaimDays` are listed as reclaim candidates, with a one-click revoke task for IT | 60 days | Yes |
| BR-218 | Setting `fx.usdToPkr` is the company USD rate. It is copied to a USD license at entry and again at each renewal, and the renewal record shows the rate used and its date | Rate copied at entry and renewal | Yes |
| BR-219 | A license renewal whose annual cost, converted to PKR, is above Setting `license.renewalApprovalAmount` needs the Finance head. It uses approval subject LICENSE_RENEWAL and a seeded rule, and the renewal stays pending until decided | PKR 500,000 | Yes |
| BR-220 | A ticket in RESOLVED closes automatically after Setting `ticket.autoCloseDays`. A requester or IT may reopen it within Setting `ticket.reopenDays` of RESOLVED or CLOSED | 3 days close, 7 days reopen | Yes |
| BR-221 | Spend belongs to the fiscal year of the purchase date. Depreciation belongs to the fiscal year of the in-service date and months. A year-end snapshot report (R-FY) is stored read-only | Purchase date, in-service date | No |
| BR-222 | A vendor has payment terms, NTN and attachments (certificate, contract, NTN proof). The item model keeps `lastUnitPrice`, updated at each receipt | Fields on vendor and model | No |
| BR-223 | A stock adjustment with reason EXPIRED or DAMAGED above the adjustment limit (BR-086) needs an attachment as proof | Attachment required | Yes |
| BR-224 | An item model can have a `packSize`. Stock is received in packs (boxes) and issued in pieces. The ledger is always in pieces | Pieces in ledger | No |
| BR-225 | Any category can be flagged shared pool, not only laptops (for example projector, camera, dongle). A pool asset sent to repair while on loan ends the loan and offers the borrower a loaner. A borrower who leaves is cleared through the leaver flow. Item model reservations show their start date in a per-model calendar | Any category | Yes |
| BR-226 | CSV import covers assets, users, vendors, locations, licenses and opening stock. Every import runs a dry run first that lists row errors. The real import is one transaction and is blocked if any row fails. Users are matched to managers by employee code. Opening stock is written as RECEIVE movements with reference "opening balance". Imported users get roles EMPLOYEE only and a temporary password under BR-200. Every import is audited with actor type IMPORT and a row count | Dry run then import | No |
| BR-227 | Email is off by default. The in-app inbox, the bell and the "Waiting for me" dashboard block on every role dashboard carry all alerts. An approver who never signs in is reached by escalation after 4 working days (BR-012) | In-app first | Yes (banner setting) |
| BR-228 | A tag is permanent. A label can be reprinted, for example when damaged. The asset keeps `labelPrintedAt` and `labelPrintCount`, and the list has a "needs label" filter | Reprint tracked | No |
| BR-229 | Bulk actions (move, status change, label print) apply to at most 200 selected assets. Each asset passes the normal transition map and writes its own audit row. Assets that fail are listed, the others succeed. HR can also change the department of many users at once, and a department with active users cannot be archived | 200 records | Yes (limit) |
| BR-230 | Repair service contracts and annual maintenance contracts (AMC) are excluded. No contract entity or contract alert exists. This is an owner decision | Excluded | No |
| BR-231 | PKR is the only company currency. USD is accepted only as a license price, with a stored rate (BR-218). No other currency | PKR only | No |
| BR-232 | Cancelling a repair ticket does not leave an asset stuck in repair. A ticket that recommends retirement is resolved, not cancelled, and keeps the asset IN_REPAIR until disposal is decided (BR-118) | Resolve, not cancel | No |
| BR-233 | One definition of loss and disposal approval. Write-off of a lost asset: line manager, then Finance head, for any value, record created at the loss report (BR-076). Disposal by retire, sell or scrap: Finance head, record created at the disposal proposal (BR-129). Overdue loans never go to write-off without IT confirmation (BR-040) | See BR-076 and BR-129 | No |
## 8. Verification and acceptance

This section says how the system is proved to meet sections 3 to 7. Section 8.1 holds the acceptance criteria. Section 8.2 holds the test strategy. Section 8.3 traces each business problem to requirements, criteria, screens and the demo step that shows it.

### 8.1 Acceptance criteria

The 32 acceptance criteria of the approved proposal (FR-01 to FR-32) are renamed AC-01 to AC-32 here, so that they cannot be confused with the functional requirement IDs of section 3 (FR-<MOD>-NNN). AC-33 to AC-42 are added by this SRS for accountability and for the disposal pending flag, AC-43 to AC-47 for the Super Admin (Executive) role (version 1.2), and AC-48 to AC-85 for the rules and features added in version 1.3 (first login, security, compensating actions, imports, purchasing, licenses, audit integrity and operations); they have no proposal ID. There are 85 acceptance criteria in total (AC-01 to AC-85). Each criterion is written as Given, When, Then. The Verifies column lists the functional requirements of section 3 that the criterion exercises. A criterion passes only when every listed requirement behaves as described in a test or in the demo run.

| AC | Proposal ID | Criterion (Given / When / Then) | Verifies |
| --- | --- | --- | --- |
| AC-01 | FR-01 | Given an employee with a catalogue item, when they submit a reason, then a request is created and its approver chain is saved on it | FR-REQ-001, FR-REQ-008, FR-REQ-030 |
| AC-02 | FR-02 | Given the requester is the next approver, when the chain is built, then that step skips to the approver's next level and a CEO request goes to the Finance head | FR-REQ-009, FR-REQ-010 |
| AC-03 | FR-03 | Given a rule is edited after submit, when the request is decided, then the saved chain is still used | FR-REQ-011, FR-CFG-024 |
| AC-04 | FR-04 | Given an asset is already assigned, when anyone assigns it to a second person, then the system refuses and shows the current holder | FR-ASG-001, FR-ASG-002 |
| AC-05 | FR-05 | Given HR adds a joiner in a product team, when the start date is saved, then a pre-approved request for the team kit is created, including Claude Code and VPS seats | FR-AUTH-020, FR-CFG-020, FR-CFG-021, FR-ASG-028, FR-ASG-030, FR-REQ-032 |
| AC-06 | FR-06 | Given HR sets a last working day, when it is saved, then a return request lists every item and every software seat the person holds | FR-AUTH-020, FR-ASG-031, FR-LIC-009 |
| AC-07 | FR-07 | Given any return line is open or any seat is not revoked, when IT or Admin tries to clear the leaver, then clearance is blocked | FR-ASG-033, FR-ASG-034, FR-ASG-035 |
| AC-08 | FR-08 | Given HR transfers an employee with an effective date, when that date arrives, then desk-bound items stay, kit differences become requests, and approvals and license costs move | FR-AUTH-020, FR-ASG-037, FR-ASG-038, FR-ASG-039, FR-ASG-040, FR-ASG-041, FR-NTF-010 |
| AC-09 | FR-09 | Given an employee scans a QR label, when they describe the problem, then a ticket opens and the asset status becomes IN_REPAIR | FR-AST-016, FR-MNT-001, FR-MNT-002 |
| AC-10 | FR-10 | Given a ticket is opened, when IT views it, then the warranty end date is shown | FR-AST-026, FR-MNT-004 |
| AC-11 | FR-11 | Given the holder needs to keep working, when IT issues a loaner, then the loaner is assigned to them and linked to the ticket | FR-MNT-008, FR-MNT-009 |
| AC-12 | FR-12 | Given repair cost is over 50% of book value, when IT closes the ticket, then the system recommends retirement | FR-AST-025, FR-MNT-011, FR-MNT-012 |
| AC-13 | FR-13 | Given stock of 3, when someone issues 5, then the system refuses and stock stays at 3 | FR-STK-002, FR-STK-004, FR-STK-005 |
| AC-14 | FR-14 | Given stock falls to the reorder point, when the movement is saved, then the store keeper is alerted and can start a purchase request in one click | FR-STK-011, FR-STK-012, FR-STK-013, FR-NTF-005, FR-PUR-016 |
| AC-15 | FR-15 | Given Admin issues pantry stock in bulk to a floor, when it is saved, then store stock drops, floor pantry stock rises, and the movement names the office boy | FR-STK-003, FR-STK-008 |
| AC-16 | FR-16 | Given an adjustment over PKR 5,000 or 10% of stock, when it is submitted, then it waits for approval by an ADMIN_STORE holder other than the requester and needs a reason code | FR-STK-017, FR-STK-018, FR-STK-019 |
| AC-17 | FR-17 | Given a purchase of PKR 300,000, when it is submitted, then the chain is department head then Finance head, plus the CTO if it is software or IT hardware | FR-REQ-031, FR-PUR-003, FR-PUR-004 |
| AC-18 | FR-18 | Given an approved purchase order, when Admin records a goods receipt, then asset lines create assets In stock and consumable lines add stock, in one transaction | FR-STK-006, FR-PUR-009, FR-PUR-010 |
| AC-19 | FR-19 | Given a receipt quantity above the quantity ordered, when it is saved, then the system refuses the excess and flags it for review | FR-PUR-011 |
| AC-20 | FR-20 | Given a purchase is not fully approved, when anyone tries to issue the purchase order, then the system refuses | FR-PUR-006, FR-PUR-007 |
| AC-21 | FR-21 | Given an asset is proposed for disposal, when Finance has not approved and no data wipe is recorded, then the asset cannot become Disposed | FR-DSP-005, FR-DSP-006, FR-DSP-010 |
| AC-22 | FR-22 | Given any asset, when a status change is attempted outside the allowed transitions, then it is refused and no history is lost | FR-AST-006, FR-AST-007, FR-ASG-003 |
| AC-23 | FR-23 | Given a pool laptop is 14 working days overdue, when the daily job runs after reminders at +1, +3 and +7 working days, then the loan is flagged for lost review and IT is notified, and the asset becomes LOST only after IT confirms | FR-ASG-017, FR-ASG-018, FR-NTF-008 |
| AC-24 | FR-24 | Given purchase cost, salvage value and useful life, when Finance opens the report, then book value is correct and never below salvage value | FR-AST-009, FR-AST-010, FR-RPT-005 |
| AC-25 | FR-25 | Given a license with every seat assigned (for example Figma, 15 of 15), when IT assigns another seat, then the system refuses and offers a purchase request | FR-LIC-004, FR-LIC-005, FR-PUR-017 |
| AC-26 | FR-26 | Given a renewal date, when 30 days and 7 days remain, then an alert goes to the license owner | FR-LIC-014, FR-NTF-007 |
| AC-27 | FR-27 | Given an employee leaves or moves out of a team, when the change takes effect, then their seats are listed for revocation and IT ticks each one | FR-LIC-008, FR-LIC-009, FR-LIC-021 |
| AC-28 | FR-28 | Given the monthly report is opened, when seats are unused, then it lists each unused seat and its cost | FR-LIC-018, FR-LIC-019, FR-RPT-012 |
| AC-29 | FR-29 | Given a custom field has values saved, when management tries to change its type, then the change is refused and archiving is offered | FR-CFG-006, FR-CFG-007 |
| AC-30 | FR-30 | Given a category is in use, when management tries to delete it, then it can only be archived | FR-MDS-007, FR-CFG-002 |
| AC-31 | FR-31 | Given a user without the Manage settings permission, when they open Settings, then access is denied, and every permitted change is audit logged | FR-AUTH-011, FR-CFG-024, FR-CFG-025 |
| AC-32 | FR-32 | Given management adds a category, a field and an approval rule, when they save, then the new items appear in forms and routing without a code change | FR-CFG-001, FR-CFG-004, FR-CFG-009, FR-CFG-015, FR-CFG-020, FR-CFG-026 |
| AC-33 | SRS | Given any user changes a record through the system, when the change is saved, then one audit row exists with the actor, session, UTC time, IP, action, entity, before and after and a correlation id, written in the same transaction | FR-AUD-001, FR-AUD-002, FR-AUD-016, FR-AUD-019, FR-AUD-022, FR-AUD-028 |
| AC-34 | SRS | Given a rejection, write-off, stock adjustment, disposal step, IT status change, role change, setting change or manual correction, when it is sent without a reason or (for a rejection) with fewer than 10 characters, then it is refused with 400, and with a reason the reason is stored on the audit row | FR-AUD-013, BR-162, BR-163 |
| AC-35 | SRS | Given a stock issue above stock, a seat with none free, a self-approval, an illegal status move or an asset with a disposal pending, when it is attempted, then it is refused and a `*.denied` row names the person and the error code | FR-AUD-017, FR-DSP-014 |
| AC-36 | SRS | Given one audit row is edited, removed or forged in the database, when the `audit-verify` job runs, then it reports the exact sequence and every System Admin and Super Admin gets an AUDIT_CHAIN_BROKEN notification | FR-AUD-020, FR-AUD-021, FR-AUD-033 |
| AC-37 | SRS | Given an asset, when an auditor asks who held it on a date, and given a user, when they ask what that user held on a date, then the answer lists every asset, loan and software seat with from and to dates, matching the history | FR-AUD-024, BR-173 |
| AC-38 | SRS | Given a request, adjustment, write-off or disposal, when its own creator tries to approve it, then it is refused. Given a SYSTEM_ADMIN role change, when it is requested, then it applies only after a different System Admin or Super Admin confirms | FR-AUD-025, FR-AUD-026, BR-164, BR-165 |
| AC-39 | SRS | Given the audit row cannot be written, when a business action runs, then the whole action is rolled back and the caller gets an error | FR-AUD-029, NFR-LOG-15 |
| AC-40 | SRS | Given a user opens a cost report, another person's personal profile, the audit log, or exports any CSV, when the page or file is produced, then an audit row records who, what filters and how many rows | FR-AUD-018, FR-AUD-030, BR-170 |
| AC-41 | SRS | Given a delegate approves or a walk-up request is raised for someone else, when the row is saved, then both people are named, and given a scheduled job runs, then the row shows the job name as actor | FR-AUD-014, FR-AUD-015, BR-167, BR-168 |
| AC-42 | SRS | Given IT proposes disposal of an IN_STOCK asset, when it is saved, then the status stays IN_STOCK and a "Disposal pending" badge shows; assign and loan are refused with `DISPOSAL_PENDING`; Finance approval moves it to RETIRED; rejection only clears the flag | FR-DSP-002, FR-DSP-011, FR-DSP-014, FR-DSP-015, FR-DSP-016 |
| AC-43 | SRS | Given a purchase of PKR 650,000 waiting at the department head, when the Super Admin overrides it with a reason of at least 10 characters, then the purchase is APPROVED at once, every open later step is SKIPPED_BY_OVERRIDE (not approved in the skipped approvers' names), one APPROVED override step carries the Super Admin's name and reason, an `approval.override` audit row exists, the skipped approvers and the requester get APPROVAL_OVERRIDDEN, and the history shows the override and its reason. Given no reason or a 9-character reason, then it is refused with 400 | FR-REQ-037 to FR-REQ-042, FR-REQ-044, FR-AUD-034, BR-179 to BR-182 |
| AC-44 | SRS | Given a request whose current step belongs to the line manager, when the Super Admin approves that step, then the step is APPROVED with the Super Admin as decider and the line manager still shown as the assigned approver, the later steps stay in force, and the Super Admin can list every pending step of every chain | FR-REQ-035, FR-REQ-036, BR-178 |
| AC-45 | SRS | Given the CEO raises a request or a purchase, when the chain is built, then the CEO step goes to the Finance head, and to the fallback approver when the Finance head cannot decide it. Given the CEO tries to approve or override their own item, then it is refused with 403 `SELF_APPROVAL` and a denied row is written | FR-REQ-010, FR-REQ-043, FR-AUD-025, BR-002, BR-003, BR-183 |
| AC-46 | SRS | Given the Super Admin grants or removes SYSTEM_ADMIN or SUPER_ADMIN, when it is requested, then it stays pending until a different active Super Admin or System Admin confirms it within 48 hours, and the CEO cannot be both proposer and confirmer. Given only one active Super Admin, when anyone removes the role from them, then it is refused. Given a user grants SUPER_ADMIN to themselves, then it is refused | FR-AUTH-023 to FR-AUTH-025, FR-AUD-026, FR-AUD-035, BR-165, BR-186 to BR-188 |
| AC-47 | SRS | Given a Super Admin session, when the user opens assets with cost, reports and the full audit log with a financial view and an export, then all are shown and logged. When they try to change a category, a job schedule, an approval rule or a role permission set, then the API returns 403 and the screens are read only. When they or anyone else try to edit or delete an audit row, or send another user's name as actor, then it is impossible or ignored. Given a role editor adds `approvals.override` to another role, then it is refused with 422 | FR-AUD-012, FR-AUD-032, FR-AUD-036, FR-CFG-029 to FR-CFG-031, BR-176, BR-177, BR-184, BR-185, BR-189 |
| AC-48 | SRS | Given HR or an admin creates a user, when the user is saved, then a generated one-time temporary password is shown once on screen (or emailed when mail is on), `mustChangePassword` is true and the password expires after 72 hours. Given the new user signs in, when they call any route other than change-password, logout and the sessions read, then the API returns 403 `PASSWORD_CHANGE_REQUIRED`, and after a new password different from the temporary one is set, all routes work. Given `MAIL_DRIVER=log` in production, then the password is never written to the log | FR-AUTH-027, FR-AUTH-028, BR-199, BR-200, NFR-SEC-32, NFR-SEC-33 |
| AC-49 | SRS | Given an account locked by failed logins, when a holder of `users.manage` unlocks it with a reason, then the user can sign in, a `user.unlock` row exists and the user is notified. Given a signed-in user, when they open "my sessions", then they see each active session and can sign out the others. Given a holder of `users.manage` revokes all sessions of a user, then every refresh token of that user is refused | FR-AUTH-030, FR-AUTH-031, BR-201, BR-202, NFR-SEC-36 |
| AC-50 | SRS | Given an HR officer who holds only `employees.manage`, when they create a user with `roleIds`, then only EMPLOYEE is applied and any other role is refused. Given any caller, when `POST /users` or `PATCH /users/{id}` carries SYSTEM_ADMIN or SUPER_ADMIN, then it is refused and the two-person change is the only route. Given a caller with `users.manage`, then only roles they may grant are accepted | FR-AUTH-026, BR-198, BR-165, NFR-SEC-34 |
| AC-51 | SRS | Given an account that holds SYSTEM_ADMIN or SUPER_ADMIN, when an admin asks for a password reset, then it becomes a pending two-person change and no link or password is shown or logged. Given another account and `MAIL_DRIVER=log`, then the reset link is shown once on screen to the authorised admin with a reason, `mustChangePassword` is set, the owner is notified and one audit row exists without the secret | FR-AUTH-029, BR-199, NFR-SEC-33, NFR-SEC-35 |
| AC-52 | SRS | Given purchase totals of 99,999.99, 100,000.00, 499,999.99 and 500,000.00 (gross), when each is submitted, then the chains are department head; department head and Finance head; department head and Finance head; and department head, Finance head and CEO. Exactly 500,000.00 goes to the top band. Given a purchase with tax, then the band uses the gross total | FR-PUR-003, FR-PUR-024, FR-CFG-019, BR-019, BR-204 |
| AC-53 | SRS | Given an asset is reported lost, when the loss report is saved, then the write-off approval is created at once with the line manager then the Finance head for any value. Given a disposal by retire, sale or scrap, when it is proposed, then the approval is created at the proposal with the Finance head only. Given a WRITE_OFF disposal, then it links the approved loss record and creates no second approval | FR-DSP-004, FR-DSP-017, FR-ASG-019, FR-ASG-025, BR-021, BR-076, BR-129, BR-233 |
| AC-54 | SRS | Given a rejection, when the reason has 9 characters, then it is refused with 400, and with 10 characters it is saved. Given a requester cancels their own draft, IT extends a loan or ticks a leaver seat revoke, then no reason is demanded. Given a fulfiller cancels a request, then a reason is demanded | FR-REQ-014, FR-AUD-013, BR-016, BR-162, BR-163 |
| AC-55 | SRS | Given a pool loan is 14 working days overdue, when the daily job runs, then the loan is flagged for lost review, IT is notified and the asset stays ON_LOAN. Given IT confirms the loss through `POST /loans/{id}/resolve-lost`, then the asset becomes LOST. A second job run changes nothing. The reminders at +1, +3 and +7 count working days | FR-ASG-017, FR-ASG-018, FR-ASG-019, BR-037 to BR-040 |
| AC-56 | SRS | Given a request in IN_FULFILMENT, when IT or Admin Store cancels it with a reason, then the request is CANCELLED and reservations are released. Given the requester tries the same cancel, then it is refused with 409 `INVALID_TRANSITION` | FR-REQ-005, FR-REQ-006, BR-015 |
| AC-57 | SRS | Given an approval step has escalated, when the original approver or the escalation target decides, then the step is decided, the other row is SKIPPED with reason SUPERSEDED and the chain continues. An ESCALATED step is never final until decided | FR-REQ-020, BR-012 |
| AC-58 | SRS | Given the seed, then SYSTEM_ADMIN holds exactly 50 codes and the three protected codes are not among them. Given the fallback approver setting, when a user without `requests.approve` and the subject approve codes is chosen, then it is refused. The seeded fallback is the Finance head, and an escalated step assigned to the fallback appears in that user's Approvals menu | FR-REQ-021, FR-REQ-047, FR-MDS-013, BR-194, BR-195 |
| AC-59 | SRS | Given HR or an employee who holds `assets.read` but not `assets.cost.read`, when they open an asset, the dashboard or a report, then cost, salvage value, book value and depreciation are masked (null with `costMasked` true), also on their own items. Given IT or Finance, then the values are shown | FR-AST-011, FR-RPT-007, BR-193 |
| AC-60 | SRS | Given the application writes audit rows with its own `createdAt` (UTC, millisecond precision), when `audit-verify` runs, then every row verifies, and the database trigger only checks `prevHash` and the sequence. Given a row is edited, removed or inserted, or the newest rows are deleted and the head rewound, then verification or the comparison with the exported daily head reports the exact sequence. Given a wrong HMAC key, then verification fails | FR-AUD-020, FR-AUD-022, FR-AUD-037, NFR-LOG-12, NFR-LOG-19, NFR-LOG-20 |
| AC-61 | SRS | Given 30 and 100 parallel writes, and a flood of failed logins and 403 responses, when they run, then the sequence is gapless, the chain verifies and business writers are not blocked. Given a unique violation, then the API reads the current holder in a new statement without aborting the transaction and maps the constraint name to the error code. A transaction that waits too long returns 503 `SERVICE_BUSY` with nothing saved | FR-AUD-038, FR-AUD-039, FR-AUD-040, NFR-REL-20 to NFR-REL-22, NFR-LOG-16, NFR-LOG-21, NFR-LOG-22 |
| AC-62 | SRS | Given an empty database, when the role script and migrations run, then `ims_owner`, `ims_app` and `ims_retention` exist and `ims_app` cannot UPDATE or DELETE audit rows. Given the reset command as `ims_owner`, then `audit_logs` is emptied with the triggers disabled in one transaction, `audit_chain_head` is reset, the seed runs through the services and the chain verifies. The reset is refused when `NODE_ENV=production` | FR-CFG-034, FR-CFG-035, FR-AUD-041, NFR-SEC-44, NFR-BAK-07 |
| AC-63 | SRS | Given an ASSIGNED asset, when IT transfers it to another person or location with a reason, then the old Assignment closes and the new one opens in one transaction, the new holder must acknowledge, the history shows both, and a TRANSFER request calls the same action after approval. A transfer to a person with a disposal pending is refused with `DISPOSAL_PENDING` | FR-ASG-042, FR-ASG-043, BR-210 |
| AC-64 | SRS | Given an unassigned asset, when it is moved to another floor or room with a reason, then the asset history records it. Given scan-to-move on the scan page or a selection of up to 200 assets, then each asset passes the rules and writes its own audit row, failed assets are listed and the others succeed | FR-AST-027 to FR-AST-029, BR-211, BR-229 |
| AC-65 | SRS | Given a wrong assignment, when it is voided with a reason before acknowledgement or inside the void window, then its status is VOIDED, the asset returns to its earlier status and the row stays visible. Given a wrong stock receipt or issue, when it is reversed, then an opposite ADJUST linked to the original is written once and stock matches the ledger. Both after the window or twice are refused | FR-ASG-044, FR-STK-027, FR-STK-028, BR-212, BR-213, NFR-REL-24 |
| AC-66 | SRS | Given a LEAVER event for a manager, a department head or an IT user with tickets, when HR completes it, then every direct report, department and ticket must be reassigned first, open requests and reservations of the leaver are cancelled, and the user cannot become INACTIVE while any remains. A LEAVER event can complete from PLANNED or IN_PROGRESS once clearance is done | FR-ASG-045, FR-ASG-046, FR-ASG-047, BR-214, BR-060 |
| AC-67 | SRS | Given a contractor with a contract end date, when 14 days remain, then HR and the line manager get CONTRACT_ENDING, and on that date the leaver flow starts. Given an intern or contractor, then they cannot be set as line manager, department head or named approver. Given HR changes the department of up to 200 users, then a department with active users cannot be archived | FR-AUTH-033, FR-AUTH-034, FR-AUTH-035, BR-215, BR-229 |
| AC-68 | SRS | Given a CSV of users, vendors, locations, licenses or opening stock, when it is uploaded, then a dry run lists every row error with row, column and message and creates nothing. Given a clean file, when applied, then everything is created in one transaction with audit rows of actor type IMPORT, users are matched to managers by employee code, imported users get EMPLOYEE only and a temporary password, and opening stock is written as RECEIVE movements with reference "opening balance". Given any failed row on apply, then nothing is saved | FR-MDS-020 to FR-MDS-024, FR-AST-024, BR-226, NFR-PERF-11 |
| AC-69 | SRS | Given any cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return in an export or an import, when the file is produced or read, then it is neutralised, negative numbers in numeric columns stay numeric, and every export is a POST with a reason that writes an audit row | FR-MDS-025, FR-RPT-004, BR-170, NFR-SEC-28 |
| AC-70 | SRS | Given seats unused for the reclaim period, when IT opens reclaim candidates, then each seat shows `lastUsedAt` and cost, a reclaim notice goes to the holder, and an unanswered notice lets IT revoke with one click. Given a renewal above the approval amount (converted to PKR), then it stays pending until the Finance head decides. Given a USD license, then the company rate is copied at entry and at renewal and shown with its date | FR-LIC-016, FR-LIC-023 to FR-LIC-027, FR-REQ-048, BR-217 to BR-219 |
| AC-71 | SRS | Given a purchase above the quotes limit, when it is submitted without up to 3 quotes and one selected, then it is refused unless an exception reason is given. Given a receipt, then net, sales tax, withholding tax and payable amounts are stored, and the vendor last unit price is updated | FR-PUR-024 to FR-PUR-027, FR-MDS-026, BR-204 to BR-206, BR-222 |
| AC-72 | SRS | Given a PARTIALLY_RECEIVED order the vendor will not complete, when it is short-closed with a reason, then received lines stay and the order becomes SHORT_CLOSED, with Finance head approval when the unreceived value is above the limit. Given a receipt not yet used, when it is reversed with a reason, then opposite movements are written and unassigned assets are voided, and once any item is assigned or issued the reversal is refused. Given rejected goods, then they create no asset or stock and a vendor return with a debit note reference is opened | FR-PUR-020 to FR-PUR-023, BR-207 to BR-209 |
| AC-73 | SRS | Given email is off, when a user signs in, then the notification inbox shows every alert with filters, each role dashboard shows a "Waiting for me" block with live counts, an approver with an old pending step sees a banner when `ntf.showBanner` is on, and at most one daily digest is created per user | FR-NTF-020 to FR-NTF-023, BR-227 |
| AC-74 | SRS | Given a user with only OWN or TEAM scope, when they request another person's asset, request, purchase, attachment or user id, then the API returns 404 and never 403 or the data. Given a current or past approver or active delegate of a purchase, then they can read it. Given an invoice or quote attachment and a caller without `assets.cost.read` or `reports.finance`, then the download is refused | FR-REQ-046, FR-MDS-018, FR-MDS-019, BR-196, NFR-SEC-11, NFR-SEC-38 |
| AC-75 | SRS | Given two parallel refresh calls with the same cookie inside 10 seconds, then both receive the same new token pair and no family is revoked. Given the same token presented after the grace window, then the whole family is revoked. Given a session idle longer than the setting, then refresh is refused. Given a deactivated user, then the next request is refused within 60 seconds. Given logout, then the current session is revoked | FR-AUTH-005, FR-AUTH-012, FR-AUTH-032, NFR-SEC-03, NFR-SEC-27, NFR-SEC-37 |
| AC-76 | SRS | Given a requester sends an `estimatedUnitCost` of 0 or any value, when the request is saved, then the server sets the cost from the item model and the urgent fulfil-before-approval limit uses the server value. Given IT or Finance edits the cost, then an audit row records it | FR-REQ-045, BR-192, BR-025, NFR-SEC-39 |
| AC-77 | SRS | Given a change to an `approver.*` Setting or an approval rule, when it is submitted, then it stays pending until a different System Admin or Super Admin confirms within 48 hours, and the old value stays in force meanwhile. Given only one eligible person is active, then the rule is skipped with a note | FR-CFG-032, BR-197, NFR-SEC-40 |
| AC-78 | SRS | Given a returned laptop, phone or drive of a category that requires a wipe, when IT tries to set IN_STOCK without a wipe record (method, who, when), then it is refused, and with the record it succeeds and the asset can be assigned | FR-ASG-023, BR-216 |
| AC-79 | SRS | Given a wrong stock count entry, when an adjustment uses RECEIPT_ERROR, ISSUE_ERROR or THEFT, then it is accepted with its reason. Given an item model with a pack size, when 2 boxes of 12 are received, then the ledger holds 24 pieces. Given EXPIRED or DAMAGED above the adjustment limit, then the adjustment is refused without an attachment | FR-STK-029, BR-085, BR-223, BR-224 |
| AC-80 | SRS | Given a RESOLVED ticket, when `ticket.autoCloseDays` pass, then it is closed once, and it can be reopened within `ticket.reopenDays` of RESOLVED or CLOSED. Given a ticket resolved with `recommendRetire`, then the asset stays IN_REPAIR until disposal is decided, and a cancel never leaves an asset stuck in repair | FR-MNT-010, FR-MNT-021, FR-MNT-022, BR-118, BR-220, BR-232 |
| AC-81 | SRS | Given `GET /api/v1/health` and `/health/ready`, then liveness needs no database and readiness fails while migrations are pending. Given Swagger at `/api/docs`, when "Try it out" posts from the API origin outside production, then it succeeds with cookie authentication, and in production `/api/docs` is off. Given `asOf` on `POST /jobs/{name}/run` outside development, test or demo, or for a destructive job, then it returns 422. Given the admin status page, then it shows backup age, disk space and job last runs. Given `DEMO_MODE`, then the banner and demo accounts panel appear and the demo reset needs a typed confirmation | FR-CFG-033, FR-CFG-036 to FR-CFG-038, FR-NTF-013, NFR-SEC-42, NFR-SEC-43, NFR-SEC-45, NFR-BAK-09 |
| AC-82 | SRS | Given a Super Admin session, when the user tries to assign, issue, receive, count, repair, complete a disposal or edit master data, then the API returns 403, while viewing, approving, overriding and managing people still work | FR-REQ-035, FR-CFG-029, BR-203 |
| AC-83 | SRS | Given every mutating route of the API, when the route inventory test runs, then each carries an `@Audited(action)` decorator with an action from 3.14.1, and the feature tests assert the audit row for each new action of version 1.3 (transfer, move, void, reverse, short close, vendor return, import, reclaim, reassign, demo reset) | FR-AUD-028, FR-AUD-042, NFR-MNT-17, NFR-LOG-10 |
| AC-84 | SRS | Given a damaged label, when IT reprints it with a reason, then `labelPrintedAt` and `labelPrintCount` are updated and the list filter "needs label" works. Given a phone camera opens `/scan?tag=` without a session, then the user signs in and returns to the same page | FR-AST-030, FR-AST-031, BR-228, NFR-USA-15 |
| AC-85 | SRS | Given a purchase dated 30 June and an in-service date of 1 July, when the financial year report runs, then spend belongs to the purchase date year and depreciation to the in-service year, and the year-end snapshot is stored read only. Given the reports R28 to R36, then each respects scope, cost masking and export audit | FR-RPT-014 to FR-RPT-016, BR-221 |

Requirements that no acceptance criterion names are verified by the test levels in 8.2 and by the non-functional verification column of section 6.

The six success measures of section 2.2 are accepted by measurement, not by a single test.

| Metric | Target | Accepted when |
| --- | --- | --- |
| Approvals decided within 2 working days | 95% | The Approval turnaround report (R21) over the demo seed shows 95% or more. In live use it is measured over 90 days |
| Register accuracy at physical audit | 98% or better | An AssetAudit (R25) on one floor of the full seed returns an accuracy of 98% or more |
| Stock-outs of tracked pantry items | 0 per month | The ledger shows no day with quantity zero for tracked pantry items in the demo month |
| Time for an employee to raise a request | Under 1 minute | Timed on the UAT script with 3 employees, each under 60 seconds |
| Leaver clearance done by last working day | 100% | R10 shows every leaver of the demo seed cleared by the last working day |
| Unused paid license seats | Under 5% | R16 shows under 5% unused on the seeded licenses |

### 8.2 Test strategy

#### 8.2.1 Principles

1. Test the rules that cost the company money or trust first: who can see and approve what, stock never negative, an asset never held by two people, seats never oversold, nothing leaving the register without approval.
2. The key rules live in database constraints. Integration and API tests therefore run against a real PostgreSQL 16 in Docker, never against mocks of the database.
3. There is no coverage percentage target. The system ships about 82 focused tests (T-01 to T-82, NFR-MNT-07), of which T-01 to T-10 come from the approved proposal. Each test names the AC or requirement ID it proves in its title, for example `it('AC-04 refuses a second open assignment')`.
4. A test must be deterministic. Time is injected through a clock service so that jobs run `asOf` a given date. Tests never depend on the real date.

#### 8.2.2 Levels and tools

| Level | Tool | Scope | Database | Runs |
| --- | --- | --- | --- | --- |
| Static | ESLint, Prettier, `tsc --noEmit` (strict) | Both apps | None | Every commit and CI |
| Unit | Jest | Pure logic: transition maps, approval chain builder, depreciation, working-day calculator, scope helper, Setting validation | None | Every commit and CI |
| Integration | Jest with Prisma against real PostgreSQL | Services and database constraints: parallel assignment, parallel stock issue, seat lock, audit trigger and hash chain, tag sequence, refresh token races, reconciliation queries | Docker `postgres:16`, database `ims_test`, roles from `docker/initdb/00-roles.sql`, schema from `prisma migrate deploy` (includes the raw SQL migration) | CI and before a release |
| API | Jest with Supertest on the Nest app | Endpoints end to end with cookies, Origin header, permission guard, error shape, pagination | Same as integration | CI |
| Contract | `openapi-typescript` generation | The web types equal the API spec. CI fails when the generated file differs | None | CI |
| Non-functional | `autocannon` or k6, axe, Lighthouse | List speed at 2,000 assets (`SEED_ASSETS=2000`), 50 concurrent users, contrast and keyboard checks | Full seed | Before a release |
| End-to-end browser | Playwright | Out of scope for version 1 (10.1). The seven-step story is rehearsed by hand before each release | Full seed | Not planned |
| Frontend unit | React Testing Library | Out of scope for version 1 (10.1) | None | Not planned |
| UAT | Scripted run with IT, Admin, HR and one manager | Section 8.2.7 | Full seed | Before any go-live |

Test database rules: each integration file starts from a clean schema through the `ims_test_reset` helper. The helper runs as `ims_owner` in one transaction: it disables the two audit triggers, deletes all rows including `audit_logs`, resets `audit_chain_head` to sequence 0 and the zero hash, and re-enables the triggers. It never runs as `ims_app`, it never uses `TRUNCATE` on `audit_logs`, and it is forbidden in production. The file then seeds only what it needs through factory functions that call the services. Tests that need concurrency use `Promise.all` with two Prisma clients and assert exactly one success and one 409.

#### 8.2.3 Focused test list

There are 82 focused tests (T-01 to T-82). These are the tests the system ships. The first ten come from the approved proposal. The rest are added by this SRS to cover the reliability and security requirements of section 6.

| # | Test | Level | Proves | AC |
| --- | --- | --- | --- | --- |
| T-01 | Two parallel assignments of one asset: one succeeds, one gets 409 `CONFLICT` naming the holder | Integration | NFR-REL-02, FR-ASG-002 | AC-04 |
| T-02 | Two parallel issues of the last stock unit: one succeeds, stock ends at 0, the other gets 409 `INSUFFICIENT_STOCK` | Integration | NFR-REL-03, FR-STK-005 | AC-13 |
| T-03 | Seat assignment when all seats are used is refused with `NO_FREE_SEAT`, also with two parallel calls on one free seat | Integration | NFR-REL-04, FR-LIC-004 | AC-25 |
| T-04 | Approval chain: amount bands with exactly 500,000.00 in the top band (T-53), CTO step, self-approval skip, CEO to Finance head, fallback approver, duplicate approver collapse, chain unchanged after a rule edit | Unit | BR-001 to BR-007, BR-019, BR-020, FR-REQ-008 to FR-REQ-011 | AC-01, AC-02, AC-03, AC-17 |
| T-05 | Status transition map refuses every illegal asset move and allows every legal one | Unit | NFR-REL-05, FR-AST-006 | AC-22 |
| T-06 | Depreciation: partial life, 15th-of-month convention, floor at salvage value, Decimal rounding | Unit | BR-120 to BR-124, FR-AST-009 | AC-24 |
| T-07 | Permission matrix: a data-driven table of role, endpoint and expected 200, 403 or 404, covering every route in section 5.2.2 | API | NFR-SEC-10 to NFR-SEC-12, FR-AUTH-011 | AC-31 |
| T-08 | AuditLog rows cannot be updated or deleted as the application role, and `audit_chain_head` cannot be updated by it | Integration | NFR-SEC-22, FR-AUD-003 | none (security NFR) |
| T-09 | Custom field type change refused once values exist, with archive offered | API | FR-CFG-006 | AC-29 |
| T-10 | Joiner to leaver happy path through the API: joiner kit request, assignment, leaver lines, blocked clearance, then cleared | API | FR-ASG-028 to FR-ASG-035 | AC-05, AC-06, AC-07 |
| T-11 | Goods receipt creates assets and stock in one transaction, rolls back fully when the 40th unit fails, and refuses an excess quantity | Integration | FR-PUR-010, FR-PUR-011 | AC-18, AC-19 |
| T-12 | Purchase order cannot be issued before full approval | API | FR-PUR-007 | AC-20 |
| T-13 | Disposal cannot complete without approval or, for data-bearing assets, without a wipe record | API | FR-DSP-005, FR-DSP-006 | AC-21 |
| T-14 | Loan overdue ladder in working days: reminders at +1, +3, +7, flag only at +14 with IT confirming the loss (T-56), and a second job run changes nothing | Integration | BR-037 to BR-040, FR-ASG-018 | AC-23 |
| T-15 | Stock adjustment over PKR 5,000 or 10% waits for approval, applies on approval, and is refused if the level no longer fits | API | BR-086, FR-STK-018, FR-STK-019 | AC-16 |
| T-16 | Stock levels equal the sum of movements after every stock test (reconciliation query returns zero rows) | Integration | NFR-REL-08 | AC-13, AC-15 |
| T-17 | Mover job on the effective date: manager and department switch, desk-bound items stay, kit difference requests created | Integration | FR-ASG-037 to FR-ASG-041 | AC-08 |
| T-18 | Fault report creates a ticket and sets IN_REPAIR in one transaction, then loaner link and retire recommendation | API | FR-MNT-002, FR-MNT-008, FR-MNT-011 | AC-09, AC-11, AC-12 |
| T-19 | Refresh token rotation: a token reused after the grace window revokes the whole family (races in T-52). Login rate limit keyed on email and IP returns 429 | API | NFR-SEC-03, NFR-SEC-06 | none (security NFR) |
| T-20 | Tag sequence: 20 parallel asset creates return 20 unique tags | Integration | NFR-REL-06, FR-AST-002 | AC-22 |
| T-21 | Approval decision is idempotent: a double click on approve gives one success and one 409 | Integration | NFR-REL-11, FR-REQ-013 | AC-01 |
| T-22 | Settings change (new category, field, rule, kit) is used by the next request with no code change | API | NFR-MNT-16, FR-CFG-026 | AC-32 |
| T-23 | Deleting a used category is refused and archive works | API | FR-CFG-002, FR-MDS-007 | AC-30 |
| T-24 | Renewal and warranty jobs create alerts once, and a second run creates none | Integration | NFR-REL-12, FR-LIC-014 | AC-26 |
| T-25 | Unused seats report lists each unused seat with cost and the unused percent | API | FR-LIC-019 | AC-28 |
| T-26 | Audit coverage: read all mutating routes (POST, PUT, PATCH, DELETE) from the OpenAPI document and assert that each has an `@Audited(action)` decorator with an action in 3.14.1. Feature tests assert the audit row (T-80). Fails the build on a missing decorator or an action not in 3.14.1 | API | FR-AUD-028, FR-AUD-031, NFR-LOG-10 | AC-33 |
| T-27 | Hash chain: write 50 rows, check the job passes. Then, as a superuser with the trigger disabled, edit one row, delete one row and insert a forged row in three runs. Each run must report the exact sequence and send AUDIT_CHAIN_BROKEN. A purge by `ims_retention` after an anchor still verifies | Integration | FR-AUD-020, FR-AUD-021, NFR-LOG-11 | AC-36 |
| T-28 | Reason required: each action marked Y in 3.14.1 returns 400 without a reason and stores the reason with it. A 9-character reason is refused, including for a rejection. Cancel by the requester, loan extension and seat revoke need no reason | API | FR-AUD-013, BR-162, BR-163 | AC-34 |
| T-29 | Denied attempts: an over-issue, a full license, a self-approval, an illegal transition and a DISPOSAL_PENDING assign each return their error and leave one `.denied` row with outcome DENIED, written even though the action rolled back | API | FR-AUD-017 | AC-35 |
| T-30 | Custody reconstruction: after a seeded history of assign, return, loan, seat assign and revoke with fixed dates, "who held X on D" and "what did U hold on D" return the expected answers for dates before, on and after each change | Integration | FR-AUD-024, BR-173 | AC-37 |
| T-31 | Separation of duties: creator cannot approve own request, adjustment, write-off or disposal. A SYSTEM_ADMIN grant stays pending until a different System Admin or Super Admin confirms, the requester cannot confirm, it expires after 48 hours, and it is skipped with a note when only one eligible person exists | API | FR-AUD-025, FR-AUD-026, BR-164, BR-165 | AC-38 |
| T-32 | Audit write failure: force an INSERT error on `audit_logs` during an assignment. The assignment, history row and status change must all roll back and the caller gets 500 | Integration | FR-AUD-029, NFR-LOG-15 | AC-39 |
| T-33 | Sensitive reads: opening a cost report, a personal profile, the audit log and a CSV export each write one audit row with filters and row count | API | FR-AUD-018, FR-AUD-030 | AC-40 |
| T-34 | Actor attribution: delegate approval holds both ids, walk-up request holds both ids, a job row has `actorType` SYSTEM_JOB and the job name, a body field naming another actor is ignored | API | FR-AUD-014, FR-AUD-015, FR-AUD-032 | AC-41 |
| T-35 | Disposal pending: propose on IN_STOCK keeps status and sets the flag; assign, loan and a second proposal return 409 `DISPOSAL_PENDING`; approval gives RETIRED; rejection clears the flag and status stays IN_STOCK; complete gives DISPOSED and clears the flag | API | FR-DSP-002, FR-DSP-011, FR-DSP-014 to FR-DSP-016 | AC-42 |
| T-36 | Concurrent audit writes: 30 parallel actions produce a gapless sequence and a chain that verifies | Integration | FR-AUD-020, NFR-LOG-16 | AC-33 |
| T-37 | Executive override: for each subject (REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF) with a 3-step chain, the Super Admin override sets the subject APPROVED, steps SKIPPED_BY_OVERRIDE, one APPROVED override row in the Super Admin's name, one `approval.override` row with the reason, and APPROVAL_OVERRIDDEN rows for the skipped approvers and the requester. A later step held by the Super Admin becomes APPROVED, not skipped | Integration | FR-REQ-037, FR-REQ-039 to FR-REQ-041, FR-REQ-044, FR-AUD-034, BR-179 to BR-182, BR-190 | AC-43 |
| T-38 | Override refusals: no reason and a 9-character reason return 400; the requester (also a Super Admin) gets 403 `SELF_APPROVAL` with a `.denied` row; a subject not in PENDING_APPROVAL gets 409 `INVALID_TRANSITION`; two parallel overrides, or an override racing a normal approve, give one success and one 409 `CONFLICT`; a caller without `approvals.override` gets 403 | API | FR-REQ-038, FR-REQ-043, BR-180, BR-183, BR-191 | AC-43, AC-45 |
| T-39 | Executive decision: the Super Admin approves and rejects a current step owned by a line manager; the row keeps `approverId`, stores `decidedById` and `isExecutiveDecision`; later steps stay; the all-pending list shows every chain; a user without `approvals.decide.any` gets 403 on `all=true` | API | FR-REQ-035, FR-REQ-036, BR-178 | AC-44 |
| T-40 | Super Admin role management: grant and removal of SYSTEM_ADMIN and SUPER_ADMIN create a `PendingAdminChange` and return 202; a different eligible person confirms; the same person as proposer and confirmer is refused; the last active Super Admin cannot be deactivated or demoted; self-assignment returns 422 `BUSINESS_RULE`; the change expires after 48 hours; with fewer than two eligible people the rule is skipped with a note | API | FR-AUTH-023 to FR-AUTH-025, FR-AUD-026, FR-AUD-035, BR-165, BR-186 to BR-188 | AC-46 |
| T-41 | Protected permissions and read-only settings: `PUT /roles/{id}` refuses `approvals.override`, `approvals.decide.any` and `superadmin.manage` on any other role (422, BR-176); a Super Admin token gets 200 on `GET /settings`, `/approval-rules` and `/roles` and 403 on every write endpoint of settings, categories, custom fields, kits, request types and jobs | API | FR-CFG-029 to FR-CFG-031, NFR-SEC-31, BR-176, BR-189 | AC-47 |
| T-42 | Hard limits with a Super Admin token: no route edits or deletes audit rows; a direct SQL UPDATE on `audit_logs` fails on the trigger; a body field naming another actor is ignored; a CEO request is routed to the Finance head and then to the fallback; the CEO's own approve returns 403 `SELF_APPROVAL`. The audit coverage test finds a catalogue entry for every new route | API, Integration | FR-AUD-012, FR-AUD-028, FR-AUD-032, FR-AUD-036, FR-REQ-010, BR-183 to BR-185 | AC-45, AC-47 |
| T-43 | Seed and permission matrix: 8 roles `isSystem`, 53 Permission rows, SUPER_ADMIN holds exactly the 24 codes of 5.5 rule 11, SYSTEM_ADMIN holds exactly 50 (all but the 3 protected codes), the seeded `approver.fallback` is the Finance head, `ceo@outfitted.demo` holds SUPER_ADMIN and MANAGER, and the Super Admin menu snapshot matches the navigation map | Integration | FR-CFG-012, FR-AUTH-013, 5.5 | AC-47 |
| T-44 | Hash chain with application time: write 50 rows with application-generated `createdAt` (UTC, milliseconds), run `audit-verify` and expect a pass. Recompute one hash with a wrong HMAC key and expect a failure. As the owner with triggers disabled, edit one row, delete one row, insert a forged row and delete the newest 3 rows then rewind the head: each run must report the exact sequence, and the rewind must be caught by comparison with the exported daily head. The database trigger accepts a row only when `prevHash` and the sequence match `audit_chain_head` | Integration | FR-AUD-020, FR-AUD-022, FR-AUD-037, NFR-LOG-12, NFR-LOG-19, NFR-LOG-20 | AC-60 |
| T-45 | Audit concurrency and abuse: 100 parallel business writes give a gapless sequence and a chain that verifies. 500 failed logins and 403 responses from one actor are aggregated into counted rows, are written after the business transaction ends and do not delay a parallel write by more than the p95 target. A transaction held past `timeout` returns 503 `SERVICE_BUSY` and saves nothing | Integration | FR-AUD-038, FR-AUD-039, NFR-LOG-16, NFR-LOG-21, NFR-LOG-22, NFR-REL-22 | AC-61 |
| T-46 | Privilege escalation through `POST /users`: HR with only `employees.manage` sends `roleIds` of SYSTEM_ADMIN, SUPER_ADMIN and IT_ASSET_MANAGER and gets EMPLOYEE only or a refusal. A `users.manage` caller who may not grant a role is refused. `PATCH /users/{id}` and `PUT /users/{id}/roles` with an admin role return 202 only through `PendingAdminChange`. A joiner event and a CSV import also create EMPLOYEE only | API | FR-AUTH-026, BR-198, NFR-SEC-34 | AC-50 |
| T-47 | Password reset of admin accounts: reset of an account holding SYSTEM_ADMIN or SUPER_ADMIN creates a pending two-person change and returns no link or password, the log holds no secret, the requester cannot confirm, and the target gets a notification. A reset of an ordinary account with `MAIL_DRIVER=log` shows the link once, a second read shows nothing, `mustChangePassword` is true and one audit row exists without the secret. With `NODE_ENV=production` the log never holds a link | API | FR-AUTH-029, BR-199, NFR-SEC-33, NFR-SEC-35 | AC-51 |
| T-48 | First login: a created user gets a temporary password of the required length, `mustChangePassword` true and an expiry. Every route except change-password, logout and sessions read returns 403 `PASSWORD_CHANGE_REQUIRED`. Reusing the temporary password as the new one is refused, and an expired temporary password is refused. Joiner and import users follow the same path | API | FR-AUTH-027, FR-AUTH-028, BR-200, NFR-SEC-32 | AC-48 |
| T-49 | Unlock and sessions: after 10 failed logins the account is locked, an admin unlock with a reason clears it, writes `user.unlock` and notifies the user. Failed logins from one IP do not lock an account for other IPs. `GET /auth/sessions` lists own sessions only, `DELETE /auth/sessions/{id}` signs out another session, a foreign session id returns 404, and revoke-all stops every refresh of that user | API | FR-AUTH-004, FR-AUTH-030, FR-AUTH-031, BR-201, BR-202, NFR-SEC-06, NFR-SEC-07, NFR-SEC-36 | AC-49 |
| T-50 | Scope and IDOR: for each role and each id-bearing route family (assets, requests, purchases, disposals, attachments, users, loans, tickets, stock adjustments) an id outside the caller's scope returns 404, never 403 and never data. A current or past approver or active delegate can read the subject read only. An INVOICE or QUOTE attachment is refused without `assets.cost.read` or `reports.finance`. An upload naming a parent the caller cannot read is refused | API | FR-REQ-046, FR-MDS-018, FR-MDS-019, BR-196, NFR-SEC-11, NFR-SEC-38 | AC-74 |
| T-51 | CSV formula injection: values starting with `=`, `+`, `-`, `@`, tab and carriage return in an asset name, user name and note are exported with a leading apostrophe or safe prefix, a numeric `-12.50` column stays numeric, an imported file with such cells is stored neutralised, exports are POST with a reason and write an audit row with filters and row count | API | FR-MDS-025, FR-RPT-004, BR-170, NFR-SEC-28 | AC-69 |
| T-52 | Refresh token races: two parallel refresh calls inside 10 seconds both get the same new pair and the family stays valid. A third call after the grace window revokes the family. Logout and change-password receive the cookie on `/api/v1/auth` and revoke the right session. A session idle beyond the limit cannot refresh. A deactivated user is refused within 60 seconds because the guard checks status and `tokenVersion` | API | FR-AUTH-005, FR-AUTH-012, FR-AUTH-032, NFR-SEC-03, NFR-SEC-27, NFR-SEC-37 | AC-75 |
| T-53 | Purchase band boundaries: totals of 99,999.99, 100,000.00, 499,999.99, 500,000.00 and 500,000.01 give the chains of BR-019, with exactly 500,000.00 in the top band. A line with tax uses the gross total. A USD license cost is converted before the comparison. The seeded rules use `>= lower` and `< upper` | Unit | BR-019, BR-204, FR-PUR-003, FR-PUR-024, FR-CFG-019 | AC-52 |
| T-54 | Loss and disposal approval: a loss report creates one WRITE_OFF approval with line manager then Finance head for a value of 1,000 and for 900,000. A disposal proposal creates one DISPOSAL approval with the Finance head. A WRITE_OFF disposal links the loss approval and creates none. Setting `loss.financeApprovalBookValue` does not exist | API | FR-DSP-004, FR-DSP-017, FR-ASG-019, BR-021, BR-076, BR-129, BR-233 | AC-53 |
| T-55 | Reasons: a rejection with 9 characters returns 400 and with 10 passes. A requester cancelling a draft, IT extending a loan and IT ticking a leaver seat revoke need no reason. A fulfiller cancel without a reason returns 400 | API | FR-REQ-014, FR-AUD-013, BR-016, BR-162, BR-163 | AC-54 |
| T-56 | Loan ladder in working days: reminders at +1, +3 and +7 working days across a weekend and a holiday, at +14 the loan is flagged, `lossReviewPending` is set, IT is notified and the asset stays ON_LOAN. `POST /loans/{id}/resolve-lost` by IT makes the asset LOST. A second job run changes nothing | Integration | FR-ASG-017, FR-ASG-018, FR-ASG-019, BR-037 to BR-040 | AC-55 |
| T-57 | Cancel in fulfilment: IT cancels an IN_FULFILMENT request with a reason, reservations are released and issued lines are listed for return. The requester gets 409 `INVALID_TRANSITION`. Two parallel cancels give one success | API | FR-REQ-005, FR-REQ-006, BR-015 | AC-56 |
| T-58 | Escalated steps: after escalation the original approver decides, and separately the escalation target decides, in two runs. The other row is SKIPPED with reason SUPERSEDED. The executive override still works on an ESCALATED step. A decision after the step is decided returns 409 | Integration | FR-REQ-020, FR-REQ-013, BR-012 | AC-57 |
| T-59 | Fallback approver: setting a user who lacks `requests.approve` or a subject approve code is refused. The seeded fallback is the Finance head. A purchase step escalated to the fallback appears in that user's inbox and menu and can be decided | API | FR-REQ-021, FR-REQ-047, FR-MDS-013, BR-195 | AC-58 |
| T-60 | Cost masking: with `assets.read` only (HR, an employee on their own asset) `GET /assets/{id}`, the list, SCR-16a and SCR-16g data, dashboard and reports return cost, salvage, book value and depreciation as null with `costMasked` true. IT and Finance get values. The masked values are not in CSV exports | API | FR-AST-011, FR-RPT-007, BR-193 | AC-59 |
| T-61 | Unique violation handling: two parallel assignments and two parallel seat assignments return one 409 that names the holder, with no 25P02 error and no read after a failed statement. Constraint names map to error codes through one helper. Raw `ON CONFLICT` writes to settings, license seats and reservations are run in parallel and give one row each | Integration | FR-AUD-040, NFR-REL-20, NFR-REL-21 | AC-61 |
| T-62 | Roles, reset and seed: the role script on an empty database creates the three roles, `ims_app` is refused UPDATE and DELETE on audit tables and UPDATE on `audit_chain_head`, `ims_retention` purges only after an anchor. The reset as `ims_owner` empties `audit_logs`, resets the head, runs the seed through the services and the chain verifies. With `NODE_ENV=production` the reset and the demo password seed are refused | Integration | FR-CFG-034, FR-CFG-035, FR-AUD-041, NFR-SEC-44, NFR-BAK-07 | AC-62 |
| T-63 | Transfer: a transfer person to person and person to location closes one Assignment and opens one in one transaction, with a new acknowledgement. A parallel second transfer gets 409. A rollback leaves the old assignment open. A TRANSFER request calls it after approval. An asset with `disposalPending` returns `DISPOSAL_PENDING` | Integration | FR-ASG-042, FR-ASG-043, BR-210 | AC-63 |
| T-64 | Move and bulk: a move writes the history with the reason, scan-to-move moves 5 scanned assets, a bulk move of 200 assets finishes within 10 seconds, 201 is refused, and an asset in an illegal state is listed as failed while the others succeed | API | FR-AST-027 to FR-AST-029, BR-211, BR-229, NFR-PERF-12 | AC-64 |
| T-65 | Compensating actions: void an assignment before acknowledgement and inside the window, refuse after the window and after acknowledgement outside it. Reverse a stock receipt and an issue once and refuse a second reverse. The reconciliation query returns zero rows. No earlier row is edited or deleted | Integration | FR-ASG-044, FR-STK-027, FR-STK-028, BR-212, BR-213, NFR-REL-24 | AC-65 |
| T-66 | Leaver departure: a LEAVER event for a manager with 3 reports, a department head and an IT user with 2 tickets cannot be completed until every report, the department and the tickets are reassigned. Open requests and reservations of the leaver are cancelled. INACTIVE is refused while any item remains. Completion from PLANNED works once clearance is done | API | FR-ASG-045 to FR-ASG-047, BR-214, BR-060 | AC-66 |
| T-67 | Employment type: a contractor needs a contract end date, CONTRACT_ENDING goes out 14 days before and the LEAVER event starts on the date, a second run creates nothing. A contractor as line manager, department head or approver is refused. Bulk department change of 200 users works, and archiving a department with active users is refused | API | FR-AUTH-033 to FR-AUTH-035, BR-215, BR-229 | AC-67 |
| T-68 | CSV import: for users, vendors, locations, licenses and opening stock a dry run of 5,000 rows finishes within 60 seconds and creates nothing. A file with 1 bad row lists it and blocks apply. A clean file applies in one transaction with `actorType` IMPORT audit rows. Manager is matched by employee code, imported users hold EMPLOYEE only, opening stock rows are RECEIVE movements "opening balance", and the same file applied twice is refused by its hash | API | FR-MDS-020 to FR-MDS-024, FR-AST-024, BR-226, NFR-PERF-11 | AC-68 |
| T-69 | License lifecycle: `lastUsedAt` and the reclaim list at 60 days, a reclaim notice and revoke, a renewal above the approval amount stays pending and is decided by the Finance head, a USD renewal compares in PKR, and the rate and date are stored on the renewal. A second job run creates no second notice | Integration | FR-LIC-016, FR-LIC-023 to FR-LIC-027, FR-REQ-048, BR-217 to BR-219 | AC-70 |
| T-70 | Quotes, tax and withholding: a purchase above the limit without quotes is refused and with an exception reason accepted. Totals show net, tax and gross. A receipt stores withholding tax and payable amount. Item model `lastUnitPrice` is updated by the receipt | API | FR-PUR-024 to FR-PUR-027, FR-MDS-026, BR-204 to BR-206, BR-222 | AC-71 |
| T-71 | Short close, receipt reversal and vendor return: short close below the limit applies at once and above it waits for the Finance head. Receipt reversal before use writes opposite movements and voids unassigned assets, and after an assignment returns 409 `RECEIPT_IN_USE`. A rejected quantity creates a vendor return with a debit note reference and no asset or stock. Parallel reverse and assign give one success | Integration | FR-PUR-020 to FR-PUR-023, BR-207 to BR-209 | AC-72 |
| T-72 | Notification inbox and waiting block: filters by unread, type and date, the "Waiting for me" counts equal the real pending items for each role, the banner appears only with `ntf.showBanner`, and a second digest run on the same day creates none | API | FR-NTF-020 to FR-NTF-023, BR-227 | AC-73 |
| T-73 | Server cost: a request with `estimatedUnitCost` 0 in the body is saved with the item model cost. An urgent request above the urgent limit by server value cannot be fulfilled before approval. An IT cost edit writes an audit row | API | FR-REQ-045, BR-192, BR-025, NFR-SEC-39 | AC-76 |
| T-74 | Two-person settings: a change to `approver.financeHead` and a new approval rule stay pending, the old value applies meanwhile, the same person cannot confirm, a different System Admin or Super Admin confirms within 48 hours, the change expires after 48 hours, and with one eligible person the rule is skipped with a note | API | FR-CFG-032, BR-197, NFR-SEC-40 | AC-77 |
| T-75 | Wipe record on return: a laptop return line without a wipe method is refused for IN_STOCK, with CLEAR, PURGE, DESTROY or NOT_APPLICABLE plus who and when it passes, and the asset is not assignable before | API | FR-ASG-023, BR-216 | AC-78 |
| T-76 | Stock corrections: reasons RECEIPT_ERROR, ISSUE_ERROR and THEFT are accepted, a pack size of 12 turns 2 boxes into 24 pieces in the ledger, and EXPIRED or DAMAGED above the limit is refused without an attachment | API | FR-STK-029, BR-085, BR-223, BR-224 | AC-79 |
| T-77 | Ticket windows: auto-close after `ticket.autoCloseDays` once, reopen within `ticket.reopenDays` from RESOLVED and from CLOSED and refused after. A ticket resolved with `recommendRetire` keeps the asset IN_REPAIR and a cancel restores the earlier status otherwise | Integration | FR-MNT-010, FR-MNT-021, FR-MNT-022, BR-118, BR-220, BR-232 | AC-80 |
| T-78 | Operations: the liveness route works with the database stopped, readiness fails with a pending migration, Swagger "Try it out" POST succeeds from the API origin outside production and `/api/docs` returns 404 in production, `asOf` returns 422 outside development, test and demo and for destructive jobs, the status page shows backup age, disk and job runs, and the demo reset needs the typed confirmation and `NODE_ENV=demo` | API | FR-CFG-033, FR-CFG-036 to FR-CFG-038, FR-NTF-013, NFR-SEC-42, NFR-SEC-43, NFR-SEC-45, NFR-BAK-09 | AC-81 |
| T-79 | Super Admin hands-on limits: a Super Admin token gets 403 on assign, issue, receive, count, ticket update, disposal complete and master data writes, and 200 on read, approve, override and the admin change confirm | API | FR-REQ-035, FR-CFG-029, BR-203 | AC-82 |
| T-80 | Audit decorator inventory: every mutating route has `@Audited(action)` with an action in 3.14.1, and each new action of version 1.3 has a feature test that asserts its audit row. The test replaces calling every route with generated payloads | API | FR-AUD-028, FR-AUD-042, NFR-MNT-17, NFR-LOG-10 | AC-83 |
| T-81 | Labels and scan route: a reprint needs a reason and updates `labelPrintedAt` and `labelPrintCount`, "needs label" filters correctly, and `/scan?tag=` without a session redirects to login and returns to the same URL | API | FR-AST-030, FR-AST-031, BR-228, NFR-USA-15 | AC-84 |
| T-82 | Financial year and new reports: a purchase on 30 June and an in-service date of 1 July fall in the right years, the year-end snapshot cannot be edited, and reports R28 to R36 respect scope, cost masking and export audit | API | FR-RPT-014 to FR-RPT-016, BR-221 | AC-85 |

Acceptance criteria not named in the table (AC-10, AC-14, AC-15, AC-27 in full) are covered by the UAT run in 8.2.7 and by the API assertions inside T-16, T-18 and T-10.

#### 8.2.4 Test data

All tests and the demo use the deterministic synthetic seed of section 4.9. It is the only data source because the company has no inventory list.

| Mode | Command | Content | Used for |
| --- | --- | --- | --- |
| small | `pnpm db:seed` (`SEED_MODE=small`) | About 30 employees and 120 assets, 10 sample licenses, 4 purchase requests, 8 in-flight requests | Integration tests and quick local runs (default when `NODE_ENV=test`) |
| full | `pnpm db:seed:full` (`SEED_MODE=full`) | 150 employees, 1,200 assets, 12 in-flight requests, the loan, ticket, purchase, disposal and leaver records of 4.9.12. `SEED_ASSETS=2000` is used for the performance run | Development default, demo, performance tests, UAT |
| none | `SEED_MODE=none` | Reference data only (roles, permissions, settings, categories, default rules, kits). No demo users or passwords. The first administrators come from `pnpm admin:create` | Production (required) |

The seed calls `faker.seed(20261217)`, builds data in a fixed order and derives ids from a fixed namespace, so two runs give the same names, codes and values. Ids and audit timestamps are new on each run. Dates are relative to the run date, and the reset can re-date them (9.1.3). The Figma license is full in both modes (15 of 15 in full, 4 of 4 in small), so a refused seat can be shown. The seed creates records through the services and verifies the audit chain at the end. The seed refuses to create demo passwords when `NODE_ENV=production` (NFR-SEC-20). Tests build their own rows with factory functions and never depend on the seed.

#### 8.2.5 CI gate

One pipeline (GitHub Actions) runs on every pull request. A pull request cannot merge unless every step is green.

| Step | Command | Fails the build when |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | The lockfile is out of date |
| Lint and format | `pnpm lint`, `pnpm format:check` | Any lint or formatting error |
| Type check | `pnpm typecheck` | Any TypeScript error in `api` or `web` |
| Start database | `docker compose -f docker-compose.test.yml up -d db` | The database does not become healthy in 60 seconds |
| Migrate | `pnpm --filter api prisma migrate deploy` | Any migration fails, including the raw SQL migration |
| Unit tests | `pnpm test:unit` | Any failure |
| Integration and API tests | `pnpm test:int` | Any failure |
| OpenAPI types | `pnpm gen:types` then `git diff --exit-code` | The generated types differ from the committed file (NFR-MNT-05) |
| Dependency audit | `pnpm audit --audit-level=high` | A high or critical finding with no documented exception (NFR-SEC-24) |
| Build | `pnpm build` | Either app fails to build |
| Route inventory | `pnpm test:routes` (part of the API tests) | A route has no `@RequirePermission` and is not marked public (NFR-SEC-10), or a mutating route has no `@Audited(action)` decorator with an action from 3.14.1 (FR-AUD-028) |
| Migration drift | `prisma migrate diff` against the migrated database | Any `uq_`, `ix_` or `ck_` object, function or trigger of the integrity migration would be dropped or altered |
| Role script | Run `docker/initdb/00-roles.sql` on a fresh database before `migrate deploy` | The script fails or `ims_app` holds UPDATE or DELETE on an audit table |

Before each release, the team also runs the non-functional checks by hand: the list timing on the full seed (NFR-PERF-01), a 50-user load run (NFR-PERF-05), an axe scan of the demo pages (NFR-ACC-01) and a restore of the latest backup (NFR-BAK-04).

#### 8.2.6 Defect handling

A defect found in testing, UAT or the story rehearsal gets a severity. Blocker (the flow cannot continue) and High (a rule is wrong) are fixed before release. Medium and Low go to the change log. Once Phase 6 starts, only fixes and tests are added.

#### 8.2.7 UAT script outline

User acceptance is run with IT, Admin, HR and one manager, on the full seed, before any go-live. It uses the demo logins of section 4.9.11. Every step is done in the user interface and none depends on a stub or on Swagger. Each step has a pass or fail mark and a note.

| Step | Actor (login) | Action | Expected result | AC |
| --- | --- | --- | --- | --- |
| 1 | it@outfitted.demo | Create an asset with custom fields, print its QR label, scan the tag on the scan page | Tag `OFT-<PREFIX>-<5 digits>` issued, label prints, scan opens the asset | AC-22, AC-32 |
| 2 | hr@outfitted.demo | Add a joiner in a product team | A pre-approved kit request appears with Claude Code and VPS seats | AC-05 |
| 3 | it@outfitted.demo | Fulfil the kit lines and loan a pool laptop to the joiner | Assets ASSIGNED, laptop ON_LOAN with a due date, joiner acknowledges | AC-04 |
| 4 | employee@outfitted.demo | Scan a label and report a fault | Ticket opens, asset IN_REPAIR, warranty end shown to IT | AC-09, AC-10 |
| 5 | it@outfitted.demo | Issue a loaner, resolve and close the ticket | Loaner linked, retire prompt shown when cost is over 50% of book value | AC-11, AC-12 |
| 6 | employee@outfitted.demo | Request a Figma seat in under 1 minute (timed) | Request created, chain shown, line manager notified | AC-01 |
| 7 | lead@outfitted.demo | Approve the request. Then try to approve a second time | First approves, second refused | AC-01 |
| 8 | it@outfitted.demo | Fulfil the approved Figma request by assigning a seat while the license has 15 of 15 seats used | Refused with an offer to start a purchase request | AC-25 |
| 9 | store@outfitted.demo | Issue 5 tea packs when 3 are in stock. Bulk issue to Floor 2 pantry | Refusal, then store drops and pantry rises with the office boy named | AC-13, AC-15 |
| 10 | store@outfitted.demo | Run the low-stock job and start a purchase request from the alert, then submit it | Alert received, request pre-filled and submitted in the purchase screen | AC-14 |
| 11 | store@outfitted.demo | Enter an adjustment of PKR 8,000 | Waits for an ADMIN_STORE holder other than the requester. Approval by admin.head@outfitted.demo applies it | AC-16 |
| 12 | store@outfitted.demo | Submit a PKR 300,000 software purchase | Chain is department head, Finance head and CTO | AC-17 |
| 13 | hr@outfitted.demo | Move an employee into a product team with an effective date, then run the daily job | Desk items stay, kit requests created, manager switched | AC-08 |
| 14 | hr@outfitted.demo | Set a last working day for the leaver | Return request lists every item and seat | AC-06 |
| 15 | it@outfitted.demo | Try to clear the leaver with open lines | Clearance blocked. After returns, seat ticks and both sign-offs it succeeds | AC-07, AC-27 |
| 16 | finance@outfitted.demo | Open depreciation, license spend and unused seat reports | Book value never below salvage. Unused seats listed with cost | AC-24, AC-28 |
| 17 | sysadmin@outfitted.demo | Add a category, a custom field and an approval rule, then use them. Try to change a used field type | New items usable at once. The type change is refused | AC-29, AC-30, AC-32 |
| 18 | employee@outfitted.demo | Open Settings by URL | Access denied. The attempt is in the audit log | AC-31 |
| 19 | ceo@outfitted.demo | Open the Super Admin dashboard, approve a pending step that belongs to the line manager, then override a pending purchase with a reason | Step approved in the CEO's name with the line manager shown as assigned. Override completes the purchase, skipped steps show "Skipped by executive override", the reason is on the history, skipped approvers are notified | AC-43, AC-44 |
| 20 | ceo@outfitted.demo | Raise a request, then try to approve it. Try to change a category in Settings | The step goes to the Finance head, the approve is refused. Settings opens read only and the change is refused | AC-45, AC-47 |
| 21 | ceo@outfitted.demo and sysadmin@outfitted.demo | The CEO proposes a System Admin grant and tries to confirm it, then the System Admin confirms | The CEO's confirm is refused, the System Admin's confirm applies the change. Both are in the audit log | AC-46 |
| 22 | hr@outfitted.demo and a new user | Create a user. Show the one-time temporary password. The new user signs in and tries to open another page | Password shown once, other routes refused with PASSWORD_CHANGE_REQUIRED until a new password is set | AC-48 |
| 23 | hr@outfitted.demo and sysadmin@outfitted.demo | HR tries to create a user with the System Admin role. Then the System Admin unlocks a locked account and opens "my sessions" | HR's role is refused. The unlock is audited and the sessions list shows the devices | AC-49, AC-50 |
| 24 | sysadmin@outfitted.demo | Ask for a password reset of `ceo@outfitted.demo` and of `designer@outfitted.demo` | The CEO reset becomes a pending two-person change with no link. The designer reset shows a link once with a reason | AC-51 |
| 25 | store@outfitted.demo | Submit purchases of PKR 99,999, PKR 500,000 gross and PKR 650,000 with quotes attached | The chains are department head; then department head, Finance head and CEO for both 500,000 and 650,000. A missing quote is refused unless an exception reason is given | AC-52, AC-71 |
| 26 | store@outfitted.demo | Receive part of an order, short-close the rest, reverse a wrong receipt and open a vendor return for rejected goods | Short close needs Finance head approval above the limit. The unused receipt reverses. The vendor return shows the debit note reference | AC-72 |
| 27 | it@outfitted.demo | Transfer a monitor from one employee to another, void a wrong assignment, move an unassigned asset to Floor 3, then bulk move 5 assets | The new holder must acknowledge. The void keeps the row. The history shows each reason | AC-63, AC-64, AC-65 |
| 28 | employee@outfitted.demo, lead@outfitted.demo and finance.head@outfitted.demo | Report a laptop lost and follow the write-off | Line manager decides, then the Finance head, whatever the value. The approval exists from the loss report | AC-53 |
| 29 | it@outfitted.demo | Run the loan job for the overdue Mac, then confirm the loss | At +14 the loan is flagged and IT is told. The asset becomes LOST only after IT confirms | AC-55 |
| 30 | it@outfitted.demo and finance.head@outfitted.demo | Open seat reclaim candidates, send a reclaim notice, and renew a USD license above the approval amount | The seat shows last used and cost. The renewal waits for the Finance head | AC-70 |
| 31 | it@outfitted.demo | Import a users CSV with one bad row, read the error report, fix it and apply | The dry run lists the row and creates nothing. The clean file is applied once and the same file is refused a second time | AC-68, AC-69 |
| 32 | hr@outfitted.demo | Open an asset and the asset report | Cost, book value and depreciation are masked | AC-59 |
| 33 | hr@outfitted.demo | Complete the leaver form for a manager with direct reports | The departure checklist forces each report, department and ticket to be reassigned first | AC-66 |
| 34 | lead@outfitted.demo and it@outfitted.demo | Reject a request with a 9-character reason, then 10. IT cancels a request that is IN_FULFILMENT. The requester tries the same | 9 is refused. IT's cancel releases the reservation. The requester's cancel is refused | AC-54, AC-56 |
| 35 | sysadmin@outfitted.demo | Open the system status page and the health routes, then reset the demo data with the typed confirmation | Backup age, disk and job runs show. The reset restores the seed and the audit chain verifies | AC-62, AC-81 |

The UAT passes when every step passes, the timed request is under 60 seconds for three users, and no Blocker or High defect is open. Every step runs in the user interface. Security cases that need parallel calls or direct database access (T-44 to T-52) are proved in CI, not in UAT.

### 8.3 Traceability matrix

The matrix runs from each business problem of the proposal to the business rules, functional requirements, acceptance criteria, screens and the demo step that shows the result. Demo steps are the seven steps of the demo story.

| Step | Demo step |
| --- | --- |
| 1 | Register assets with tags and QR labels |
| 2 | HR adds a joiner, the product team kit is assigned and a pool laptop is loaned |
| 3 | A fault is reported and repaired |
| 4 | A Claude Code seat is requested and approved |
| 5 | Pantry stock runs low and is reordered |
| 6 | An employee moves teams and a leaver is cleared |
| 7 | Dashboard, book value and license spend |

| Business problem | BR ids | FR ids | AC ids | Screens | Demo step |
| --- | --- | --- | --- | --- | --- |
| No record of what the company owns or where it is | BR-045, BR-046, BR-109 to BR-115, BR-139, BR-141, BR-146, BR-160, BR-211, BR-222, BR-226, BR-228, BR-229 | FR-AST-001 to FR-AST-031, FR-MDS-001 to FR-MDS-026, FR-CFG-001 to FR-CFG-010, FR-ASG-001 to FR-ASG-008 | AC-04, AC-22, AC-29, AC-30, AC-31, AC-32, AC-64, AC-68, AC-69, AC-84 | SCR-15, SCR-16, SCR-17, SCR-18, SCR-19, SCR-20, SCR-57 to SCR-63, SCR-70, SCR-84, SCR-85, SCR-92, SCR-93 | 1 |
| Requests go informally to one IT person | BR-001 to BR-022, BR-023 to BR-028, BR-175 to BR-183, BR-192, BR-196 | FR-REQ-001 to FR-REQ-048, FR-LIC-013, FR-NTF-009 | AC-01, AC-02, AC-03, AC-43, AC-44, AC-45, AC-54, AC-56, AC-57, AC-58, AC-76 | SCR-10, SCR-11, SCR-12, SCR-13, SCR-14, SCR-66, SCR-79 to SCR-81, SCR-97 | 4 |
| No record of who holds what | BR-029 to BR-044, BR-047 to BR-073, BR-096 to BR-108, BR-210, BR-212, BR-214 to BR-219, BR-225 | FR-ASG-009 to FR-ASG-048, FR-AUTH-014 to FR-AUTH-021, FR-AUTH-033 to FR-AUTH-036, FR-LIC-001 to FR-LIC-027 | AC-05, AC-06, AC-07, AC-08, AC-23, AC-25, AC-27, AC-55, AC-63, AC-65, AC-66, AC-67, AC-70, AC-78 | SCR-09, SCR-21 to SCR-34, SCR-83, SCR-86, SCR-91, SCR-94, SCR-95, SCR-103 to SCR-107, SCR-109, SCR-110 | 2, 6 |
| Repairs and faults are not logged | BR-074 to BR-082, BR-116, BR-117, BR-118, BR-220, BR-230, BR-232 | FR-MNT-001 to FR-MNT-022, FR-AST-016, FR-AST-025, FR-AST-026 | AC-09, AC-10, AC-11, AC-12, AC-80 | SCR-43, SCR-44, SCR-45, SCR-46, SCR-19 | 3 |
| Consumables run out without warning | BR-083 to BR-095, BR-213, BR-223, BR-224 | FR-STK-001 to FR-STK-029, FR-NTF-005, FR-PUR-016 | AC-13, AC-14, AC-15, AC-16, AC-65, AC-79 | SCR-35 to SCR-42, SCR-55, SCR-87 | 5 |
| Purchasing process is unknown | BR-019, BR-020, BR-021, BR-204 to BR-209 | FR-PUR-001 to FR-PUR-027, FR-REQ-031 | AC-17, AC-18, AC-19, AC-20, AC-52, AC-71, AC-72 | SCR-47 to SCR-50, SCR-88 to SCR-90, SCR-96 | 5 |
| Asset value is unknown | BR-119 to BR-138, BR-161, BR-193, BR-218, BR-221, BR-233 | FR-AST-009 to FR-AST-011, FR-DSP-001 to FR-DSP-017, FR-RPT-001 to FR-RPT-016, FR-LIC-011, FR-LIC-018, FR-LIC-019 | AC-21, AC-24, AC-26, AC-28, AC-42, AC-53, AC-59, AC-85 | SCR-07, SCR-16g, SCR-51 to SCR-54, SCR-108 | 7 |

Cross-cutting requirements trace as follows.

| Concern | BR ids | FR and NFR ids | AC ids | Screens |
| --- | --- | --- | --- | --- |
| Security and access | BR-143 to BR-145, BR-155, BR-157, BR-194, BR-195, BR-198 to BR-202 | FR-AUTH-001 to FR-AUTH-013, FR-AUTH-021, FR-AUTH-022, FR-AUTH-023 to FR-AUTH-032, NFR-SEC-01 to NFR-SEC-45 | AC-31, AC-46, AC-48 to AC-51, AC-58, AC-74, AC-75, AC-77 | SCR-01 to SCR-03, SCR-64, SCR-65, SCR-71, SCR-72, SCR-74, SCR-82, SCR-98 to SCR-101 |
| Audit and integrity | BR-052, BR-114, BR-144, BR-162 to BR-174, BR-154 | FR-AUD-001 to FR-AUD-042, NFR-LOG-10 to NFR-LOG-22, NFR-SEC-29, NFR-SEC-30, NFR-REL-01 to NFR-REL-24 | AC-22, AC-31, AC-33 to AC-41, AC-43, AC-46, AC-47, AC-60 to AC-62, AC-83 | SCR-56, SCR-75 to SCR-78 |
| Notifications and jobs | BR-011, BR-012, BR-037 to BR-040, BR-063, BR-092, BR-093, BR-104, BR-182, BR-227 | FR-NTF-001 to FR-NTF-025, FR-REQ-041 | AC-14, AC-23, AC-26, AC-43, AC-73 | SCR-55, SCR-73, SCR-97 |
| Configurability | BR-139 to BR-150, BR-197 | FR-CFG-001 to FR-CFG-038, NFR-MNT-10, NFR-MNT-16 | AC-29, AC-30, AC-31, AC-32, AC-47, AC-77 | SCR-57 to SCR-70 |
| Data load and import | BR-226, BR-229 | FR-MDS-020 to FR-MDS-025, FR-AST-024, FR-AUTH-035 | AC-68, AC-69 | SCR-92, SCR-93, SCR-105 |
| Operations and deployment | BR-231 | FR-CFG-033 to FR-CFG-038, NFR-BAK-07, NFR-BAK-09, NFR-SEC-42 to NFR-SEC-45 | AC-62, AC-81 | SCR-01, SCR-102 |
| Privacy and retention | BR-151 to BR-159 | FR-AUTH-017, FR-AUTH-019, FR-AUD-009, NFR-RET-01 to NFR-RET-14 | none | SCR-24, SCR-25 |
| Super Admin (Executive) | BR-002, BR-157, BR-165, BR-175 to BR-191, BR-203 | FR-REQ-035 to FR-REQ-044, FR-AUTH-023 to FR-AUTH-025, FR-CFG-012, FR-CFG-029 to FR-CFG-031, FR-AUD-034 to FR-AUD-036, FR-RPT-013, NFR-SEC-31 | AC-43 to AC-47, AC-82 | SCR-79 to SCR-82, SCR-12, SCR-13, SCR-56 |

BR ids are those of section 7, including the rules of 7.17. BR-117, BR-118 and BR-119 are in the section 7.10 rule list. Every FR of section 3 and every BR of section 7 appears in at least one row above. Screens are the SCR ids of section 5.1.2.

## 9. Delivery and handoff

### 9.1 Delivery scope and build sequence

The system is built in full: every module and screen of sections 3 and 5 is built, including purchasing, disposal, licenses and reports. There is no cut line and no partly built module. The word "demo" means the delivered system loaded with synthetic seed data (4.9). It must still be deployable and must run end to end on that data. MoSCoW priorities (1.5.2) stay in the document only as a build-priority order inside a phase: Must items are built first, then Should, then Could. They do not decide whether an item is built.

The build is a sequence of six phases. No durations are set. A phase starts when the previous phase has met its exit checks, except where the table says that work may run in parallel. The schema grows by additive migrations only after the Phase 2 review, and each migration is reviewed against the raw SQL rules of 9.1.5.

#### 9.1.1 Build sequence and exit checks per phase

| Phase | Work | Exit checks |
| --- | --- | --- |
| 1. Foundation, audit, auth, roles | Repository, Docker Compose database, `docker/initdb/00-roles.sql` (roles `ims_owner`, `ims_app`, `ims_retention` and grants, 9.3), Prisma schema, raw SQL integrity migration (4.6) including the audit tables, trigger and `audit_chain_head`. `PrismaService.runInTx` backed by `nestjs-cls`, then **AuditService and the hash chain before any other service**. Auth (login, refresh, logout, change password, first login, unlock, my sessions), permission guard and cache, scope helper, role editor, protected permissions, two-person admin changes, Settings service, API conventions, error mapping on constraint names, Swagger at `/api/docs`, `GET /api/v1/health` and `/health/ready`, README skeleton (9.1.6), CI pipeline, the seed runner with the reference data (roles, permissions, settings, categories, rules, kits) written through services | Migrations and seed run from scratch with one command as `ims_owner` and the app runs as `ims_app`. Login, refresh and first login work. Every business write in the phase produces a chained audit row and `audit-verify` passes. The audit chain and role tests (T-08, T-27, T-36, T-44, T-45, T-62) pass. Health, Swagger and CI are green |
| 2. Master data, assets, assignments | Departments, locations, categories, custom fields, item models, vendors, attachments, CSV import with dry run for users, vendors, locations, licenses and opening stock, asset register with tags, QR labels, history, move and bulk actions, assignment, transfer, return, void, asset timeline, joiner, leaver and mover flows with leaver reassignment and clearance, employee directory, audit log screens. Seed grows: departments, people, locations, vendors and assets are created through the services | An asset with custom fields is added, assigned, transferred and returned in the UI. A refused permission returns 403 and an out-of-scope record returns 404. The owner reviews the data model and screens. The timeline and audit log show every step |
| 3. Requests, approvals, stock | Request engine, approval chain builder, delegation, escalation, executive decision and override, request cancel rules, fulfilment, consumable stock ledger, issues, bulk issue, counts, adjustments and reversal, reorder alerts. Seed adds in-flight requests and stock history through the services | A request goes from submit to completed with a saved chain. Stock never goes negative. An override and an executive decision work and are audited. The approval and stock tests pass |
| 4. Licenses, maintenance, loans | Software licenses, seats, renewal approval, reclaim, seat revocation on leaver and mover. Fault tickets, loaners, schedules, repair or replace advice. Pool loans, reservations, extension, overdue ladder with the flag and IT confirmation. Seed adds licenses, tickets and loans, including a full license and an overdue loan | A seat is refused when none is free. A loan runs through due, overdue, flag and IT confirmation. A fault ticket sets IN_REPAIR and a loaner is linked |
| 5. Purchasing, disposal, depreciation | Purchase requests, quotes, approval bands (lower bound inclusive, upper bound exclusive), purchase orders, goods receipts, short close and receipt reversal, vendor returns, tax fields. Disposal proposal, approval, wipe record, write-off chain, completion. Depreciation, live book value and cost-field masking. Seed adds in-flight purchases, a disposal and a write-off | A PKR 650,000 purchase and a PKR 500,000 purchase follow the top band chain. A goods receipt creates assets and stock in one transaction. Disposal needs approval and a wipe record where required. Book value is never below salvage value |
| 6. Reports, dashboards, notifications, jobs, hardening | Reports, dashboards, saved views, CSV export with formula-safe cells, notification inbox, all jobs of 5.4 including `audit-purge`, admin status page, demo reset, seed completion in full mode, performance check, accessibility pass, restore test, security tests, user guide and runbook, final README | The definition of done in 9.5 holds for the whole system. The deployment readiness checklist in 9.6 passes. UAT (8.2.7) passes. No Blocker or High defect is open |

The seed is completed in the same phase as the feature it shows. It creates every record through the same services the API uses, so audit rows, chain hashes, history rows and notifications are real. A seed-only entry point lets those services accept an explicit clock so that historical dates (an overdue loan, a past purchase) can be created with the correct `createdAt`. Direct table inserts are not used for business records. Bulk reference data (permissions, settings) may use repository code, and then writes the same audit rows.

#### 9.1.2 Build priority inside a phase

| Class | Content | Rule |
| --- | --- | --- |
| Must | Auth and permissions, audit trail, master data with custom fields, asset register, assign and return, requests with approvals, joiner, leaver and mover, licenses, dashboard, Super Admin override and decision, pool loans, joiner kits, purchasing, disposal, finance reports used by AC-24 and AC-28 | Built first inside its phase |
| Should | Fault tickets, pantry stock and alerts, live book value, audit chain screens, stock counts, kits screen, CSV import | Built after the Must items of the phase |
| Could | Editable roles UI polish, request form builder, QR camera scan, org tree view | Built last inside the phase. Still part of the delivered system where an FR exists |
| Won't | Email delivery by SMTP is built behind `MAIL_DRIVER` but not turned on. Service contracts and AMC, multi-currency, an Urdu interface, Playwright end-to-end tests and frontend unit tests are out of scope (10.1) | Not built |

The FR priority column in section 3 is product priority. It is not a demo class and no item is dropped because of it.

#### 9.1.3 Delivered system, demo data and reset story

The delivered system is deployable. The demo is that system loaded with the synthetic seed of 4.9 (`SEED_MODE=small` or `full`). The seven-step story of 8.3 runs on it end to end, with every step done in the user interface and none through Swagger.

| Item | How |
| --- | --- |
| Demo data reset command | `pnpm db:reset` returns the database to the seed. It runs as `ims_owner` in one transaction: it disables the two audit triggers, empties all tables including `audit_logs`, resets `audit_chain_head` to sequence 0 and the zero hash, re-enables the triggers and then runs the seed through the services. It never uses `TRUNCATE` as `ims_app`. It is refused when `NODE_ENV=production` or `ENABLE_DB_RESET` is not `true` (NFR-BAK-07) |
| Reset on the deployed copy | `POST /api/v1/admin/demo/reset` (System Admin, only when `NODE_ENV=demo`, typed confirmation `RESET DEMO`) and a button in the jobs console run the same procedure. A "re-date" option shifts every seeded date so that due dates, overdue loans and mover dates match the day the reset runs |
| Demo banner and accounts | With `DEMO_MODE=true` a banner says the data is synthetic. SCR-01 shows a demo accounts panel (name, role, one click fills the form). The panel and the shared password exist only when `NODE_ENV=demo`. The API refuses to start with demo passwords when `NODE_ENV=production` (NFR-SEC-20). A deployed demo copy sits behind basic authentication or an IP allowlist |
| Seed idempotence | The seed gives the same names, codes and values on every run. Ids and audit timestamps are new on each run, so the claim "identical data" applies to values only |
| Recording and spare copy | A video of the full story and a second local Docker copy are kept as a convenience, not as a plan B for missing features |

#### 9.1.4 Change control

New asks go into the change log (10.3) with their effect on the build sequence and what they push out. Software licenses, configurability, the Super Admin role and the version 1.3 audit were the first entries.

#### 9.1.5 Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Audit hash chain under concurrency: every writer queues on the single head row, long transactions time out, and a denied or failed-login flood slows everyone | Medium | High | `runInTx` sets `maxWait` and `timeout` to 15 s and the pool to at least 10 connections. Business transactions are short. Denied rows are written after the business transaction ends and repeated denials from one actor are aggregated. T-36 and T-45 run 30 and 100 parallel writes. The app generates `createdAt`, so hashes verify (4.6.11) |
| Approval engine complexity: chains, delegation, escalation (live ESCALATED steps), override and decisions racing each other | High | High | The chain builder is pure code with unit tests first (T-04). Decisions use a stale-step check and a row lock. Race tests T-21 and T-38 run before the engine is used by purchasing and disposal |
| Prisma and raw SQL migrations drift: partial and expression indexes, CHECKs and triggers cannot be modelled in Prisma | Medium | High | One hand-written integrity migration (4.6) sorted after the table migrations. Developers use `prisma migrate dev --create-only` and review the SQL. CI runs `prisma migrate diff` and fails if any `uq_`, `ix_`, `ck_` object or trigger would be dropped. The shadow database uses the same role script as the real one. Writes to partial unique indexes use raw `INSERT ... ON CONFLICT (cols) WHERE predicate DO NOTHING RETURNING`, each with a parallel test |
| Import safety: a bad CSV creates wrong users, approvers or stock | Medium | High | Every import has a dry run that lists errors and the exact rows to be created. Apply is a separate call with the same file hash, runs in one transaction, writes audit rows with actor type IMPORT and can be voided as a batch. Formula injection is removed on export and import. A user import cannot assign admin roles |
| Unique-violation handling: reading after a failed statement aborts the transaction | Medium | Medium | Use `INSERT ... ON CONFLICT DO NOTHING RETURNING` then `SELECT`, or a SAVEPOINT. Map constraint names to API error codes in one helper. Tests T-01 and T-03 check the holder is shown |
| Seed volume and drift with services: services are slower than direct inserts and relative dates go stale | Medium | Medium | Small mode is used in development and tests. Full mode is built once per demo. The re-date option fixes stale dates |
| Privilege escalation through user creation, password reset or scope gaps | Medium | High | Security tests T-46 to T-52 run in CI. The permission matrix test (T-07) covers every route including those added in version 1.3 |
| Scope growth: new asks arrive | High | Medium | Change log (10.3). New items get IDs and tests before they are built |

#### 9.1.6 README, health check and API documentation

| Item | Rule |
| --- | --- |
| README | A skeleton exists from the first commit of Phase 1 and is extended in every phase. It holds prerequisites, run and test commands, the demo account roster with roles, URLs of the web app, `/api/docs` and `/api/v1/health`, the reset command, the environment variable list and the deployment checklist link |
| Health check | `GET /api/v1/health` is liveness (no database). `GET /api/v1/health/ready` checks the database connection, pending migrations and the audit chain head. Both are public. Compose and the reverse proxy use them (NFR-REL-15) |
| API documentation | Swagger UI at `/api/docs` and the JSON at `/api/docs-json`. Cookie authentication is declared with `addCookieAuth` and a login example is included. In `NODE_ENV` development, test and demo the API's own origin is added to the Origin allowlist so that "Try it out" works (its POSTs would otherwise return 403). In production `/api/docs` and `/api/docs-json` are disabled or protected by basic authentication (NFR-SEC-05) |

### 9.2 Repository structure

One repository with two apps and pnpm workspaces. There is no shared build step. The web app gets its API types from the OpenAPI spec.

```text
outfitted-ims/
  package.json                 root scripts (dev, build, lint, test, db:*)
  pnpm-workspace.yaml          packages: api, web
  docker-compose.yml           db, api, web (dev: db only)
  docker-compose.test.yml      db for tests
  .env.example                 names only, no secrets
  .github/workflows/ci.yml     the CI gate of 8.2.5
  README.md                    run, logins, reset, URLs, deployment checklist (9.1.6)
  docker/initdb/00-roles.sql   creates ims_owner, ims_app, ims_retention and grants (9.3, 4.6.13)
  docs/                        SRS, ERD, decision log, runbook, user guides
  api/
    db/
      reset.sql                seed and test reset as ims_owner (4.6.15)
    prisma/
      schema.prisma
      migrations/              generated migrations plus <timestamp>_integrity_constraints/migration.sql (4.6), created last so it sorts after the table migrations
      seed.ts                  deterministic seed (4.9)
    src/
      main.ts                  bootstrap, helmet, CORS, Swagger, global pipes and filter
      config/                  zod env validation
      common/                  guards, decorators, scope helper, errors filter, clock, pagination, audit service
      prisma/                  PrismaService
      storage/                 StorageService, LocalDiskStorage
      mail/                    MailService, LogMailer, SmtpMailer (used when MAIL_DRIVER=smtp)
      modules/                 one folder per business module, see below
    test/                      unit, integration and api tests, factories, ims_test_reset helper
  web/
    app/                       Next.js App Router, see below
    components/                shared data table, forms, dialogs, badges
    lib/                       API client, generated types (`api-types.ts`), permission helper
    messages/en.json           UI text (NFR-LOC-01)
```

#### 9.2.1 Nest modules

One module per business module of section 3, each with controller, service and DTOs. A module never reads another module's tables directly. It calls that module's service (NFR-MNT-03).

| Nest module | Section 3 | Owns entities | Notes |
| --- | --- | --- | --- |
| `auth` | 3.1 AUTH | RefreshToken, PasswordResetToken | Login, refresh, logout, reset, change password, `/auth/me`, rate limits |
| `users` | 3.1 AUTH | User, UserRole, EmployeeEvent, ClearanceLine | Directory, employee events (joiner, leaver, mover), clearance |
| `rbac` | 3.1, 3.3 | Role, Permission, RolePermission | Permission guard, cache, role editor |
| `master-data` | 3.2 MDS | Department, Location, Vendor, ItemModel, Attachment, TagSequence | Tags, archive rules, uploads |
| `config` | 3.3 CFG | Category, CustomFieldDefinition, Kit, KitItem, RequestType, Setting | Custom field validation service used by other modules |
| `assets` | 3.4 AST | Asset, AssetHistory, AssetAudit, AssetAuditScan | Lifecycle service, depreciation, QR labels |
| `assignments` | 3.5 ASG | Assignment, Loan, LoanReservation | Assign, return, pool loans, overdue ladder logic |
| `licenses` | 3.6 LIC | SoftwareLicense, LicenseSeat | Seat lock, renewals |
| `requests` | 3.7 REQ | Request, RequestLine, Comment | Request engine, fulfilment |
| `approvals` | 3.7 REQ | ApprovalRule, ApprovalRuleStep, Approval, Delegation | Chain builder, decide, delegation, escalation |
| `stock` | 3.8 STK | StockLocation, StockLevel, StockMovement, StockAdjustment, StockCount, StockCountLine | Ledger service |
| `maintenance` | 3.9 MNT | MaintenanceTicket, MaintenanceSchedule | Tickets, loaners, schedules |
| `purchasing` | 3.10 PUR | PurchaseRequest, PurchaseRequestLine, PurchaseOrder, PurchaseOrderLine, GoodsReceipt, GoodsReceiptLine | Quotes, bands, PO, receipts, short close, vendor returns |
| `disposals` | 3.11 DSP | Disposal | Proposal, approval, wipe record, write-off, completion |
| `notifications` | 3.12 NTF | Notification | In-app bell and list |
| `jobs` | 3.12 NTF | JobRun | `@nestjs/schedule` jobs of 5.4, manual trigger |
| `reports` | 3.13 RPT | none (read only) | Dashboard, reports, CSV |
| `audit` | 3.14 AUD | AuditLog | AuditService used by every module, audit screen. Built first. Joins the business transaction through `PrismaService.runInTx` (nestjs-cls) |
| `imports` | 3.2 MDS, 3.4 AST | none (writes through the owning services) | CSV dry run and apply for users, vendors, locations, licenses, opening stock and assets |
| `admin` | 3.3 CFG | none | Status page, demo reset (`NODE_ENV=demo` only) |
| `health` | 6.5 | none | `/api/v1/health` (liveness) and `/api/v1/health/ready` |

#### 9.2.2 Next.js route groups

| Route group | Routes (section 5.1.2) | Layout |
| --- | --- | --- |
| `(public)` | `/login`, `/forgot-password`, `/reset-password` | Plain centred card, no sidebar |
| `(app)` | `/dashboard`, `/my/items`, `/my/requests`, `/requests/*`, `/approvals/*`, `/notifications`, `/scan`, `/profile/*` | Sidebar, top bar, content area |
| `(app)/assets` | `/assets`, `/assets/[id]`, `/assets/new`, `/assets/[id]/edit`, `/assets/labels` | Same layout |
| `(app)/people` | `/employees/*`, `/clearances/*`, `/loans/*` | Same layout |
| `(app)/licenses` | `/licenses/*` | Same layout |
| `(app)/stock` | `/stock/*` | Same layout |
| `(app)/tickets` | `/tickets/*`, `/maintenance/schedules` | Same layout |
| `(app)/purchasing` | `/purchases/*`, `/disposals/*` | Same layout |
| `(app)/reports` | `/reports`, `/reports/[slug]` | Same layout |
| `(admin)` | `/audit`, `/settings/*` | Same layout, shown only with the permission |
| `(errors)` | `/403`, `/404` | Plain |

A `middleware.ts` file redirects a user with no session to `/login?next=`. Menu items come from `GET /auth/me` and the navigation map of 5.1.3. The server still checks every call, so hiding a menu is not security.

### 9.3 Environments and configuration

Configuration is read from environment variables and validated at startup with `zod`. The API refuses to start on a missing or invalid value (NFR-MNT-15). `.env.example` holds names and safe sample values only (NFR-SEC-19). Business limits are not environment variables. They are Settings (4.3).

| Variable | App | Required | Example or default | Purpose |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | both | Yes | `development`, `test`, `demo`, `production` | Controls demo passwords, log level, `Secure` cookies |
| `PORT` | api | No | `4000` | API port |
| `WEB_PORT` | web | No | `3000` | Web port |
| `DATABASE_URL` | api | Yes | `postgresql://ims_app:***@db:5432/ims?schema=public` | PostgreSQL connection (application role `ims_app`) |
| `DATABASE_OWNER_URL` | api (migrate step) | Deploy | `postgresql://ims_owner:***@db:5432/ims` | Owner role used only by `prisma migrate deploy` and the reset procedure (4.6.15). Not present on production application servers |
| `DATABASE_RETENTION_URL` | api | Deploy | `postgresql://ims_retention:***@db:5432/ims` | Role used only by the `audit-purge` job and the actor-name anonymisation step |
| `AUDIT_HMAC_KEY` | api | Yes | 32 or more random bytes | Key for the audit row HMAC-SHA-256 (NFR-LOG-19). Held outside the database and never logged |
| `AUDIT_ANCHOR_PATH` | api | Deploy | `file:/audit-head/head.log` | Destination of the daily audit head export (sequence and hash), a place the database administrator cannot write (NFR-LOG-19) |
| `ATTACH_SCAN` | api | No | `off` or `on` | Turns on the optional ClamAV hook for uploads (NFR-SEC-41) |
| `DEMO_MODE` | both | No | `true` in demo | Shows the synthetic data banner and the demo accounts panel. Refused with `NODE_ENV=production` |
| `JWT_SECRET` | api | Yes | 32 or more random bytes | Signs the 15-minute access token |
| `COOKIE_DOMAIN` | api | No | `ims.example.pk` | Domain of the `access_token` and `refresh_token` cookies. Empty means host only |
| `COOKIE_SECURE` | api | No | `true` in production | Adds `Secure` to cookies. Needs HTTPS |
| `CORS_ORIGIN` | api | Yes | `http://localhost:3000` | Comma separated allowlist for CORS and the Origin check (NFR-SEC-05, NFR-SEC-18). Outside production the API's own origin is added so Swagger "Try it out" works |
| `WEB_BASE_URL` | api | Yes | `http://localhost:3000` | Used in QR payloads (`/scan?tag=`) and reset links |
| `NEXT_PUBLIC_API_URL` | web | Yes | `http://localhost:4000/api/v1` | API base the browser calls |
| `API_INTERNAL_URL` | web | No | `http://api:4000/api/v1` | API base for server-side rendering inside Docker |
| `FILE_STORAGE_PATH` | api | Yes | `/data/uploads` | Directory for attachments, outside the web root |
| `MAX_UPLOAD_MB` | api | No | `10` | Upload cap. The documented cap is 10 MB |
| `COMMON_PASSWORDS_FILE` | api | No | `assets/common-passwords.txt` | Common password list bundled with the API (D-04) |
| `MAIL_DRIVER` | api | No | `log` or `smtp` | `log` shows one-time first-login passwords and reset links once on screen to the authorised admin (never for admin-role accounts, never in the production log). `smtp` uses nodemailer |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | api | Only with `smtp` | none | Company mail server, when decided |
| `MAIL_FROM` | api | Only with `smtp` | `ims@example.pk` | Sender address |
| `TZ` | api | Yes | `Asia/Karachi` | Process time zone for jobs and working-day maths. Data stays UTC |
| `SEED_MODE` | api | No | `small`, `full`, `none` | Seed volume (8.2.4). `full` is the default in development and demo, `small` in tests. Production requires `none`. An unset value fails startup in production |
| `SEED_EMPLOYEES`, `SEED_ASSETS` | api | No | `30`, `120` | Override seed volumes (NFR-MNT-12) |
| `ENABLE_DB_RESET` | api | No | `true` in demo, `false` otherwise | Allows `pnpm db:reset` and `POST /admin/demo/reset`. Refused when `NODE_ENV=production` |
| `LOG_LEVEL` | api | No | `info` | `debug` is off in production |
| `TRUST_PROXY` | api | No | `true` behind the reverse proxy | Reads `X-Forwarded-For` for rate limits and audit IP |
| `BACKUP_DIR` | ops | Deploy | `/backups` | Target of the nightly `pg_dump` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | api | Later | none | Optional object storage driver (5.6) |

| Environment | Purpose | Database | Seed | Notes |
| --- | --- | --- | --- | --- |
| local | Development on a laptop | Docker `db` container | full (small for quick runs) | `pnpm dev:api` and `pnpm dev:web` on the host |
| test | CI and local test runs | Docker `db` with database `ims_test` | small for seed tests, otherwise factories | Reset between files through the owner reset path |
| demo | The deployed copy and the local Docker copy | Docker `db` | full | Demo passwords allowed (`NODE_ENV=demo`). Reset command and demo banner enabled. Behind basic authentication or an IP allowlist |
| production | Live use | Managed or Docker PostgreSQL with backups | none (reference data only) | No demo users. HTTPS required. Real approvers set in Settings. No reset, no demo banner, Swagger off or protected |

### 9.4 Local setup and run commands

Prerequisites: Node.js 20 LTS, pnpm 9 or later, Docker with Compose, Git.

```bash
# 1. Install dependencies for both apps
pnpm install

# 2. Create the environment file and edit values if needed
cp .env.example .env

# 3. Start the database only
docker compose up -d db

# 4. Create roles (once, by docker/initdb/00-roles.sql) and apply migrations (includes the raw SQL integrity migration)
pnpm db:migrate            # prisma migrate deploy for api, as ims_owner

# 5. Load data through the services: full for development and demo, small for tests
pnpm db:seed               # SEED_MODE=small: about 30 employees, 120 assets (tests, quick runs)
pnpm db:seed:full          # SEED_MODE=full: 150 employees, 1,200 assets (default for development and demo)

# 6. Run the apps (two terminals)
pnpm dev:api               # http://localhost:4000, Swagger at /api/docs
pnpm dev:web               # http://localhost:3000

# 7. Generate web API types after any API change
pnpm gen:types             # openapi-typescript against /api/docs-json

# 8. Reset to the seed (demo only)
pnpm db:reset              # as ims_owner, one transaction: triggers off, empty all tables, reset audit_chain_head, triggers on, then seed through the services. Needs ENABLE_DB_RESET=true

# 9. First real administrators (production)
pnpm admin:create          # one-time command, prints a temporary password once
```

Test and quality commands:

```bash
pnpm lint && pnpm format:check && pnpm typecheck
pnpm test:unit             # Jest, no database
docker compose -f docker-compose.test.yml up -d db
pnpm test:int              # integration and API tests, real PostgreSQL, migrate deploy first
pnpm test:routes           # every route has a permission guard or is marked public
pnpm test                  # unit plus integration plus API
pnpm build                 # production build of both apps
```

Demo logins are in 4.9.11. All use the password `Demo#2026!` in non-production seeds. Open `http://localhost:3000/login` and sign in as `it@outfitted.demo` to see the asset register, or as `hr@outfitted.demo` to start the joiner flow.

### 9.5 Definition of done for any feature

A feature or requirement is done only when all of these are true.

| # | Check |
| --- | --- |
| 1 | Code follows the Nest module layout of 9.2.1. Each route has `@RequirePermission` with a code from 5.5, or is marked public |
| 2 | Input DTOs use `class-validator` with a whitelist. Custom field values are validated where the entity has them |
| 3 | Every change runs in one transaction with its AuditLog row. Status changes use the shared transition map |
| 4 | Business limits are read from Setting, with no constants in service code |
| 5 | Money is `Decimal(14,2)` with currency. Times are stored in UTC. Display uses Asia/Karachi formats |
| 6 | The endpoint is documented in Swagger with DTOs, error codes and permission. `pnpm gen:types` output is committed |
| 7 | Schema changes after the Phase 2 review are additive and come with a migration. Constraints that Prisma cannot declare are in the raw SQL migration, and writes to partial unique indexes use raw `ON CONFLICT` statements |
| 8 | A test exists for the rule, named with its AC or requirement ID. Rules that cost money or trust have a real-database test |
| 9 | The permission matrix test has rows for the new routes. A record outside the caller's scope returns 404 |
| 10 | The UI shows loading, empty and error states, keyboard use works, status has text, and the page works at the widths required by 5.1.1 |
| 11 | Lint, type check, tests and build are green in CI |
| 12 | The requirement ID, screen ID and any new default are recorded in 8.3 and 10.1. The README or user guide is updated if behaviour a user sees changed |
| 13 | The seed has data that shows the feature, created through the services, and `pnpm db:reset` still works |

#### 9.5.1 Definition of done for the whole system

The system is done only when all of these are true. None of them depends on a stub.

| # | Check |
| --- | --- |
| 1 | Every FR of section 3, every screen of 5.1.2 and every endpoint of 5.2.2 is built and reachable by the roles that hold its permission. No screen shows "Designed" or "Stubbed" |
| 2 | Every acceptance criterion AC-01 to AC-85 of 8.1 passes in a test or in the UAT script, and every test T-01 to T-82 of 8.2.3 passes in CI |
| 3 | The UAT script (8.2.7) passes on the full seed with every step done in the user interface |
| 4 | The audit chain verifies (`audit-verify` passes) after the full seed, after the test suite and after the UAT run. The audit coverage check finds an `@Audited` action for every mutating route |
| 5 | The reconciliation queries of 4.6 return zero rows: stock equals the sum of movements, no asset has two open assignments, no license exceeds its seats |
| 6 | The security tests of 8.2.3 pass: privilege escalation through `POST /users`, password reset of admin accounts, scope checks (IDOR), CSV formula injection, refresh token races, first login and unlock |
| 7 | Performance targets of 6.3 are met on the full seed with `SEED_ASSETS=2000` and 50 concurrent users. The axe scan has no serious violation. A restore of the latest backup is tested |
| 8 | The seed and `pnpm db:reset` work from an empty database as `ims_owner`, and the reset is refused in production |
| 9 | README, runbook, user guides and API documentation are current. `/api/docs` lists every endpoint with permission and error codes |
| 10 | Section 10 is current: decision log, open items, change log and reconciliation counts match the other sections |
| 11 | No Blocker or High defect is open. Medium and Low defects are in the change log |

### 9.6 Deployment outline

**The delivered system is deployable.** Hosting is a decision of the company (10.2), but the project ships ready for it. The same steps apply to a deployed demo copy, with `NODE_ENV=demo` and basic authentication in front.

| Item | Outline |
| --- | --- |
| Hosting | One office server or a small cloud VM with Linux, Docker and Docker Compose. 2 vCPU and 4 GB RAM are enough for the reference load (section 6.3). Hosting is not decided (10.2) |
| Containers | Three: `web` (Next.js), `api` (NestJS), `db` (PostgreSQL 16). Each has `restart: unless-stopped` and a health check. Only the reverse proxy publishes ports |
| Reverse proxy | Caddy or Nginx terminates HTTPS and forwards to `web`. `/api/*` goes to `api`. It sets `X-Forwarded-For` and `X-Forwarded-Proto`. HTTP redirects to HTTPS. `COOKIE_SECURE=true` and `TRUST_PROXY=true` |
| Migrations | A one-off migrate step (a `migrate` container or a release job) runs `prisma migrate deploy` with `DATABASE_OWNER_URL` before `api` starts. The `api` container holds only `DATABASE_URL` and `DATABASE_RETENTION_URL`. Readiness fails while migrations are pending (NFR-REL-15). Migrations are forward-only |
| First start | `SEED_MODE=none` loads roles, permissions, settings, categories, default rules and kits. An initial System Admin and the first Super Admin (the CEO) are created by a one-time command (`pnpm admin:create`, with `--role SUPER_ADMIN` for the CEO), never by a default password |
| Secrets | `JWT_SECRET`, database passwords and SMTP password come from the server environment or a secret store, not from Git |
| Configuration to set | Real approvers (`approver.financeHead`, `approver.cto`, `approver.ceo`, `approver.fallback`), holidays, product team departments, the real subscription list, and the physical audit followed by CSV import |
| Backups | A nightly `pg_dump` at 02:00 PKT plus the attachment folder, kept 30 days, with one monthly copy kept 12 months, on a different disk or host (NFR-BAK-01 to NFR-BAK-05). A restore is tested before go-live and each quarter. The `backup-check` job alerts when the latest dump is older than 26 hours |
| Updates | Pull the new images, run migrations, restart `api` then `web`. Announce planned work 24 hours ahead in an in-app banner and do it outside office hours (NFR-AVL-02) |
| Monitoring | JSON logs on stdout with request ids, `/health` watched by an uptime monitor, alerts to the System Admin on failed jobs and backups |
| Email | Set `MAIL_DRIVER=smtp` and the `SMTP_*` variables when the company provides a mail server. Until then alerts are in the notification inbox only, and first-login passwords are shown once on screen to the authorised HR or admin user |
| Database roles | `docker/initdb/00-roles.sql` creates `ims_owner`, `ims_app` and `ims_retention` and the grants (default privileges for `ims_app`, no UPDATE or DELETE on the audit tables). It runs before the first migration. The shadow database for `prisma migrate dev` uses the same script |
| Go-live checklist | See the deployment readiness checklist below |

#### 9.6.1 Deployment readiness checklist

Each item has an owner and is ticked before go-live and after every major release.

| # | Check | Owner |
| --- | --- | --- |
| 1 | `NODE_ENV=production`, `SEED_MODE=none`, `DEMO_MODE` and `ENABLE_DB_RESET` off. The API refuses to start with demo passwords | System Admin |
| 2 | All variables of 9.3 set, secrets outside Git, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `CORS_ORIGIN` lists only the real web origin | System Admin |
| 3 | Roles `ims_owner`, `ims_app`, `ims_retention` created. `ims_app` cannot UPDATE or DELETE audit rows (T-08) | System Admin |
| 4 | HTTPS works, HTTP redirects, `/api/docs` and `/api/docs-json` are off or behind basic authentication | System Admin |
| 5 | `GET /api/v1/health` and `/health/ready` answer. Compose health checks and the uptime monitor use them | System Admin |
| 6 | First System Admin and first Super Admin created with `pnpm admin:create`, and `mustChangePassword` honoured at first login | System Admin |
| 7 | Real approvers set in Settings. `approver.fallback` is an active user who holds `requests.approve` and the approve code of every subject type (BR-195), seeded as the Finance head | Finance and CEO |
| 8 | Backup job runs, the latest dump is under 26 hours old, a restore was tested, attachment volume is included | System Admin |
| 9 | `audit-verify` passes on the live database. The daily head export goes to a place the database administrator cannot write | System Admin |
| 10 | Real data imported through CSV with dry run, then a physical audit run (AssetAudit) on one floor shows 98% accuracy or better | IT and Admin |
| 11 | UAT passed (8.2.7), role guides and admin runbook handed over, owner trained | Product owner |
| 12 | No demo users, no demo banner, no shared password, no `*.demo` mailbox exists in the production database | System Admin |

## 10. Appendices

### 10.1 Decision log

This log lists every default or policy that the section writers chose where the approved proposal was silent, so that management can confirm or change it. "Configurable" says whether management can change the value in Settings or in data without a developer (Yes) or whether it is fixed in code or by the database (No). Section numbers say where the value is specified.

| # | Decision | Value chosen | Where | Configurable |
| --- | --- | --- | --- | --- |
| 1 | Working days | Monday to Friday, minus holidays in Setting `calendar.holidays` | 1.3, NFR-LOC-06 | Yes |
| 2 | Week start and fiscal year label | Monday. Fiscal year 1 July to 30 June, shown `FY2026-27` | NFR-LOC-06, NFR-LOC-07 | Yes |
| 3 | Password rules | 10 to 128 characters, common-password list, not the email or name, no forced composition | NFR-SEC-02 | No |
| 4 | Login rate limits | 5 per 15 minutes per email and IP pair, 20 per 15 minutes per IP, then 429. Accounts holding admin permissions get an increasing delay instead of a hard lock | NFR-SEC-06 | Yes |
| 5 | Account lockout | 10 failed logins in 30 minutes lock the account for 15 minutes. A holder of `users.manage` can unlock (`POST /users/{id}/unlock`, row 104) | NFR-SEC-07 | Yes |
| 6 | Password reset link | Single use, 30 minutes, 3 requests per hour per email and 10 per hour per IP | NFR-SEC-09 | Yes |
| 7 | Idle session timeout | 30 minutes | NFR-SEC-27 | Yes |
| 8 | General API rate limit | 300 requests per minute per user | 5.2.1 | Yes |
| 9 | Upload types and size | PDF, PNG, JPEG and WEBP, up to 10 MB, checked by content. CSV and XLSX are not accepted as attachments. Stored under a random name | NFR-SEC-15, NFR-SEC-38 | No |
| 10 | Approver position storage | Settings `approver.financeHead`, `approver.cto`, `approver.ceo`, `approver.fallback` as user ids | 2.7, 4.3 | Yes |
| 11 | Duplicate approver in a chain | Only the first step stays, later ones SKIPPED | BR-007 | No |
| 12 | Delegation | One active window per delegator, up to 90 days, delegate cannot approve own or non-approvable requests | BR-008, BR-009 | Yes |
| 13 | Rejection reason length | At least 10 characters (changed from 5 in version 1.3, row 95) | BR-016 | Yes |
| 14 | Escalation behaviour | The step stays live. The original approver and the escalation target can decide until one of them does (row 98) | BR-012 | No |
| 15 | Joiner kit approval | Kit is pre-approved (APPROVED at creation with a system approval row) | BR-018 | Yes (per kit) |
| 16 | Boundary of purchase bands | Exactly 100,000 falls in the middle band and exactly 500,000 in the top band (lower bound inclusive, upper exclusive, row 93) | BR-019 | Yes |
| 17 | Urgent misuse flag | More than 3 urgent requests in 30 days highlights the requester | BR-028 | Yes |
| 18 | Loan eligibility | Only categories flagged `isLoanPoolEligible`. One active loan per person | BR-029, BR-035 | Yes |
| 19 | Extension rules | One extension of 5 working days, refused if another person is queued | BR-031 | Yes |
| 20 | Reservation hold | A returned asset is held 2 working days for the first in the queue, then offered to the next | BR-033, BR-034 | Yes |
| 21 | Borrower with overdue loan | Cannot start a new loan or reservation | BR-036 | No |
| 22 | Wipe before reuse | Laptops and PCs are wiped and re-imaged before returning to stock. IT ticks it | BR-043, BR-051 | Yes (per category) |
| 23 | Acknowledgement reminder | Reminder after 2 working days without acknowledgement | BR-044, BR-048 | Yes |
| 24 | Open repair at clearance | An asset in repair that the company holds counts as closed | BR-057 | Yes |
| 25 | Clearance sign-off | Both IT and Admin sign. HR sees the status only | BR-058 | Yes |
| 26 | Leaver login | Stays active to the end of the last working day, deactivated at 00:00 PKT next day | BR-061 | Yes |
| 27 | Clearance alerts | To HR, IT and Admin 5 working days before the last working day, then daily on the last 2 days | BR-063 | Yes |
| 28 | Desk-bound items | Desk, chair, monitors and tower stay with the desk in a mover event. Flag on category | BR-067 | Yes |
| 29 | Mover costs | License costs move to the new department on the effective date, never backdated | BR-071 | No |
| 30 | Late loss report | A report later than 24 hours is accepted but flagged late | BR-074 | Yes |
| 31 | Write-off approval | Line manager then Finance head for any value (changed in version 1.3, row 94) | BR-076 | Yes |
| 32 | HR review of losses | Two losses in 12 months or negligence goes to HR | BR-078 | Yes |
| 33 | Stock adjustment approver | Any ADMIN_STORE holder other than the requester (seeded as step ROLE ADMIN_STORE). A custom role can narrow it. There is no "Admin manager" flag | BR-086, 4.9.10 | Yes |
| 34 | Stock count | Monthly per stock location. Frozen snapshot, movements during the count are listed | BR-087, BR-088 | Yes |
| 35 | Low-stock alert repeat | Once on crossing the reorder point, then daily while low | BR-093 | Yes |
| 36 | Expiry listing | Expiring stock listed 30 days before expiry | BR-094 | Yes |
| 37 | Seat uniqueness | One seat per user per license, except SERVER and PER_ACCOUNT | BR-097 | Yes (per license) |
| 38 | USD licenses | Exchange rate stored per license, default 280 PKR per USD | BR-106, 4.3 | Yes |
| 39 | Renewal alerts | 30 and 7 days before renewal, to the owner | BR-104 | Yes |
| 40 | Renewal approval | Finance approves a renewal when annual cost is over PKR 500,000 | FR-LIC-016 | Yes |
| 41 | Asset threshold | PKR 10,000 or has a serial. The category kind decides in the end | BR-109, BR-110 | Yes |
| 42 | Tag format | `OFT-<PREFIX>-<5 digits>`, prefix 2 to 6 letters or digits, never reused | BR-111 | Yes |
| 43 | Duplicate serial | Refused with 409 and the existing tag shown | BR-112 | No |
| 44 | Depreciation convention | Month of in-service counts as month 1 only if the date is on or before the 15th | BR-120 | Yes |
| 45 | Salvage value | Default 0 percent, configurable per category and per asset | BR-123 | Yes |
| 46 | Depreciation stops | At LOST, RETIRED and DISPOSED. Continues in repair. None while ORDERED | BR-124 | No |
| 47 | Cost edit lock | Purchase cost and in-service date locked after 1 full month of depreciation, except by Finance with a reason | BR-126 | Yes |
| 48 | Data wipe | Required for data-bearing categories (PCs, laptops, phones, servers, drives) | BR-130 | Yes (category flag) |
| 49 | Lost data-bearing device | Written off with wipe NOT_APPLICABLE, flagged "data at risk" and reported to the CTO | BR-132 | Yes |
| 50 | Disposal proposal and rejection | A proposal leaves the asset status as it is and sets `disposalPending`. Approval moves it to RETIRED. Rejection clears the flag. No reverse transition exists | BR-137, BR-161 | No |
| 51 | Roles | Eight seeded roles (Super Admin (Executive) added in version 1.2), editable, not deletable | BR-145, BR-175 | Yes |
| 52 | Location tree depth | At most 6 levels | BR-147 | No |
| 53 | Setting validation | Thresholds not negative, percentages 0 to 100, days 0 to 365 | BR-149 | No |
| 54 | Leaver anonymisation | After 3 years, monthly job, irreversible, audit logged | BR-152, 5.4 | Yes |
| 55 | Audit log retention | 7 years, then the `audit-purge` job (role `ims_retention`) may remove older rows only after writing an anchor. Rows are never edited | BR-154 | Yes |
| 56 | Notification retention | Read ones deleted after 180 days, unread after 365 days | NFR-RET-09, 4.8 | Yes |
| 57 | Job run retention | 12 months | 4.8 | Yes |
| 58 | Stock count status | OPEN, SUBMITTED, APPLIED, CANCELLED | 4.4 | No |
| 59 | Report export size | Up to 50,000 rows, UTF-8 with BOM, formula-safe cells | FR-RPT-004, NFR-LOC-10 | Yes |
| 60 | Saved report views | Stored in the browser in version 1 | FR-RPT-008 | No |
| 61 | Approval job frequency | Daily at 09:00 on working days (not hourly) | 5.4 | No |
| 62 | Backups | Nightly 02:00 PKT, 30 days, monthly copy 12 months, RPO 24 hours, RTO 4 hours | NFR-BAK-01, NFR-BAK-02 | Yes |
| 63 | Availability | 99% of office hours (09:00 to 19:00 PKT, Monday to Friday) | NFR-AVL-01 | No |
| 64 | Performance targets | Lists under 1 second at 2,000 assets, dashboard under 2 seconds, 50 concurrent users | 6.3 | No |
| 65 | Browsers | Latest 2 versions of Chrome, Edge, Firefox and Safari | 2.4 | No |
| 66 | Idempotency keys | Kept 24 hours in memory, single API instance | 5.2.1 | No |
| 67 | Mail driver | `log` by default, SMTP when the company provides a mail server. Email is off by default and the in-app inbox carries all alerts | 5.6, BR-227 | Yes |
| 68 | Permission catalogue | 53 codes (49 plus 4 in version 1.2), fixed in code, held by roles as data | 5.5 | Roles Yes, codes No |
| 69 | Office boy | Not a system user. Named as recipient on bulk issue | 2.3, BR-089 | No |
| 70 | Purchase order price tolerance | A PO total above the approved total by more than 5 percent goes back for approval | FR-PUR-008 | Yes |
| 71 | Two-person rule for System Admin and Super Admin role changes | A grant or removal of SYSTEM_ADMIN or SUPER_ADMIN needs a different active Super Admin or System Admin to confirm within 48 hours. Skipped, with a note in the row, when fewer than two eligible people are active (extended in version 1.2) | FR-AUD-026, BR-165, BR-186 | Yes (on or off, Setting `security.twoPersonAdminChange`) |
| 72 | Reasons for sensitive actions | Mandatory, 10 to 1,000 characters, for the actions marked Y in 3.14.1 | FR-AUD-013, BR-162, BR-163 | Yes (minimum length) |
| 73 | Audit chain lock | A single-row `audit_chain_head` locked with `SELECT ... FOR UPDATE`, not an advisory lock, taken as late as possible in the transaction. Audit writes are serialised, which is acceptable for 200 users because denied rows are aggregated and written after rollback (row 101) | 4.6.11 | No |
| 74 | Audit clock and display | Application clock in UTC with millisecond precision, passed in the INSERT (changed from the database clock in version 1.3, row 101), shown in Asia/Karachi, never a client time | FR-AUD-022 | No |
| 75 | Denied attempts are logged | Refused business attempts are written as `*.denied` rows in their own transaction after the business transaction has ended, and repeated rows from one actor in a minute are aggregated | FR-AUD-017 | No |
| 76 | Sensitive reads are logged | Cost and finance reports, audit views, personal profile views and every CSV export | FR-AUD-018, BR-170 | No |
| 77 | Finance reads audit for financial entities | New code `audit.read.financial`, read only, no export. `audit.export` is held by System Admin and, from version 1.2, Super Admin | 5.5 | Yes (role data) |
| 78 | Audit verification time | Daily at 03:00 Asia/Karachi. A break is critical and stays on screen until explained within 1 working day | FR-AUD-021, BR-174 | Yes (rule days) |
| 79 | Purge anchor | Before the 7-year purge, the last purged row is saved as an anchor so the chain still verifies | 4.6.11 | No |
| 80 | Disposal pending flag | A proposal keeps the asset status and sets `disposalPending`. Approval moves the asset to RETIRED. Rejection only clears the flag. Decided by the owner on 2026-12-17 | FR-DSP-002, FR-DSP-011, BR-137, BR-161 | No |
| 81 | Audit actor types | USER, SYSTEM_JOB and IMPORT. Jobs and imports have no user id and no login | FR-AUD-015, BR-166 | No |
| 82 | Super Admin (Executive) role | New system role SUPER_ADMIN held by the CEO at the top of the operational hierarchy. Sees everything, approves anything, manages people. Owner approved on 2026-12-17 | 2.3, BR-175 to BR-191 | Role data yes, protected permissions no |
| 83 | How an executive override is recorded | The current and later PENDING steps become SKIPPED_BY_OVERRIDE and one new APPROVED row carries the Super Admin's name and reason. Skipped approvers are never shown as having approved. A skipped step held by the Super Admin is approved in their own name | BR-179 to BR-181, 4.5.3 | No |
| 84 | Override reason length | 10 to 1,000 characters, the same rule as every other mandatory reason (BR-163), including rejections since version 1.3 (row 95) | BR-180 | Yes (minimum length, Setting `audit.reasonMinLength`) |
| 85 | Override and approve endpoint shape | `POST /approvals/{id}/override` on the current step, like approve and reject, so the same stale-step check applies. Requirement IDs continue the REQ module as FR-REQ-035 to FR-REQ-044, because APR is not a module prefix in the conventions | 5.2, 3.7 | No |
| 86 | Super Admin and technical settings | Technical configuration (categories, custom fields, job schedules, notification config, integrations, role permission sets) stays with System Admin. Super Admin gets `settings.read` and sees it without changing it | BR-189 | Yes (role data) |
| 87 | Approval rules and purchase limits | System Admin edits them, Super Admin can view them, and every change is audited with before and after values. Version 1.3 adds a two-person confirmation for changes to `approver.*` Settings and approval rules (row 113) | BR-189, BR-144 | Yes |
| 88 | Protected permissions | `approvals.override`, `approvals.decide.any` and `superadmin.manage` can be held only by SUPER_ADMIN. The role editor refuses to give them to any other role and to remove them from the last holder, the same pattern as `settings.manage` on SYSTEM_ADMIN | BR-176, FR-CFG-029 | No |
| 89 | CEO as requester | The step that would fall to the CEO goes to the Finance head, then to the fallback approver (which the board can set to a board-designated approver). The CEO can never approve or override their own item. This follows the existing fallback handling of BR-002 and BR-003 | BR-183 | Yes (names in Settings) |
| 90 | Last Super Admin and self-assignment | There is always at least one active Super Admin, and nobody can grant SUPER_ADMIN or SYSTEM_ADMIN to themselves. The CEO can propose or confirm an admin change, never both | BR-186 to BR-188 | No |
| 91 | Super Admin permission set | 24 codes: all read codes, approval codes, people management, `settings.read`, the audit codes and the three protected codes. No `settings.manage`, `roles.manage` or `jobs.run`. System Admin keeps every code except the three protected ones | 5.5 rule 11 | Yes (role data, within BR-176) |
| 92 | Delivery approach | There is no fixed timeline and no demo cut. Every module and screen is built, in six ordered phases with no durations (9.1.1). MoSCoW is only a build-priority order. "Demo" means the delivered system loaded with synthetic seed data. Owner decision of 2026-12-17 | 1.2.3, 9.1 | No |
| 93 | Purchase band boundary | Bands are lower bound inclusive and upper bound exclusive on the gross total. Under PKR 100,000 department head. From 100,000 to under 500,000 department head then Finance head. From 500,000 up, department head, Finance head then CEO. Exactly 500,000 goes to the top band. Replaces row 16 | BR-019, BR-204, FR-PUR-003, FR-CFG-019, 4.9.10 | Yes |
| 94 | Loss and disposal approval | One definition. Write-off of a lost asset: line manager then Finance head for any value, approval created at the loss report. Disposal (retire, sell, scrap): Finance head, approval created at the disposal proposal. A WRITE_OFF disposal links the loss approval. The Setting `loss.financeApprovalBookValue` is dropped. Replaces row 31 | BR-021, BR-076, BR-129, BR-233, FR-DSP-004, FR-DSP-017, 4.5.1, 4.5.8 | No |
| 95 | Rejection reason length | At least 10 characters everywhere (Setting `approval.rejectMinChars`, default 10). Replaces row 13 | BR-016, BR-162, BR-163, FR-REQ-014, FR-AUD-013 | Yes |
| 96 | Overdue pool loan at 14 days | The daily job only flags the loan and notifies IT. The asset becomes LOST only after IT confirms. The ladder counts working days | BR-037 to BR-040, FR-ASG-017, FR-ASG-019, 4.5.1, 4.5.4 | No |
| 97 | Cancel while IN_FULFILMENT | The fulfiller (IT or Admin Store) can cancel with a reason, which releases reservations. The requester cannot cancel at that stage | BR-015, FR-REQ-005, 4.5.2 | No |
| 98 | ESCALATED is not final | An escalated step stays live. The original approver and the escalation target can decide it, and the first decision supersedes the other. Replaces row 14 | BR-012, FR-REQ-020, 4.5.3 | No |
| 99 | System Admin permissions and fallback approver | SYSTEM_ADMIN holds 50 of 53 codes (all except the three protected codes), in the catalogue, rule 9, seed, T-43 and the navigation map. The fallback approver must hold `requests.approve` and the approve code of every subject type, and is seeded as the Finance head, not the System Admin | BR-194, BR-195, 5.5, 4.9.10 | Yes (role data) |
| 100 | Cost visibility | Cost, salvage, book value, depreciation and invoice files need `assets.cost.read`. HR and others with only `assets.read` see them masked | BR-193, FR-AST-011, SCR-16a, SCR-16g | Yes (role data) |
| 101 | Audit hash and database roles | `createdAt` is generated by the application (UTC, milliseconds) and passed in the INSERT. The row hash is an HMAC over the exact stored values. The trigger only verifies `prevHash` and the sequence. Roles `ims_owner`, `ims_app` and `ims_retention` are created by a script with grants. An `audit-purge` job runs under `ims_retention` after an anchor. The seed and test reset runs as `ims_owner` with the triggers disabled in one transaction, resets `audit_chain_head` and is forbidden in production. Supersedes the database clock of row 74 | NFR-LOG-12, NFR-LOG-19, NFR-SEC-44, NFR-BAK-07, FR-CFG-034, FR-CFG-035, 4.6.11, 5.4 | No |
| 102 | Unique-violation handling | No read after a failed statement in the same transaction. Use `INSERT ... ON CONFLICT DO NOTHING RETURNING` then `SELECT`, or a SAVEPOINT. Errors map by constraint name to API error codes, not by custom SQLSTATE | NFR-REL-20, NFR-REL-21, FR-AUD-040, 4.6 | No |
| 103 | User creation and admin password reset | `roleIds` on `POST /users` only for roles the caller may grant. SYSTEM_ADMIN and SUPER_ADMIN are never set there and use the two-person change. A password reset for an account holding either role is two-person too. With `MAIL_DRIVER=log` the reset link is shown once on screen to the authorised admin, never for admin-role accounts and never in a production log | BR-198, BR-199, FR-AUTH-026, FR-AUTH-029, NFR-SEC-33, NFR-SEC-35 | No |
| 104 | First login, unlock and sessions | New users get a generated one-time temporary password (72 hours) and must change it before any other action. `POST /users/{id}/unlock` needs `users.manage`. Users see their sessions and can sign out the others. Admins can revoke all sessions of a user | BR-200 to BR-202, FR-AUTH-027 to FR-AUTH-031, NFR-SEC-32, NFR-SEC-36 | Yes (temporary password hours) |
| 105 | Handling of the remaining audit findings | The three audit files (completeness C-01 to C-35, consistency K-01 to K-38, risk R-01 to R-40, 113 findings) are applied High, then Medium, then Low, unless a binding decision or an earlier owner decision conflicts. Features they need get real requirements, tests and screens | 10.3 version 1.3 | No |
| 106 | Super Admin stays view and decide only | The CEO holds no hands-on operational action: no assigning, issuing, receiving, counting, repairing, completing disposals or editing master data. Approval, override and people management remain | BR-203, BR-189, FR-CFG-029 | No |
| 107 | Service contracts and AMC are excluded | The owner said earlier there are no repair service contracts. No contract entity and no contract alert are built. The finding C-13 is recorded as an explicit exclusion and can be reopened by the owner | BR-230, 1.2.2 | No |
| 108 | Currency and language | PKR only. USD appears only as a license price with a stored rate. There is no Urdu interface. UI text stays in `messages/en.json`, and label PDFs embed a Unicode font that includes Urdu names | BR-231, NFR-LOC-11 to NFR-LOC-13, 1.2.2 | No |
| 109 | New features from the audit | Transfers, location moves, void assignment, reverse stock movement, leaver reassignment, employment type and contract end, CSV import for users, vendors, locations, licenses and opening stock, seat last-used and reclaim, quotes, withholding tax, vendor returns, short close, receipt reversal, notification inbox with a "Waiting for me" block, admin status page and demo reset are built as normal requirements (FR, BR, AC-48 to AC-85, T-44 to T-82) | BR-192 to BR-233, FR ranges in 10.3 | No |
| 110 | Priority means build order | The Must, Should and Could classes of section 3 decide the order of work inside a phase, not whether an item is built. Playwright end-to-end tests and frontend unit tests are not built in version 1 | 9.1.2, 8.2.2 | No |
| 111 | Purchase tax basis | Approval bands and limits compare the gross total (net plus sales tax). Withholding tax is a payment detail and does not change the band | BR-204, BR-205, FR-PUR-024, FR-PUR-025 | Yes |
| 112 | New policy defaults added in version 1.3 | Quotes needed above PKR 100,000 (up to 3). Short close needs Finance head approval above PKR 50,000 (`purchase.shortCloseApprovalAmount`). Temporary password valid 72 hours. Assignment void window 24 hours. Seat reclaim after 60 days unused. Ticket auto-close 3 days and reopen 7 days. Contract alert 14 days before end. Refresh grace 10 seconds. All are Settings and open for owner confirmation (10.2) | BR-206, BR-207, BR-200, BR-212, BR-217, BR-220, BR-215, NFR-SEC-37 | Yes |
| 113 | Two-person confirmation for approver settings | A change to `approver.*` Settings or to an approval rule needs a different System Admin or Super Admin to confirm within 48 hours, using the PendingAdminChange flow. This replaces the "no extra confirmation" choice of row 87 | BR-197, FR-CFG-032, NFR-SEC-40 | Yes (on or off) |
| 114 | Audit tamper limits stated plainly | Verification detects a changed, removed or inserted row by anyone without the signing key, and a rewind of the newest rows when compared with the daily head export. It does not prove anything against a person who holds both the database and the key | NFR-LOG-20, A-23, FR-AUD-037 | No |
| 115 | Offline scanning | Out of scope. Physical audit scans and every other action need a connection; there is no offline queue (section 1.2.2, A-20) | None | No |

### 10.2 Open items

These items could not be settled in discovery. None blocks the build, because each is a setting, a piece of data to load or a step before go-live.

| # | Open item | Owner | Needed by | Effect until settled |
| --- | --- | --- | --- | --- |
| 1 | Full list of software subscriptions and seats per tool. Known: Claude Code and VPS plans for product teams. Sample list in the demo: Jira, Stripe, Slack | IT and Finance | Before go-live | The seed uses the sample list. Kits and licenses are edited in Settings or loaded by CSV import |
| 2 | Hosting: where the system runs, and who owns the server | Management and IT | Before go-live | The system runs locally and on a demo copy behind basic authentication |
| 3 | Company mail server for email alerts | IT | When email is wanted | In-app inbox only. `MAIL_DRIVER=log`. First-login passwords are shown once on screen |
| 4 | Real names for the approver positions: Finance head, CTO, CEO and the fallback approver (who must hold the approve codes of every subject, BR-195) | Management | Before go-live | Seeded demo users hold the positions |
| 5 | Confirmation of the purchase approval limits (PKR 100,000 and 500,000) and the urgent limit (PKR 50,000) | Finance and CEO | Before go-live | Defaults apply, with exactly 500,000 in the top band. Editable in Settings |
| 6 | Real department list, product team flags, and the default kit per department | HR and CTO | Before go-live | Seed has sample departments |
| 7 | Company holiday calendar | HR | Before go-live | Weekends only are non-working days |
| 8 | Which categories are shared pool, desk-bound or data-bearing beyond the defaults | IT and Admin | Before go-live | Defaults of 4.9.4 apply |
| 9 | Physical audit and CSV import of the real inventory | IT and Admin | Go-live | CSV import with dry run is built. The real files must be prepared and checked by the owners |
| 10 | Who approves stock adjustments (a custom role can narrow the default of any ADMIN_STORE holder other than the requester) | Admin head | Before go-live | Any ADMIN_STORE holder other than the requester can approve |
| 11 | Printer and label stock for QR labels (A4 sheet or roll) | Admin | Go-live | Browser print to A4 |
| 12 | Whether leased items, a second office or SSO will be needed later | Management | Version 2 | Out of scope for version 1 (1.2.2) |
| 13 | Name of a board-designated approver for requests raised by the CEO, and whether a second Super Admin (a deputy) is wanted | Management and the CEO | Before go-live | The Finance head decides CEO requests, then the fallback approver. One Super Admin only |
| 14 | Confirm the version 1.3 defaults: quotes needed above PKR 100,000, short close approval above PKR 50,000, temporary password 72 hours, void window 24 hours, seat reclaim after 60 days, ticket auto-close 3 days and reopen 7 days, contract alert 14 days | Finance, IT and HR | Before go-live | Defaults apply (decision log row 112). All are Settings |
| 15 | Destination of the daily audit head export (a log shipper, the Super Admin mailbox or an append-only file on a different host) and who keeps the `AUDIT_HMAC_KEY` | CTO and System Admin | Before go-live | The head is exported to an append-only file and emailed to the Super Admin when mail is on |
| 16 | Whether service contracts and AMC should be reopened. The owner excluded them (row 107) | Management | Version 2 | Not built. No contract entity |
| 17 | Tax rules to confirm with Finance: withholding tax rates per vendor type and whether approval bands should use net instead of gross | Finance | Before go-live | Gross total is compared and withholding tax is recorded only (row 111) |

### 10.3 Change log of this SRS

| Version | Date | Author | Change |
| --- | --- | --- | --- |
| 1.0 | 2026-12-17 | SRS team | First complete issue. Sections 1 to 10 assembled from the approved proposal of 17 Dec 2026. Names, permission codes, entities and defaults reconciled across sections (see 10.4). Acceptance criteria renamed AC-01 to AC-32. Verification, delivery and appendices added |
| 1.1 | 2026-12-17 | SRS team | Disposal no longer moves the asset when proposed (flag `disposalPending`, BR-161, FR-DSP-014 to FR-DSP-016, error DISPOSAL_PENDING). Audit trail strengthened: FR-AUD-013 to FR-AUD-033, event catalogue 3.14.1, AuditLog fields and hash chain (4.6.11), PendingAdminChange, SCR-75 to SCR-78, audit-verify job, AUDIT_CHAIN_BROKEN, audit.read.financial and audit.export, NFR-LOG-10 to NFR-LOG-18, BR-162 to BR-174, AC-33 to AC-42, T-26 to T-36 |
| 1.2 | 2026-12-17 | SRS team | Super Admin (Executive) role added, held by the CEO (owner-approved). Eight roles instead of seven. New permission codes `approvals.decide.any`, `approvals.override`, `superadmin.manage` and `settings.read` (49 to 53 codes). Executive override and approve-at-any-step: FR-REQ-035 to FR-REQ-044, endpoint `POST /approvals/{id}/override`, ApprovalStatus value SKIPPED_BY_OVERRIDE, Approval fields `isExecutiveDecision`, `isOverride`, `overriddenById`, `overrideApprovalId`, `overrideReason`, and `overriddenById`, `overrideReason`, `overriddenAt` on Request. Role management: FR-AUTH-023 to FR-AUTH-025, FR-AUD-026 extended to SUPER_ADMIN, `PendingAdminChange.roleCode`, `POST /admin-changes`. Protected permissions and read-only settings: FR-CFG-029 to FR-CFG-031. Audit: FR-AUD-034 to FR-AUD-036, events `approval.override`, `approval.approve.executive`, `superadmin.role.grant`, `superadmin.role.revoke` and denied events. Reports: FR-RPT-013, R27. Notification APPROVAL_OVERRIDDEN. Screens SCR-79 to SCR-82. NFR-SEC-31. BR-175 to BR-191 (7.16), BR-002, BR-157 and BR-165 amended. Seed: SUPER_ADMIN role, CEO user, sample override. AC-43 to AC-47, T-37 to T-43, UAT steps 19 to 21, decisions 82 to 91, open item 13 |
| 1.3 | 2026-12-17 | SRS team | Full audit applied: 113 findings (35 completeness C-01 to C-35, 38 consistency K-01 to K-38, 40 risk R-01 to R-40) and the 14 binding decisions of the owner (decision log rows 92 to 115). **Delivery:** the 7-day timeline, the demo cut line, the Built, Stubbed and Designed split, the day plan and the demo fallback are removed. Every module and screen is built, in six phases with no durations (9.1). MoSCoW is a build order only. "Demo" means the delivered system with synthetic seed data, with a reset command and a re-date option. **Rules fixed:** purchase band boundary (500,000 in the top band), one write-off and disposal chain, rejection reason 10 characters, loan flag at 14 working days with IT confirming the loss, cancel in IN_FULFILMENT, live ESCALATED steps, System Admin 50 codes, fallback approver seeded as the Finance head, cost fields behind `assets.cost.read`, leaver reassignment, Admin manager flag dropped. **Audit and security:** application-generated `createdAt`, HMAC row hash and daily head export, database roles script, reset path that never truncates `audit_logs`, `audit-purge` job, unique-violation handling by constraint name, `POST /users` role limits, two-person admin password reset, first login with a temporary password, unlock, my sessions, refresh grace of 10 seconds, scope reads for approvers, two-person approver settings, Swagger and `asOf` gating, formula-safe exports as POST. **New features with full requirements:** transfers, moves and bulk moves, void assignment, reverse stock movement, vendor returns, short close, receipt reversal, quotes, tax and withholding, employment type and contract end, CSV import for users, vendors, locations, licenses and opening stock, seat last-used and reclaim, license renewal approval, notification inbox with "Waiting for me", admin status page, demo mode and reset. New IDs: FR +75 (432 in total), BR-192 to BR-233 (233), 28 screens SCR-83 to SCR-110 (110), 58 endpoints (278), 16 notification types (52), 8 jobs (26), 8 entities (64), 19 Settings (72), 62 enums, NFR (187), AC-48 to AC-85 (85), T-44 to T-82 (82), decisions 92 to 115 (115). **Judgement calls:** the fallback approver holds `requests.approve` and the subject approve codes because the catalogue has no separate decide code; the write-off approval is created at the loss report and a WRITE_OFF disposal links it; the `audit-purge` job exists (decision 10 over K-25); the refresh cookie path is `/api/v1/auth`; short-close of a PO is a separate approval subject; the defaults of quotes, short close, temporary password, void window, reclaim and ticket windows are proposals (open item 14). **Explicit exclusions:** service contracts and AMC (BR-230), multi-currency (BR-231), an Urdu interface, Playwright and frontend unit tests. The CEO stays view and decide only (BR-203). Count mismatches K-16 to K-30 corrected in 10.3 and 10.4.1 |

Change requests after version 1.0 are logged here with their cost in hours and what they push out (9.1.4). IDs are never reused. A removed requirement keeps its ID and is marked withdrawn.

### 10.4 Reconciliation notes

The four section drafts were written separately. This list records every change made to make them agree. Sections 10.4.1 to 10.4.3 describe versions 1.0 to 1.2 and 10.4.4 describes the version 1.3 audit. Rules used: the permission catalogue in 5.5 is the only list of codes; every entity, field and enumeration used in sections 3 and 5 exists in section 4; where two parts gave different default values, sections 6 and 7 win.

#### 10.4.1 Summary

| Area | Result |
| --- | --- |
| Permission codes | 53 codes in 5.5 (no new code in version 1.3; SYSTEM_ADMIN holds 50, SUPER_ADMIN 24). Added `approvals.decide.any`, `approvals.override`, `superadmin.manage` and `settings.read` (version 1.2). Added `audit.read.financial` and `audit.export` (version 1.1). Earlier additions: `assets.cost.read`, `assets.audit`, `assets.import`, `licenses.renew`, `requests.create.onbehalf`, `delegations.manage`, `roles.manage`, `vendors.manage`, `catalogue.manage`, `attachments.manage`. Dropped as duplicates: `users.read` (use `employees.read`), `loans.request` (use `requests.create`), `licenses.approve` (use `licenses.renew`) |
| Roles | Eight seeded roles from version 1.2: SUPER_ADMIN added to the seven of version 1.0. Role enum in conventions.md updated |
| New entities in section 4 | JobRun, Comment, StockAdjustment, AssetHistory, AssetAudit, AssetAuditScan (version 1.0 reconciliation, 49 to 55, plus PendingAdminChange earlier, 56 in version 1.2). Version 1.3 adds AssetTransfer, LeaverReassignment, LicenseRenewal, PurchaseQuote, VendorReturn, ImportBatch, ImportRowError and YearEndSnapshot. Entity count 56 to 64. Three more tables, `audit_chain_head`, `audit_chain_anchor` and `audit_retention_config`, exist only in the raw SQL migration |
| New fields | `version` on PurchaseOrder, `User.notificationPrefs`, `Category.isLoanPoolEligible`, `Category.isDeskBound`, `ItemModel.specs`, `ItemModel.isRequestable`, `Asset.lossReviewPending`, `StockLocation.responsiblePersonId` and `responsibleName`, `StockCount.periodMonth`, `StockMovement.stockAdjustmentId`, `SoftwareLicense.exchangeRateDate`, `MaintenanceSchedule.checklist`, `ReservationStatus.OFFERED` |
| Setting keys | 72 keys in one table in 4.3 (54 in version 1.2: `loss.financeApprovalBookValue` removed, 19 added) |
| Error codes | `NO_APPROVER` and `ACCOUNT_LOCKED` added to 5.2.1. B now uses `INVALID_CREDENTIALS`, `CLEARANCE_BLOCKED`, `NOT_FULLY_APPROVED` and `RECEIPT_EXCEEDS_ORDER` where it used generic codes |
| Version 1.3 counts | FR 432 (FR-AUTH 36, MDS 26, CFG 38, AST 31, ASG 48, LIC 27, REQ 48, STK 29, MNT 22, PUR 27, DSP 17, NTF 25, RPT 16, AUD 42). BR 233. NFR 187. SCR 110 (plus sub-tabs SCR-16a to SCR-16g). Endpoints 278. Notification types 52. Jobs 26. Entities 64. Enums 62. Setting keys 72. AC 85. T 82. Decision log rows 115. Open items 17 |
| Default values | Reset link 30 minutes, login limits 5 per email and 20 per IP, rejection reason 10 characters (5 until version 1.2), backups 30 days, hold 2 working days, depreciation convention at the 15th, notification retention 180 days after read, export 50,000 rows |

#### 10.4.2 Detailed change list

**Part A (sections 1, 2, 6, 7)**

1. A BR-032: reservation status WAITING (C ReservationStatus).
2. A BR-112: duplicate serial refused, not warned (C unique (itemModelId, serial), B FR-AST-003).
3. A NFR-REL-13 version column list matches C and D.
4. A NFR-LOG-05: JobRun table.
5. A BR-112 default column reads 'Refuse duplicate' (was 'Warn on duplicate').

**Part B (section 3 functional requirements)**

1. B FR-AUTH-004 rate limits aligned to A NFR-SEC-06/07.
2. B FR-AUTH-014: floor is its own required field (`User.floorLocationId`), independent of the desk. Changed on 2026-12-17 at the owner's request.
3. B error code UNAUTHORIZED -> INVALID_CREDENTIALS (D table).
4. B FR-STK-001 and C StockLocation: responsiblePersonId and responsibleName replace custodianId and custodianName.
5. B tag prefix 2-5 letters -> 2-6 letters or digits (C Category.tagPrefix).
6. B approval rule field names aligned to C (requestTypeId, minAmount, maxAmount, isAdditive).
7. B FR-CFG-020 kit links aligned to C (single departmentId/roleId, baseKitId, preApproved).
8. B FR-AST-003/A BR-112: duplicate serial refused (hard rule); BR-112 reworded.
9. B serialRequired -> isSerialised; length 80 (C Asset.serial).
10. B FR-AST-009 depreciation convention: half-month cutoff at the 15th (A BR-120).
11. B FR-AST-022: backed by new AssetAudit and AssetAuditScan entities.
12. B FR-AST-007: AssetHistory entity added to C.
13. B FR-AST-015: QR URL /scan?tag= (D 5.6) and assets.label.
14. B FR-ASG-009: category flag named isLoanPoolEligible (C).
15. B loans.request merged into requests.create (D).
16. B FR-ASG-028 and FR-REQ-032: joiner kit request is APPROVED with a system approval row, then IN_FULFILMENT (A BR-018, C 4.5.2).
17. B FR-ASG-033 error code CONFLICT -> CLEARANCE_BLOCKED (D).
18. B FR-ASG-036 aligned to A BR-063 (5 days, then daily on last 2 days).
19. B FR-LIC-006 aligned to A BR-097 (SERVER or PER_ACCOUNT).
20. B FR-LIC-018: ONE_TIME not amortised (A BR-107).
21. B FR-REQ-014 rejection reason min 10 -> 5 (A BR-016). Reversed in version 1.3: the minimum is 10 again (row 95, 10.4.4).
22. B approval algorithm: endpoint names approve/reject and column names (D, C).
23. B hourly approval job -> daily approval-reminders job (D 5.4).
24. B FR-STK-008 movement pair BULK_ISSUE + TRANSFER_IN (A BR-089, C).
25. B FR-STK-013/FR-NTF-005: LOW_STOCK once, then daily (A BR-093).
26. B stock count 'posting'/POSTED replaced by submit/APPLIED (C StockCountStatus).
27. Stock adjustment = StockAdjustment entity with status and approval link (B FR-STK-018, 'waits as PENDING').
28. B FR-PUR-007/FR-DSP-005 error NOT_FULLY_APPROVED (D).
29. B FR-PUR-011 error RECEIPT_EXCEEDS_ORDER (D) and where the review flag lives.
30. B FR-DSP-011: rejection clears the `disposalPending` flag and never changes status (A BR-137). Superseded the earlier reversal design on 2026-12-17.
31. B FR-NTF-018 12 months -> 180 days after read (A NFR-RET-09).
32. B FR-RPT-008: saved views stored client-side (no entity).
33. Deleted subsection 'Permission codes introduced in this section' and replaced it with a pointer to 5.5.

**Part C (section 4 data requirements)**

1. C 4.1: entity count 49 -> 55 (56 with PendingAdminChange, 64 in version 1.3) after adding JobRun, Comment, StockAdjustment, AssetHistory, AssetAudit, AssetAuditScan.
2. C 4.1: version column also on PurchaseOrder (D If-Match).
3. C StockLocation custodianId/custodianName -> responsiblePersonId/responsibleName (B FR-STK-001).
4. C 4.2: relationship rows added for the six new entities.
5. C User.notificationPrefs added (B FR-NTF-017).
6. C Category: isLoanPoolEligible and isDeskBound added (A BR-029, BR-067; B FR-ASG-009/038).
7. C ItemModel: specs and isRequestable added (D item-models body, B FR-MDS-005/006).
8. C Asset.lossReviewPending added (A BR-040).
9. StockCount status values: OPEN, SUBMITTED, APPLIED, CANCELLED; B 'POSTED' replaced; periodMonth added (D month filter).
10. C ReservationStatus: added OFFERED; A BR-032 wording WAITING.
11. C 4.5.2: requests.manage (not in catalogue) -> requests.fulfil.
12. C anonymisation job schedule weekly -> monthly (D 5.4).
13. C 4.5.10 effective-date job time 00:05 -> 00:30 (D 5.4).
14. C new entity StockAdjustment (status and approval link); ADJUST movement written when applied.
15. C new entity Comment (request and ticket threads).
16. C new entities AssetHistory, AssetAudit, AssetAuditScan (B FR-AST-007, FR-AST-022).
17. C new entity JobRun (B FR-NTF-014).
18. C 4.3 Setting: added Setting keys table (key, type, default, description) with every key used in A to D.
19. C 4.4 NotificationType now holds every type in D 5.3 (D names win: STOCK_ADJUST_PENDING, RESERVATION_AVAILABLE; DISPOSAL_DECIDED and ADJUSTMENT_PENDING dropped); BACKUP_FAILED added; 6 new enums.
20. C 4.5.11 state machine for StockAdjustment added.
21. C 4.6.10 added: raw SQL for new entities.
22. C 4.9.10 now points to the Setting keys table.
23. C 4.9.10: requests.approve scope wording; points to 5.5 catalogue.
24. C 4.9.4 seed sets the new Category flags (isLoanPoolEligible, isDeskBound, requiresDataWipe).
25. C 4.9.8 seed text 'custodian name' -> 'responsible name'.

**Part D (section 5 interfaces)**

1. D UI-004 export cap 10,000 -> 50,000 (matches B FR-RPT-004).
2. D UI-006 custom field order column named sortOrder (C).
3. D UI-020 added idle timeout from A NFR-SEC-27.
4. D SCR-18 uses assets.label.
5. D SCR-58/POST /categories: removed reorderPointDefault (not in C), added pool, desk-bound, wipe flags that C now holds.
6. D SCR-60 permission settings.manage -> catalogue.manage (single code for item models).
7. D SCR-61 permission -> vendors.manage.
8. D SCR-62 stock location flag removed (StockLocation links to Location in C).
9. D SCR-64 roles endpoints use roles.manage (B code) instead of users.manage.
10. D nav map Settings entry lists all settings codes.
11. D Idempotency-Key storage stated: in-process cache (no entity in C).
12. D If-Match entities listed; C gets version on PurchaseOrder.
13. D rate limits aligned to A NFR-SEC-06/07 (20 per IP, lockout).
14. D error table: added NO_APPROVER (used in B approval algorithm step 7).
15. D error table: added ACCOUNT_LOCKED (A NFR-SEC-07).
16. Reset token lifetime 60 -> 30 minutes in B FR-AUTH-008 and D (A NFR-SEC-09 authoritative).
17. D POST /users: takes `floorLocationId` (required) and `deskLocationId` (optional) as separate fields.
18. D POST /employee-events body names aligned to C EmployeeEvent fields.
19. D roles endpoints /permissions and /roles* use roles.manage; PUT /users/{id}/roles stays users.manage.
20. D delegation body aligned to C Delegation fields (delegateId, startsAt, endsAt, reason); delegations.manage added.
21. D POST /locations: kind->type with AREA, isStockLocation dropped (C Location.type, StockLocation links to Location).
22. D POST /custom-fields: added target, sortOrder (C).
23. D item-model body aligned to C ItemModel (defaultUnitCost, isSerialised, specs, isRequestable); catalogue.manage.
24. D vendors endpoints use vendors.manage; body gets taxNumber, isRepairShop (C).
25. D approval-rule body aligned to C (minAmount, maxAmount, isAdditive, stepOrder, roleId/userId/positionKey).
26. D kit body aligned to C Kit/KitItem (single departmentId/roleId, baseKitId, preApproved, deskBound).
27. D request-type body aligned to C RequestType.
28. D POST /assets: usefulLifeMonths -> usefulLifeMonthsOverride, taxAmount, isLoanPool (C Asset).
29. D added /asset-audits endpoints (FR-AST-022/023) backed by new AssetAudit and AssetAuditScan entities in C.
30. D loan checkout: dueOn->dueAt, Setting loan.days -> loan.periodWorkingDays (C key).
31. D loans: mark-lost wording per BR-040; added resolve-lost (B FR-ASG-019).
32. D reservation body aligned to C LoanReservation (no days/reason; note).
33. D licenses body: product->name, type->licenseType, exchangeRate->exchangeRateToPkr (+exchangeRateDate) per C.
34. Permission licenses.approve (D) merged into licenses.renew (B).
35. D POST /requests: onBehalfOfId->requesterId (needs requests.create.onbehalf), fields->formData, licenseId->softwareLicenseId.
36. D approvals/delegate creates a Delegation row (C has no one-off delegate).
37. StockLocation responsiblePersonId (and responsibleName) added; replaces C custodianId/custodianName.
38. D bulk-issue: receivedBy->recipientName; movement pair BULK_ISSUE+TRANSFER_IN per A BR-089 and C.
39. Stock adjustments = StockAdjustment entity (status + approval link); ADJUST movement written when applied.
40. StockCount status values aligned: OPEN, SUBMITTED, APPLIED, CANCELLED (B used POSTED).
41. D/B ticket cost fields aligned to C (partsCost, labourCost, downtimeHours).
42. D purchase request body aligned to C PurchaseRequest/Line.
43. D goods receipt body aligned to C GoodsReceipt/Line.
44. D disposal complete: bookValueAtDisposal removed from body (calculated and frozen by server per B FR-DSP-008).
45. D attachments: attachments.manage in catalogue with creator exception.
46. D example 1 request line key softwareLicenseId.
47. D example request number format REQ-000087 (C Request.number).
48. CLEARANCE_PENDING timing aligned to A BR-063 (B said 5 and 1 working days, D said 3 days).
49. D loan-ladder +14: asset flagged pending review, not LOST at once (A BR-040); B FR-ASG-017 same. Version 1.3 aligned C 4.5.1 and 4.5.4 to it.
50. D token-cleanup 30 days after expiry (A NFR-RET-05).
51. D 5.4 added jobs stock-count-reminder, consistency-check, notification-purge (needed by B FR-STK-016, A NFR-REL-17, NFR-RET-09).
52. D backup retention 14 -> 30 days (A NFR-BAK-01).
53. D 5.5 rebuilt as the single permission catalogue: added assets.cost.read, assets.audit, assets.import, licenses.renew, requests.create.onbehalf, delegations.manage, roles.manage, vendors.manage, catalogue.manage, attachments.manage; removed licenses.approve (-> licenses.renew); requests.create now OWN only; stock.count AS only (IT uses assets.audit); 48 codes.
54. D 5.6 storage env var STORAGE_DIR -> FILE_STORAGE_PATH (one name across the SRS).
55. D 5.3 and C 4.4 now share one list of NotificationType values; bulk issue and pantry return movements are the same in B, C and D (BULK_ISSUE + TRANSFER_IN; TRANSFER_OUT + RETURN).
56. D 5.4 job `employee-events` time 00:30 is authoritative; C 4.5.10 aligned.
57. D 5.5 rule 2: settings.manage, users.manage and roles.manage cannot be removed from the last holder.


#### 10.4.3 Items for the owner to confirm

| # | Point | Choice made |
| --- | --- | --- |
| 1 | Stock adjustments are stored as a `StockAdjustment` row with status. The ADJUST movement is written only when the adjustment is applied, so the append-only ledger never holds a pending change | StockAdjustment entity chosen over an ADJUST movement plus an Approval |
| 2 | Disposal no longer moves the asset to RETIRED when proposed. The asset keeps its status and gets the flag `disposalPending`. Finance approval moves it to RETIRED, completion to DISPOSED, and rejection only clears the flag | Decided by the owner on 2026-12-17. No exception to the transition map is needed |
| 3 | The seeded stock adjustment step is the ADMIN_STORE role. The demo has two holders, the Store Keeper and the Admin Head. A custom role can narrow it to the Admin head | Open item 10 in 10.2 |
| 4 | Duplicate serial numbers are refused instead of warned, because the database holds a unique index per item model | BR-112 reworded |
| 5 | The floor of an employee is its own field, not derived from the desk, because desks move between floors and people can sit on another floor | Decided by the owner: `User.floorLocationId` required, desk optional |
| 6 | Version 1.3 defaults chosen by the writers: quotes above PKR 100,000, short close approval above PKR 50,000, temporary password 72 hours, void window 24 hours, seat reclaim after 60 days, ticket auto-close 3 days and reopen 7 days | Open item 14 in 10.2 |
| 7 | Gross totals decide the purchase approval band, and withholding tax does not | Decision log row 111 and open item 17 |
| 8 | Service contracts and AMC stay excluded, as the owner said earlier | Decision log row 107 and open item 16 |
| 9 | Approver settings and approval rules now need a second person to confirm | Decision log row 113. Replaces the simpler choice of version 1.2 |

#### 10.4.4 Version 1.3 reconciliation

Four section writers edited sections 1 to 7 at the same time for version 1.3, and the delivery writer reconciled the result. This list records the decisions taken to make the parts agree. Counts are those of the final parts.

| # | Point | Resolution |
| --- | --- | --- |
| 1 | Fallback approver permission | Decision 8 asks that the fallback approver can decide. The catalogue of 53 codes has no separate decide code, so the fallback must hold `requests.approve` and the approve code of each subject (`purchases.approve`, `disposals.approve`, `stock.approve`). No new code was created (BR-195) |
| 2 | Write-off approval | Created at the loss report (line manager, then Finance head, any value). A WRITE_OFF disposal links it and creates no second approval. Disposal by retire, sell or scrap creates its Finance head approval at the proposal (BR-233) |
| 3 | Audit purge | Decision 10 keeps the `audit-purge` job under `ims_retention`, only after an anchor row. Finding K-25 ("replace purge by archive") is not applied, and NFR-LOG-13 and T-27 say so |
| 4 | Short close | Part C uses its own approval subject PO_SHORT_CLOSE so that the purchase bands do not match it. The Finance head approves above the Setting limit |
| 5 | Roles and connection strings | `DATABASE_URL` (`ims_app`), `DATABASE_OWNER_URL` (`ims_owner`, migrations and the reset path only, absent from production application servers) and `DATABASE_RETENTION_URL` (`ims_retention`). The older name `DATABASE_MIGRATE_URL` is retired |
| 6 | Migration names | The raw SQL migration folder is `<timestamp>_integrity_constraints`, created last. The earlier name `0001_integrity.sql` is retired |
| 7 | Seed modes | `full` is the default in development and demo, `small` serves tests, `none` is required in production. Small has 10 licenses and 4 purchase requests. The Figma license is full in both modes |
| 8 | Error codes added | PASSWORD_CHANGE_REQUIRED, DEPARTURE_OPEN, REVERSAL_NOT_ALLOWED, RECEIPT_IN_USE, VOID_NOT_ALLOWED, QUOTES_REQUIRED, IMPORT_HAS_ERRORS, FILE_REJECTED, ENV_NOT_ALLOWED and SERVICE_BUSY |
| 9 | Section 8 and 9 mirror | Section 9.1 follows the six phases of 1.2.3. The tests T-44 to T-82 and criteria AC-48 to AC-85 cover every FR range added in 3.1 to 3.14 (traceability in 8.3 maps all 432 FR and all 233 BR). Counts quoted in prose were recomputed from the final parts |
| 10 | Count corrections (K-16 to K-30) | Entities 56 to 64 and Setting keys 51 to 72 in 10.3 and 10.4.1. Test count statement changed from "15 to 25" to 82. SYSTEM_ADMIN 50 codes is one statement everywhere. Reference load is 50 concurrent users (K-32) |
