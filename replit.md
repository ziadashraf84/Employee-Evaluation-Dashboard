# Ada — Employee Performance

منصة عربية لإدارة الموظفين والتقييمات اليومية، وإصدار تقرير شهري برسم بياني وطباعة وتصدير ومشاركة.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

English LTR interface with employee/shift management and saved custom roster order. Numeric daily evaluations use the automatic Riyadh date; only today's records can be edited or deleted. The archive is read-only with month/day selection and printing. Removing an employee archives their roster entry and preserves evaluations. Monthly reports use the same employee order for chart, table, entry list and CSV. Previous-month statistics exclude the current calendar month and average the per-employee monthly mean scores. Print-only landscape tables repeat headers and paginate without clipping columns; full-name horizontal charts paginate separately. PDF is saved through the browser print dialog. No authentication currently exists; add protection before using sensitive employee data on a public link.

## Verification

- `node scripts/performance-api.test.mjs` — development-only API regression checks; temporary fixtures are cleaned up.
- `node scripts/performance-browser.test.mjs` — development-only Chromium checks for English/LTR, full chart names, report/archive/statistics PDFs and mobile overflow. Requires system Chromium, `pdftotext` and the running app.
- Generated verification files live in ignored `generated-artifacts/`.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
