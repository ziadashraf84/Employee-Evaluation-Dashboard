# Performance Strategy

## Stack and hot paths
- Express 5 API, PostgreSQL via Drizzle/node-postgres, React/TanStack Query frontend.
- `/api/access/me` gates private pages and is polled every 15 seconds; bound identities use an indexed Clerk ID lookup. Authorization must remain current on every request.
- Report page polls month details, today's details and active employees every 60 seconds for writers. Archive and statistics also poll every 60 seconds. Admin account lists poll every 15 seconds.
- Report/archive UI supplies a period, but the API contract currently permits an unbounded report request without month/date.

## Large / growing tables
- Daily `evaluations` are retained when employees are archived. Actual row counts and execution plans are unknown.
- Evaluations have a primary-key index and unique `(employee_id, date)` constraint; do not report that composite index as missing.
- Closed calendar months are read-only through app APIs. Historical statistics calculate a mean of employee monthly means, not a weighted daily-row average.

## Coordination and correctness constraints
- Roster changes serialize under transaction advisory key 884822; currently rewrite positions sequentially.
- JIT identity resolution, deletion and access changes share advisory key 884823. Provider verification MUST remain coordinated with deletion; do not move unknown-user lookup outside that safety boundary. Any scoped-lock redesign must preserve stale-session denial, verified-email binding, realm isolation and protected accounts.
- Permanent account deletion must remain explicit, physically delete the provider identity and access row, and leave failures blocked/retryable. Do not suggest changing to soft deletion or fire-and-forget success.

## Evidence and budgets
- No production performance budget or workload size supplied. No deployment logs returned by RefreshAllLogs in task 9.
- Retained development workflow logs show identity-related requests at hundreds of milliseconds and some over one second; these are not production measurements or query timings. Small-fixture report/statistics requests are fast.
- Scan is read-only source/log analysis: no live DB execution, project scripts, load tests, deployments or service restarts.

## Dismissed categories
- None known; no existing performance issues were seeded in task 9.
