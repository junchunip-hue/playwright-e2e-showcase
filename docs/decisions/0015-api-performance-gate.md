# 0015 – The API has a latency budget, checked every night (N4)
**Status:** Accepted
**Context:** The suite checked function, contracts, accessibility, rendering and the frontend's behaviour when the
backend is slow (S6), but never how fast the backend itself answers. A latency regression in the catalogue API would
pass every gate. Load testing the public demo is out of scope (it is shared), but CI already runs its own Toolshop.
Two questions decided the shape: which tool, and where it runs.
**Options considered:**
- k6 alone, the standard load tool: its result would sit outside the Playwright results that the verdict, the badge,
  the results page and the TypeScript-vs-Java table are built from, and would need its own path into each of them.
- A Playwright test alone: one gate with everything else, but no standard load-tool output.
- In the nightly's shards: the other tests of a shard share its Toolshop, so the latency would measure them too.
- **A Playwright test as the gate, k6 on the same budget, both in a job of their own** (chosen).
**Decision:**
- N4 (`tests/performance/api-latency.spec.ts`, project `performance`, tags `@regression @performance @own-toolshop`):
  after a warm-up, a burst of concurrent virtual users sends the catalogue requests a shopper makes (list, detail,
  search) and the test fails when the p95 latency or the error rate exceeds the budget. It attaches the measurement
  (`performance.json`: p50, p95, max, errors, per endpoint) and states it as an annotation.
- The budget lives in one file, `performance/budget.json`, read by the test and by the k6 script
  `performance/catalogue.k6.js`, so both measure the same load against the same limits.
- The nightly runs N4 in its own job (`performance (API)`) on its own Toolshop with the background jobs off
  (`toolshop-ready` input `background-jobs: false`), so nothing else loads the server while it measures. Its blob
  report joins the merged report like a shard's, so N4 counts in the verdict, the badge and the results page like any
  test. The shards run suite `shards` (the nightly suite without `@performance`); the planned-test list still uses
  `nightly`, so a missing N4 result shows as not run.
- k6 then runs the same load in the same job. Its summary is a run artifact (`k6-summary`) and a section of the job
  summary; a missed threshold is a warning there. The verdict stays with N4, so one budget never yields two verdicts.
- Against the public demo, N4 is skipped like every `@own-toolshop` test: other people use it.
**Consequences:**
- A slower catalogue API now fails the nightly, with the numbers that show by how much and on which endpoint.
- The budget describes CI's Toolshop (a development PHP-FPM container on a shared runner), not production: it guards
  against regressions, it does not certify capacity. Changing it needs the measured numbers that justify the change.
- One more job and Toolshop per night (a few minutes), and one more TypeScript test in the counts.
