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

English LTR interface with employee/shift management and saved custom roster order. Numeric daily evaluations use the automatic Riyadh date; only today's records can be edited or deleted. The archive is read-only with month/day selection and printing. Removing an employee archives their roster entry and preserves evaluations. Monthly reports use the same employee order for chart, table, entry list and CSV. Previous-month statistics exclude the current calendar month and average the per-employee monthly mean scores. Print-only landscape tables repeat headers and paginate without clipping columns; full-name horizontal charts paginate separately. PDF is saved through the browser print dialog.

## Authentication and access

Replit-managed Clerk verifies identity; PostgreSQL access grants enforce permissions on every API request. A Clerk account alone does not grant access. Admin manages invitations, roles and access status; editor manages business data; evaluator enters/updates today's evaluations; viewer reads only. All approved roles can print, download and share reports. History is read-only for every role.

`APP_OWNER_EMAIL` is a shared environment setting, not a hardcoded address or Clerk ID. At API startup in both development and production, the idempotent owner seed reserves one owner grant. The owner must create/sign in to their Clerk account and verify the configured primary email to claim it. This avoids automatically verifying an email or assigning a default password. Development and production resolve their own identities independently; copied grants require email verification in the target Clerk realm before rebinding, and disabled grants remain disabled. Existing owner grants are never reset at startup. Users cannot change or disable the owner through the app.

`/` is public, `/sign-in` and `/sign-up` are branded Clerk pages, and `/report` plus all other data pages require approved access. Admin invitations go to `/sign-up`; existing Clerk accounts receive access without another invitation email. Disable denies subsequent data requests immediately; visible permissions refresh within 15 seconds. Clerk keys are managed through the workspace, never copied to source.

## Verification

- `node scripts/access-delete-api.test.mjs` — development-only deletion checks: admin-only, owner/self protection, pending/active/disabled removal, immediate access loss, retained evaluations, and preserved role/enable controls.
- `node scripts/access-api.test.mjs` — development-only real-session checks for verified invitation activation, role enforcement, evaluator saves, disabled/uninvited/anonymous denial and cross-origin protection.
- `node scripts/performance-api.test.mjs` — development-only authenticated API regression checks; temporary fixtures and Clerk test accounts are cleaned up.
- `node scripts/performance-browser.test.mjs` — development-only authenticated Chromium checks for English/LTR, full chart names, report/archive/statistics PDFs and mobile overflow. Requires system Chromium, `pdftotext`, development Clerk keys and the running app. Uses a short-lived sign-in ticket, not a default password.
- Generated verification files live in ignored `generated-artifacts/`.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
