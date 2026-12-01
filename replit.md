# Ashraf Mansour — Employee Performance

منصة بواجهة إنجليزية لإدارة الموظفين والتقييمات الشهرية، مع رسم بياني وجدول شفتات وطباعة وتصدير ومشاركة.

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

English LTR interface with employee/shift management and saved custom roster order. One employee-month evaluation may be edited in the selected current or previous month; omitted month defaults to current Riyadh month, future months are rejected. The form sends both month and expectedMonth, and updates cannot move an existing record to another month/employee. Past records of archived employees are editable too. Tasks/Tickets are counts only; Overall is the equal-weight mean of eight 0–5 criteria divided by 5. Original daily records remain unchanged: views sum their counts and average criteria until a native monthly record replaces their aggregate without double counting. Monthly deletion still requires deleteEvaluations and is restricted to the current month, with tombstones to avoid resurrecting legacy aggregates. The archive remains a viewing/printing screen with an Edit evaluations link to the selected monthly report for authorized users. Active reports exclude removed employees, historical views preserve them. No Days column in evaluation reports, printing or CSV. Chart/table/entry/CSV use consistent employee ordering. Previous-month statistics reflect corrections immediately, exclude current month, and count employee-month evaluations. Landscape print tables repeat headers and full-name charts paginate. PDF uses the browser print dialog.

Monthly Schedule is a separate planning page with morning/evening/night groups, monthly working hours, independent employee weekly days off and date-specific shift/off/vacation overrides. Current/future schedule membership automatically follows active Employees on reads and saves; client synchronization updates both baselines and drafts without losing unsaved hours or day patterns. Past saved schedules preserve roster/name snapshots after archival. Keep schedule calendar-day columns. Admin/editor/evaluator may edit schedules through the independent editSchedules permission; this does not grant evaluator employee management. All approved roles may read and export. Saves use optimistic revisions: stale saves return 409 rather than overwrite another editor. A new month begins from active employees without assumed weekly days off. Print/PDF, CSV and sharing include shift hours and the assignment legend. Production schema updates remain managed by Publishing, never application startup DDL.

## Authentication and access

Replit-managed Clerk verifies identity; PostgreSQL access grants enforce permissions on every API request. Registration is open: the first signed-in request with a verified primary email creates an idempotent pending request, never active access. Pending roles grant no permissions. Only admin can activate an account with an explicit editor/evaluator/viewer role. Role assignment alone does not activate it, and existing approvals remain. Editor manages business data; evaluator edits current/previous evaluations and monthly shift schedules, without managing employees/users or deleting evaluations; viewer reads only. All approved roles may print/download/share. Archive viewing is read-only, with a permission-gated link to edit the selected month from the report.

`APP_OWNER_EMAIL` is a shared environment setting, not a hardcoded address or Clerk ID. At API startup in both development and production, the idempotent owner seed reserves one owner grant. The owner must create/sign in to their Clerk account and verify the configured primary email to claim it. This avoids automatically verifying an email or assigning a default password. Development and production resolve their own identities independently; copied grants require email verification in the target Clerk realm before rebinding, and disabled grants remain disabled. Existing owner grants are never reset at startup. Users cannot change or disable the owner through the app.

`/` is public, `/sign-in` and `/sign-up` are branded Clerk pages, and `/report` plus all other data pages require approved access. Invitation creation/resending is retired (410); old non-owner invitation grants become pending on verified sign-in, never automatically active. The owner bootstrap remains the sole automatic activation exception. Email verification stays with Clerk. The user explicitly approved retaining the current password-at-signup requirement temporarily; passwordless signup settings were not changed.

Pending users see an approval waiting screen that refreshes every 15 seconds; data APIs deny them server-side. Disable denies subsequent requests immediately and cannot be bypassed through a self-service request. The user explicitly requires permanent deletion, not hiding accounts: successful Delete removes the Clerk identity (and its sessions) AND physically deletes the access row, freeing the email. Employee records and evaluations are independent and preserved. Owner/self/other-linked-identity deletion is forbidden.

Deletion first commits a denied state, then removes the Clerk account and access row under the same identity-scoped coordination as JIT identity verification. Coordination covers realm/user IDs and canonical-email grant claims in stable order, not a workspace-wide lock. Unknown-user verification must happen inside that boundary, not before it; otherwise an old cached session can recreate the row while deletion finishes. Discovering an earlier lock key requires releasing coordination and re-verifying with the expanded set. Waiting requests release their transaction connections between try-lock attempts. Provider waits are bounded to five seconds per call within a fifteen-second coordination budget; a provider timeout is an uncertain outcome, so deletion remains blocked and retryable. On provider/commit failure, return an explicit error and expose the blocked row as **Deletion incomplete** with **Retry delete**; never report successful deletion or allow self-reapplication. Legacy removed rows are also visible for finishing deletion. An email reused after successful deletion belongs to a new identity that must await fresh admin approval. Resolve copied/unbound IDs in the current Clerk environment by email, never delete another tenant's ID. Clerk keys are managed through the workspace, never copied to source.

## Verification

- `node scripts/analytics.test.mjs` — missing/blocked/rejecting trackers cannot break actions; fixed event metadata and print behavior remain intact.

- `node scripts/schedule-validation.test.mjs` — calendar bounds, leap months, overnight hours and duplicate/date validation without sign-in fixtures.
- `node scripts/schedule-calendar.test.mjs` — weekday alignment, independent days off, overrides, overnight durations and complete formula-safe CSV.
- `node scripts/schedule-api.test.mjs` — development-only monthly persistence, day overrides, role enforcement, archived roster retention and concurrent revision protection, with exact fixture cleanup.

- `node scripts/access-latency.test.mjs` — real PostgreSQL locks with deterministic provider delays: independent accounts, queued-bind lookup reuse, both JIT/deletion race directions, copied realms, linked-identity protections, bounded waits, failure denial and retry. Provider substitution is limited to the generated test bundle, never the running app.
- `node scripts/access-delete-api.test.mjs` — real Clerk/database deletion, same-email recreation, stale-session denial, fresh approval, legacy retry, realm isolation, retained evaluations and unchanged role/disable controls.
- `node scripts/access-approval-api.test.mjs` — real-session checks for verified open registration, pending-user denial, explicit role approval, retired invitations and disabled/deleted access boundaries.
- `node scripts/access-api.test.mjs` — development-only real-session checks for approved identity resolution, role enforcement, evaluator saves, disabled/pending/anonymous denial and cross-origin protection.
- `node scripts/performance-api.test.mjs` — development-only authenticated API regression checks, including unchanged-row write avoidance, adjacent moves, concurrent appends/moves and append-after-archive ordering; temporary fixtures and Clerk test accounts are cleaned up.
- `node scripts/monthly-performance-api.test.mjs` — monthly upserts, count-only metrics, untouched daily originals, replacement/tombstone handling, archive permissions and automatic current/future roster reconciliation with historical snapshots preserved.
- `node scripts/performance-periods.test.mjs` — calendar range/comparison bounds and Riyadh rollover scheduling without database or sign-in fixtures.
- `node scripts/performance-browser.test.mjs` — development-only authenticated Chromium checks for English/LTR, full chart names, report/archive/statistics PDFs and mobile overflow. Requires system Chromium, `pdftotext`, development Clerk keys and the running app. Uses a short-lived sign-in ticket, not a default password.
- Generated verification files live in ignored `generated-artifacts/`.
- With open registration, close/sign out test browser contexts and remove their Clerk identities before deleting their access rows. Otherwise a still-active `/access/me` poll can recreate a pending fixture during cleanup. Clean up only the exact synthetic identities created by that run.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Custom analytics

Replit injects the analytics tracker when enabled in Publishing; do not add a tracker script, website ID or analytics secrets. Custom events use the shared typed wrapper and fixed dimensions only: employee changes, successful evaluation saves/deletions, successful monthly schedule saves, export requests and sharing outcomes. Never send employee/account names, emails, IDs, evaluation scores, schedule contents, filenames, filters or free-form text. Saves are tracked only after API success. Print/PDF and CSV events measure requests, not completed file saves; native sharing measures successful browser handoff, not delivery. Cancelled native shares do not count as completed shares. These events are best-effort product metrics, not a security audit log; absent trackers and tracker failures must not affect business actions.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
