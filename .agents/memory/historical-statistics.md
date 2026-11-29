---
name: Historical statistics freshness
description: Why historical performance statistics use bounded queries rather than persistent aggregate caching
---

Use server-side calendar ranges rather than persistent aggregate caching for historical statistics unless a reliable correction/invalidation process is introduced.

**Why:** Historical records are immutable through the app, but direct database corrections and fixture setup can change them. Bounded queries reduce routine work without introducing a cache that silently hides those changes. Completed history does not need minute-by-minute polling.

**How to apply:** Preserve the extra preceding comparison month when changing ranges and refresh at Riyadh month rollover. If introducing aggregate caching later, define how external corrections invalidate it before relying on immutability.
