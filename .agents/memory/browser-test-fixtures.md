---
name: Browser test fixture lifetimes
description: Sandbox limitations that matter when authenticating temporary Clerk test users
---

The testing notebook cannot directly import the workspace's development-session helper, and detached helper processes may be reaped between shell calls.

**Why:** A detached authentication bridge terminated before cleanup and left temporary identities behind during verification.

**How to apply:** Prefer short-lived, one-shot fixture phases rather than relying on a continuously running bridge or an in-memory cleanup closure. Retain enough private, exact fixture ownership information to clean up safely even if a phase terminates; never use broad name/time-prefix cleanup.
