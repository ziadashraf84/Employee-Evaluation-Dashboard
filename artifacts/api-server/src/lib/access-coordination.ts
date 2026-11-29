import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { setTimeout as delay } from "node:timers/promises";

export const identityRealm = process.env.NODE_ENV === "production" ? "production" : "development";
export const identityKey = (id: string) => `1:identity:${identityRealm}:${id}`;
// Grants are shared across realms, so their canonical-email lock must be too.
export const emailKey = (email: string) => `2:email:${email.trim().toLowerCase()}`;
export const ownerBootstrapKey = "0:owner-bootstrap";

export class AccessBusyError extends Error {
  constructor() { super("Account verification is temporarily unavailable. Please retry."); }
}
class RetryCoordination extends Error {}
type AccessTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Lock identity IDs before canonical emails, in lexical order within each group.
 * If lookup discovers an earlier key, roll back and re-verify with the expanded
 * set. Never reuse provider results across a released coordination boundary.
 *
 * Try-locks release the transaction/connection before sleeping; waiting requests
 * do not fill the pool with blocked advisory-lock statements.
 */
export async function coordinateAccess<T>(
  initialKeys: string[],
  operation: (tx: AccessTransaction, guard: {
    lock: (keys: string[]) => Promise<void>;
    provider: <R>(call: () => Promise<R>) => Promise<R>;
  }) => Promise<T>,
) {
  const keys = new Set(initialKeys);
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      return await db.transaction(async tx => {
        await tx.execute(sql`set local statement_timeout = '2s'`);
        await tx.execute(sql`set local lock_timeout = '1s'`);
        const held = new Set<string>();
        let last = "";
        const lock = async (requested: string[]) => {
          const missing = [...new Set(requested)].filter(k => !held.has(k)).sort();
          missing.forEach(k => keys.add(k));
          if (missing.some(k => k < last)) throw new RetryCoordination();
          for (const key of missing) {
            if (Date.now() >= deadline) throw new AccessBusyError();
            const result = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${key}, 884823)) as acquired`);
            if (!result.rows[0]?.acquired) throw new RetryCoordination();
            held.add(key);
            last = key;
          }
        };
        await lock([...keys]);
        const provider = async <R>(call: () => Promise<R>): Promise<R> => {
          const remaining = Math.min(5_000, deadline - Date.now());
          if (remaining <= 0) throw new AccessBusyError();
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            // The SDK has no per-call abort signal. A timeout is an uncertain
            // provider outcome, not proof of failure: callers must not perform
            // DB writes from the unresolved promise. Deletion has already
            // committed denial and retries address the same immutable user ID.
            return await Promise.race([
              call(),
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new AccessBusyError()), remaining);
              }),
            ]);
          } finally { clearTimeout(timer); }
        };
        return operation(tx, { lock, provider });
      });
    } catch (error) {
      if (!(error instanceof RetryCoordination)) throw error;
      await delay(Math.min(40, Math.max(0, deadline - Date.now())));
    }
  }
  throw new AccessBusyError();
}
