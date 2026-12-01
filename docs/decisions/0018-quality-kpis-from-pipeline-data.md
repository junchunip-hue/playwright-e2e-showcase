# 0018 – Four quality KPIs, computed every night from the pipeline's own data
**Status:** Accepted
**Context:** The results page answered "did tonight pass?", the question of the person who fixes tests. A QA lead or
an engineering manager asks different questions: how long does a developer wait for the gate, how much do we trust a
green run, do the tests catch what they should, and do the two suites still cover the same thing. Numbers typed into
a README go stale the day after they are written.
**Options considered:**
- A separate dashboard tool (Grafana, a BI tool): a second system to host and feed, for four numbers.
- Numbers in the README by hand: stale, and unprovable.
- **Four KPI cards at the top of the results page, computed by the nightly from data it already has, with the inputs
  published next to them (`kpis.json`) and three of them as README badges** (chosen).
**Decision:** `scripts/kpis.mjs` computes, over the last 30 days:

| KPI | Measured as | Source | Green / gold / red |
|---|---|---|---|
| PR feedback loop | median (and p90) minutes from a push to a PR to the PR gate's verdict; first attempts that passed or failed (a cancelled run gave no verdict, a re-run measures a person) | `scripts/pr-feedback.mjs`, the `pr-smoke.yml` runs from the GitHub API | ≤ 10 / ≤ 20 / more |
| Flake rate | nightlies with a test that passed only on a retry; the share of flaky test runs as well, for the nightlies that recorded their counts | `history.json`, which now also keeps `tests`, `flaky` and `controls` per nightly | 0 / ≤ 2 % / more |
| Defect detection | the failure controls C1 and C2 caught tonight in both languages (and on the recorded nightlies); red PR gate runs, which stopped a change before `master`, against red nightlies on `master` | `summary.json`, `history.json`, the PR gate's runs | all caught, no red nightly / a red nightly / a control missed |
| Cross-language drift | A, U and S IDs not run in both languages tonight, or with a different result in each | `summary.json` (the TypeScript vs Java table) | 0 / – / more than 0 |

- The cards sit right below the verdict; each says what it measures and on how much data. `kpis.json` holds every
  input, and `kpi-feedback.json`, `kpi-flake.json`, `kpi-drift.json` are shields.io endpoints for the README.
- A missing input (the API unreachable, no summary) leaves its card "not measured" and does not stop the publish.
**Consequences:**
- The numbers are as current as the last nightly on `master`, and anyone can recompute them from the published data.
- "Defect detection" proves that failures are caught and reported (the controls) and where they were stopped; it
  does not count bugs in Toolshop, whose failures stay failures (ADR 0013), not KPIs.
- The flake rate per test run starts with the first nightly that records counts; until 30 days of them exist, the
  card leads with the rate per nightly and says on how many nightlies the per-run rate rests.
