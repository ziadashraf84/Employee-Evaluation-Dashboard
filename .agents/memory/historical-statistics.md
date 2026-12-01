---
name: Historical statistics freshness
description: Why historical performance statistics use bounded queries rather than persistent aggregate caching
---

Use server-side calendar ranges rather than persistent aggregate caching for historical statistics unless a reliable correction/invalidation process is introduced.

**Why:** Historical monthly evaluations can be corrected through the app; direct database corrections and fixture setup can change them too. Bounded queries reduce routine work without introducing a cache that silently hides those changes. Completed history does not need minute-by-minute polling.

**How to apply:** Preserve the extra preceding comparison month when changing ranges and refresh at Riyadh month rollover. Frozen roster metadata does not freeze scores. If introducing aggregate caching later, define how both in-app and external corrections invalidate it.
