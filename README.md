# Outfitted IMS

Office Inventory Management System: IT equipment, assets, stationery and pantry stock, purchases, employee assignments, returns, maintenance, software licenses, and a full audit trail.

The requirements live in [`docs/Outfitted-IMS-SRS-v1.0.md`](docs/Outfitted-IMS-SRS-v1.0.md) (also as `.docx`), with the gap audit alongside. The file name still says v1.0, but the content is SRS **v1.3**.

## Structure

| Path | What |
|---|---|
| `apps/api` | NestJS API, Prisma + PostgreSQL, Swagger at `/docs`, Jest + Supertest |
| `apps/web` | Next.js (App Router) + Tailwind |
| `packages/shared` | Types and constants shared by api and web |
| `docs/` | SRS and audit documents |
| `docker-compose.yml` | Postgres, api and web |

## Getting started

Requires Node 22 and Docker.

```bash
cp .env.example .env
docker compose up -d db          # Postgres on :5432
npm install
npm run db:generate
npm run dev:api                  # http://localhost:3001  (Swagger: /docs, health: /health)
npm run dev:web                  # http://localhost:3000
```

Run everything in containers: `docker compose up --build`.

## Scripts

`npm run build`, `npm test` (unit), `npm run test:e2e` (Supertest), `npm run lint`, `npm run db:migrate`.

## Workflow

Skeleton on `main`. Each phase is built on its own branch (`phase/<n>-<name>`) and merged through a pull request into `main`.
