# CI – how the pipeline runs and protects itself

> Workflows: `.github/workflows/`. Shared steps: `.github/actions/`. Why it is set up this way: [decisions/](decisions/).

## System under test
CI never uses the public demo. Every job boots Toolshop in Docker from an upstream commit that is pinned in one
place, `.github/actions/toolshop-start` (version, sprint and URLs, exported to the job). The database is
migrated and seeded on every run, so results depend only on the code under test
([ADR 0001](decisions/0001-ci-runs-its-own-toolshop.md)). One part of that commit floated: its UI image installs
`@angular/cli@latest`, and on 2026-11-22 a dependency released two minutes earlier was not downloadable yet (npm 404),
so Toolshop did not start and every job failed before a test ran. `toolshop-start` now pins that install to the CLI
version Toolshop's UI declares itself (its `package.json`, locked by `package-lock.json`), and fails with a clear
error if that line or file changes upstream.

`toolshop-ready` installs API dependencies, seeds the database and waits until a data endpoint (`/products`) and the
UI both return 200. A plain health endpoint was green while data endpoints still failed. It also starts Toolshop's
background jobs, which production runs from its scheduler: in rounds, `invoice:generate` (queues a PDF for every
invoice without one, needed by S5) and then three queue workers (PDFs, stock updates; e-mails fail quietly, there is
no mail server). The first round renders the 200 seeded invoices, which one worker needed 4-5 minutes for. `order:update` is left out: it changes order statuses by
itself and would race S3.

## Workflows
| Workflow | Trigger | What runs | Browsers |
|---|---|---|---|
| `pr-smoke.yml` | Every PR and push to `master` | **Static:** lint, format (Prettier), typecheck, `check:tags`, `check:steps`, `test:architecture` ([coding rules](coding-rules.md))<br/>**Then:** suite `pr` (smoke + a11y + visual) on API + Chromium, and in parallel the Java lane: Spotless format check, a dry run that binds every feature's steps (seconds, no browser), then the Java smoke suite | Chromium |
| `pr-impact.yml` | Every PR push | Two PR comments, kept up to date: the **scenarios the change can affect** (with the steps and why, per language) and a **structure check** (architecture rules, types, Java compile and dry run, tags, steps, and every new dependency: does it follow the layers, does it close a cycle). Static, informative; see [PR impact comments](#pr-impact-comments) | none |
| `nightly-regression.yml` | 02:00 UTC, manual, PRs that change it | Suite `nightly` (everything except the agents' seed and the failure controls): its suite `shards` (without N4) in 3 shards, N4 alone in its own job with k6 on the same budget ([ADR 0015](decisions/0015-api-performance-gate.md)), plus the full Java suite; then the failure controls C1 (API) and C2 (UI) in both languages, separately (fail on purpose, not counted); last, the release gate: GO or NO-GO with `release-attestation.json` ([ADR 0019](decisions/0019-release-gate-and-attestation.md)) | Chromium, Firefox, WebKit |
| `compose-stack.yml` | PRs that change `docker-compose.yml` or `scripts/stack.mjs`, manual | `npm run stack`: the pinned Toolshop and both suites' PR gate in Docker (visual tests excepted: their baselines belong to the CI runner's fonts), with no Actions building blocks ([ADR 0017](decisions/0017-portable-stack-and-aws-reference.md); on AWS: [reference architecture](aws-reference-architecture.md)) | Chromium (runner images) |
| `update-visual-baselines.yml` | PR label `update-snapshots` | Regenerates Linux baselines, verifies them with a second run, commits them to the PR, and comments how to get PR checks on that commit (GitHub runs no workflow for a push made by Actions) | Chromium |

**Dependency updates:** Dependabot (`.github/dependabot.yml`) opens one grouped PR per week for npm, Maven and GitHub
Actions, gated by the same PR checks. Major versions of npm and Maven packages stay manual, and so do Playwright minors: TypeScript and Java move
to the same minor in one PR, by hand, which an architecture test (N3) checks ([roadmap §6](roadmap.md#6-what-comes-next)).

```mermaid
flowchart LR
  subgraph PRW["pr-smoke.yml"]
    direction LR
    A["smoke (TypeScript)<br/>static → Toolshop → suite pr"] --> C["summary"]
    B["smoke (Java)<br/>step dry run → Toolshop → -Dgroups=smoke"] --> C
  end
  subgraph NW["nightly-regression.yml"]
    direction LR
    R["regression × 3 shards<br/>Chromium · Firefox · WebKit<br/>(+ failure controls C1, C2 in shard 1)"] --> M["merge-reports<br/>HTML + JSON"] --> S["summary<br/>verdict · commit status · badge ·<br/>release gate GO / NO-GO"]
    P["performance (API)<br/>N4 alone on its Toolshop<br/>+ k6, same budget"] --> M
    RJ["regression-java<br/>full suite (+ failure controls C1, C2)"] --> S
    S --> D["deploy-report<br/>landing page · TS report · Java report ·<br/>badges, master only"]
  end
```
The nightly's GitHub Pages site, built by the `summary` job because only it has both languages' results:
- `/` a **landing page** (`scripts/pages-site.mjs`, from the summary's data): the verdict, both lanes with their
  counts and links, TypeScript vs Java per test ID, failed tests with their failed and not-run steps, flaky tests and the
  nightly history. Both README
  badges open it.
- `/typescript/` the merged Playwright HTML report; `/java/` the Java results as the same kind of Playwright HTML
  report: `scripts/java-report.mjs` turns the scenario logs (every attempt, step, hook, duration and error, written by
  `com.showcase.report.ScenarioLog`, and what each step did, recorded by `ActionLog`) and the traces of failed attempts
  into a Playwright blob report, and
  `playwright merge-reports` renders it with the standard HTML reporter. Same list, filters, search, step tree,
  errors and trace viewer as TypeScript; a scenario that passed on a rerun shows as flaky. Also an artifact
  (`java-report`) on every run.
- On every page the same **navigation bar** (`scripts/site-nav.mjs`): a back button one level up and a breadcrumb up
  to the README (README › Nightly results › TypeScript or Java report › a test › its trace); the reports also link
  "About the project" (the results page has it in its intro line). In a report, the list goes back to the results page and a test back to the list with its search kept; the
  trace viewer goes back to its test. `pages-site.mjs` builds it into the results page; the workflow adds it to both
  reports and their trace viewers after `report-lightbox.mjs`. Its links to the results page and the README are
  absolute, so a report downloaded as an artifact has them too.
- **Requirements traceability** on the landing page: each requirement (the risk table of
  [test-strategy.md](test-strategy.md#2-risk-based-prioritisation), R1, R2, …) with its tests' latest result in both
  languages, and `/xray/xray-typescript.json`, `/xray/xray-java.json`: the same run in Xray's JSON import format, one
  Test Execution per language (`scripts/export-xray.mjs`, [ADR 0016](decisions/0016-xray-export-and-traceability.md)).
- **Quality KPIs** right below the verdict ([ADR 0018](decisions/0018-quality-kpis-from-pipeline-data.md)): four
  tiles (PR feedback, flaky nightlies, caught before master, TS ↔ Java drift, over 30 days) and the charts behind them
  as inline SVG: PR feedback per day against its target, where red runs were stopped, the nightlies of the window,
  the IDs by language (`scripts/kpis.mjs`; the PR gate's runs from the GitHub API by `scripts/pr-feedback.mjs`). Inputs
  in `kpis.json`, three README badges (`kpi-feedback.json`, `kpi-flake.json`, `kpi-drift.json`). A missing input
  leaves its tile "not measured".
- `badge.json`, which the "nightly tests" badge reads (shields.io endpoint): all test runs of both languages, coloured
  like the verdict (green passed, yellow passed with flaky, red failed); `streak.json` and `history.json` (below).
**Merging:** a ruleset on `master` makes the PR pipeline a real gate: every change goes through a pull request, and
`smoke (TypeScript)`, `smoke (Java)` and `test verdict / PR smoke` must pass before it merges (no bypass, also not for
admins). The nightly is not required: it runs after merge.

Every test job has its own Toolshop; every job has a timeout of at most 60 minutes. `summary` and `merge-reports` run even when a
lane fails (`!cancelled()`), so a red run still shows which IDs failed in which language.

Two infrastructure hiccups seen in six back-to-back nightlies (2026-11-18) are absorbed so they cannot turn a green
test run red or stall it:
- **Browser install:** `playwright install --with-deps` waits on the Ubuntu package mirror, which once took 29 minutes
  instead of one. [`scripts/install-browsers.sh`](../scripts/install-browsers.sh) gives each attempt 8 minutes and
  tries 3 times, each retry on another Ubuntu mirror (retrying the same slow mirror only crawled on). Between attempts
  it stops the leftover `apt-get` (it outlives the timeout and holds the dpkg lock); apt's download cache means a retry
  fetches only what is still missing. The packages themselves (140 MB of .deb files for three browsers, 22 MB for
  Chromium) are kept in the Actions cache by [`install-browsers`](../.github/actions/install-browsers/action.yml), keyed
  by Ubuntu release, browsers and Playwright version, so a normal run fetches nothing from the mirror and only the
  package index (4 MB, seconds) still comes from it. Every job, the Java lane included, installs browsers through that
  action (an architecture test enforces that).
- **Report merge:** artifact storage once failed one blob download even after the action's own retries, although the
  blob downloaded fine minutes later. `merge-reports` tries once more after a minute.

| Artifact | From | Contents |
|---|---|---|
| `playwright-report` / `regression-report` | PR / nightly | HTML report with traces, screenshots and video on failure |
| `ts-results` | PR, nightly | Playwright JSON, input for the summary |
| `java-report` | nightly | The Java results as a Playwright HTML report |
| `junit-reports` / `junit-reports-nightly` | PR / nightly | Surefire XML and scenario log, input for the summary |
| `junit-reports-control` | nightly | The same for the failure controls C1 and C2 |
| `junit-reports-traces` / `junit-reports-nightly-traces` | Java failure only | Playwright traces of the failed Java tests |
| `blob-report-<shard>`, `blob-report-control`, `blob-report-performance` | nightly | Results of each shard and of the failure controls, merged by `merge-reports` |
| `k6-summary` | nightly | k6's summary of the same load and budget as N4 (`k6-summary.json`, console output) |
| `xray-import` | nightly | The run in Xray's JSON import format: `xray-typescript.json`, `xray-java.json` |
| `release-attestation` | nightly (90 days) | The release decision (`release-attestation.json`): GO or NO-GO, every check, the tested commit, the pinned Toolshop, the policy's hash and the SHA-256 of each result file judged |
| `visual-baselines-report` | `update-snapshots` label | HTML report of the baseline run |

**Nightly mechanics:** each shard boots its own Toolshop (no shared data between shards) and writes a blob report.
A merge job turns the blobs into one HTML report, and runs on `master` publish it to GitHub Pages (`/typescript/`). The `setup` login
project only runs in shards that contain UI tests. A PR that changes the workflow runs it without publishing.

**Local runs** default to Chromium. Firefox and WebKit are opt-in (`ALL_BROWSERS=1`), because Playwright's Firefox
failed to start on the Windows 11 dev machine (SxS error, `mozglue`), and cross-browser coverage is a CI concern.

## PR impact comments
`pr-impact.yml` runs on every PR push, next to the smoke tests, and keeps two comments on the PR up to date
([ADR 0014](decisions/0014-pr-impact-comments.md)). Neither needs Toolshop or a browser; neither gates the merge.

**1. Scenarios this PR can affect** (`scripts/pr-impact.mjs`, model in `scripts/impact/model.mjs`)
- From each changed line to its code unit: a step definition, a page method, a module locator (a constructor's
  `this.x = …` belongs to `x`), an API resource method, a fixture, a data builder, a helper. Comment, blank and
  import lines are left out, so a comment-only PR affects nothing.
- From a unit to every unit that uses it, recursively: by name, made precise by declared types (a fixture's class,
  `this`, `readonly ui: CheckoutModule`, Java fields and accessor return types). An unknown receiver counts the member
  on every class the file can reach: a scenario too many, never one too few.
- From the step definitions reached to every scenario step whose sentence they match (Scenario Outlines per Examples
  row). A changed feature line marks its scenario; a reworded step or step definition that no longer matches is a
  warning (it would be undefined).
- Files every run depends on mark every scenario of their language: `playwright.config.ts`, `package.json`,
  `src/tags.ts`, `src/config/env.ts`, the failure reporting (`src/fixtures/not-run.ts`, `evidence.ts`,
  `not-run.hooks.ts`), the sign-in setup (browser scenarios), `java/pom.xml`, `RunCucumberTest`, `Hooks`,
  `ScenarioLog`, `ActionLog`, `ActionAgent`, `Env`.
- The comment lists, per feature, each scenario with its affected steps, why (the chain of code), the language, the
  tier and whether this PR's smoke runs it; then the spec tests (N1, N2) the change reaches, and the command to run the
  nightly-only scenarios on the branch.

**2. Structure check** (`scripts/pr-structure.mjs`)
- The static checks, each with its first error: architecture rules (N3), `typecheck`, Java `test-compile` (with
  Spotless), the Java dry run, `check:tags`, `check:steps`.
- **Dependency cycles, whole repository:** every file under `src/`, `tests/` and `java/src/test/java`, found by
  walking the folders, so a new file or subfolder is checked without being registered anywhere. A file depends on what
  it imports (TypeScript) or on every class it names in its code (Java: imports and same-package classes; comments and
  strings are left out). Any cycle fails, and each is marked new in this PR or already on the base branch. The same
  check is an architecture rule (`N3: TypeScript imports and Java class references are acyclic`), so a cycle fails
  the PR gate in either language.
- **Layer direction, whole repository:** every dependency must point down, steps → fixtures → pages → data →
  modules/api → config (by folder in both languages, subfolders included); one that points up, e.g. a page that uses a
  step, is listed with ⚠️ and marked new in this PR or already there. This catches a loop between layers even where no
  single file cycle exists. Advisory: it does not fail the gate.
- **Dependencies added by this PR:** each new dependency with its layers, ✅ when it points down, ⚠️ when it points up
  or closes a cycle. How many files a change reaches is not counted: the first comment already lists the scenarios and
  steps it affects.

Locally: `node scripts/pr-impact.mjs --base origin/master` prints the first comment for the current branch.

## Pipeline summary
Both workflows end with a `pipeline summary` job (`scripts/pipeline-summary.mjs`). It reads the Playwright JSON
results and the Surefire XML reports and writes the run page's job summary:
- a **verdict** on top, one of three:

  | Verdict | When | Shown as |
  |---|---|---|
  | ✅ Passed | no failed and no flaky test | green box |
  | ⚠️ Passed with N flaky tests | every test passed, but some only on a retry (both suites retry a failed test twice in CI and never locally: `retries` in `playwright.config.ts`, Surefire reruns in the `ci-retries` profile of `java/pom.xml`; an architecture test keeps the two equal) | gold box, gold result node with a green border |
  | ❌ Failed | any test failed, or a lane's job failed | red box |

  A flaky test does not fail the run, but it is never silent: each one is listed under **Flaky tests** with its ID,
  browser, file and line, its attempts (❌ → ✅, ⏱️ = timed out) and the first error, and it gets a warning annotation
  on the run page and in the PR's checks. The HTML report's Flaky tab has the traces of the failed attempts.

  The verdict is also posted as a **commit status** (`test verdict / PR smoke`, `test verdict / nightly`): a green
  check with "✅ Passed: no failed and no flaky tests", a green check with "✅ Passed · ⚠️ 2 flaky: S5 firefox, A7
  api", or a red cross with "❌ Failed: …". It shows next to the commit (commit list, branch list) and in the PR's
  checks, linked to the run (not for a PR from a fork, whose token is read-only: there the verdict stays in the run's
  summary, as the PR impact comments do). The Actions run list itself cannot show it: there GitHub draws only the run's own
  result (passed or failed) and a title fixed when the run starts.
- **What failed**, right under a red verdict: each failed job (linked), its failed step and the errors it reported
  (read from the run's jobs and their annotations by the "Collect failed jobs" step).
- **Not run is not passed.** The summary job lists the tests the run planned (`playwright test --list` for the same
  suite and projects) and marks every planned test without a result as ⛔ not run, per ID, in the diagram, the
  verdict, the commit status and the badge. A job that dies before its tests (e.g. a browser install) therefore turns
  its IDs ⛔, not ✅, and the run red. Java writes no results when its job dies early; it runs the same A/U/S IDs as
  TypeScript (ADR 0009), so those show ⛔ not run in the Java column.
- **A skip in CI counts as not run.** The only skips are for the public demo (`@admin`, `@own-toolshop`), which CI never
  uses; a skip in CI means a test silently did not run (e.g. a wrong `BASE_URL`), so it turns the run red.
- **No list, no "Passed".** If the planned-test list cannot be made, the summary cannot see tests that never ran: the
  verdict is ⚠️ Unverified (yellow badge, status says so) instead of ✅ Passed.
- **A rerun is not a fresh pass.** "Re-run failed jobs" gives the run a new attempt, and its verdict replaces the
  commit status. So the summary keeps each earlier attempt's jobs: if one failed, a passing attempt says ⚠️ Passed on a
  rerun ("Passed on attempt 2 (attempt 1 failed: … at "Start Toolshop")"), the badge turns yellow and the run does
  not count as clean. A failed attempt stays failed in `history.json` (one entry per run, the first one wins).
- **Clean streak.** On `master`, the nightly adds its verdict to `history.json` on Pages (read back from there on the
  next run; `scripts/nightly-history-seed.json` holds the runs before it existed) and publishes `streak.json`, the
  README's "clean nightlies" badge: passed runs in a row, the stability criterion of roadmap §5. Each entry also keeps the run's counted
  test runs, flaky ones and whether the failure controls were caught, for the KPIs. Only a 404 (nothing published
  yet) starts from the seed: if the published history cannot be read (an outage after retries, a broken file), the
  site is not published that night, so up to 90 nightlies are never replaced by the seed. The reports stay artifacts
  of the run.
- The Actions run list shows only each job's result: a run with a flaky test is ✅ there. The verdict is in the
  summary, the commit status and the badges.
- **Release gate** ([ADR 0019](decisions/0019-release-gate-and-attestation.md)). After the verdict,
  `scripts/release-gate.mjs` checks the run against `release-gate.json`: verdict `passed`, no failed, flaky or not-run
  test, every test of a P1 or P2 requirement passed in each language it runs in, N1–N5 passed, every scenario in both
  languages. The decision is the commit status `release gate / nightly`, a section of the job summary, the artifact
  `release-attestation` and, from `master`, `/release-attestation.json` on the site. A flaky night passes the verdict
  but is NO-GO here, on purpose.
- a **Mermaid diagram of the run**: the TypeScript and Java lanes with their counts; the setup nodes follow the job
  result, the result node the verdict above (so a nightly whose tests failed is red even though its report merge
  succeeded);
- a **table per test ID** with TypeScript and Java results side by side and whether the ID runs in both;
- a **Failed tests** table (when a test failed on every attempt): per test its ID, where it ran, the Gherkin step
  where it failed with the error, and each step after it, which did not run. TS reads the `failed step` and `not run`
  annotations that `src/steps/not-run.hooks.ts` adds; Java reads the steps from the scenario log (`scenarios.jsonl`
  next to the Surefire XML, written by `com.showcase.report.ScenarioLog`), where Cucumber marks the steps after a
  failure as skipped. Surefire's XML is not enough: with CI reruns on it drops the output of passed tests
  ([ADR 0013](decisions/0013-failures-stay-failures.md)).

Java reports carry display names (`U6: ...`, `S2: ... › gift-card`) via Surefire's phrased names, so both sides are
matched by test ID. Every A, U and S ID must appear in both columns: the parity architecture test (and the
tier check in `check:tags`) enforce that before any
test runs ([ADR 0009](decisions/0009-every-journey-in-both-languages.md)).

## Gherkin features
Scenarios moved to Gherkin (`features/`, [ADR 0012](decisions/0012-gherkin-features-with-layered-steps.md)) run in
both lanes. TypeScript: `npx bddgen` generates them into `tests/features/` before Playwright runs; the npm scripts
and `scripts/run-suite.mjs` do it themselves, and an architecture test makes every workflow step that calls
`playwright test` directly run `bddgen` first. Java: `com.showcase.RunCucumberTest` runs the same files with
Cucumber-JVM, inside the normal `mvnw test` (Cucumber tags are JUnit tags, so `-Dgroups=smoke` selects them).

## Tags and suites
- `src/tags.ts` defines every tag and suite. Specs use `Tag.*` (a typo is a compile error). CI and npm scripts pass
  only a suite name (`SUITE=pr`), and `playwright.config.ts` turns it into `grep`/`grepInvert`, adding `@setup`
  where a login is needed.
- **Tiers:** every test has exactly one of `@smoke` (PR gate), `@regression` (nightly), `@setup`, `@seed`, `@control`
  (the failure controls: a separate nightly step only).
  **Kinds** are optional: `@negative`, `@e2e`, `@a11y`, `@visual`, `@architecture`, `@performance`, `@admin`,
  `@own-toolshop` and `@logged-out` (starts without the shared signed-in session). An `@admin` test signs in as the
  seeded admin or can change catalogue or orders; an `@own-toolshop` test needs our own Toolshop, e.g. its background
  jobs (S5). Both are skipped against the public demo (`ownToolshopOnly`: a fixture in `src/fixtures/index.ts`, a hook
  in Java's `Hooks`).
- **Failures:** a failing test stays a failure; there are no known-issue markers or expected failures
  ([ADR 0013](decisions/0013-failures-stay-failures.md)). Every report lists the failed step and the steps after it
  as not run.
- **Failure controls (C1, C2):** `features/control/api-failure.feature` (C1, an API failure, project `api`) and
  `ui-failure.feature` (C2, a UI failure with its screenshot, project `chromium`), tier `@control`, fail on purpose
  every night so the reports show real failures. Shard 1 runs them after the regression run (`SUITE=control`, own
  blob report, merged into the HTML report) and the Java job runs them after the full suite
  (`-Dgroups=control -DexcludedGroups=`, own reports); both steps are `continue-on-error`. Every other suite and Maven
  run excludes them (`src/tags.ts`, `pom.xml` `excludedGroups`), and the summary shows them in their own "Failure
  controls (not counted)" section, outside the verdict, the counts, the badge and the streak.
- **Failure screenshots:** a UI step that fails gets a full-page screenshot taken at that step and attached to it, in
  both languages (`src/fixtures/evidence.ts` from the AfterStep hook; Java `Hooks` `@AfterStep`, stored by
  `ScenarioLog` and attached by `scripts/java-report.mjs`). Playwright's own end-of-test screenshot is off. After each
  report is built, `scripts/report-lightbox.mjs` adds a viewer: a click on a screenshot opens it enlarged, with a
  download button, `scripts/report-fonts.mjs` names readable fonts (also in the trace viewers and on the results page;
  without it, errors and code use the browser's default `monospace`, which is hard to read on East Asian systems), and
  `scripts/report-step-colors.mjs` styles the step tree: every step title in bold, coloured
  like its icon (passed green, failed red, not run in a readable gray), from Before Hooks to After Hooks, nested
  steps included. Playwright's own `error-context.md` (the error again, plus a text snapshot of the page) is left
  out by `src/reporters/no-error-context.ts`, listed before the other reporters, since Playwright has no option for
  it: the evidence is the screenshot, in both languages. Traces, for browser tests only in both languages:
  TypeScript records one on the first retry of a failed test, Java one for every failed attempt; the failure controls
  run without retries, so with `SUITE=control` TypeScript keeps the failed run's trace and C2 has its trace in both
  reports. API tests (the `api` project, C1 too) record none, nor do Java's API scenarios, which open no browser (it
  opens on a scenario's first page use): their trace would show an empty page and
  the request, and the error already says what was expected and what came back. A trace still lists Playwright's
  "error-context" attachment among its actions (the trace is closed before the reporter can take it out). TypeScript
  also keeps a video of a failed UI test; Java has none. In the reports, a trace's thumbnail opens the trace viewer;
  only links to an image open the screenshot viewer.
- **IDs:** every test title (except setup/seed) starts with an ID from [test-plan.md](test-plan.md), e.g. `U6: ...`.
- `npm run check:tags` lists all tests without a browser and prints the count per tag. It fails on unknown tags, a
  missing or duplicate tier, or a missing/unknown ID. Java runs the same feature files, so the check covers both.

## Visual baselines
Committed baselines are `*-chromium-linux.png` from the pinned, seeded Toolshop. To refresh them, add the
`update-snapshots` label to a PR. Commits pushed with `GITHUB_TOKEN` do not start new runs, so push any commit
afterwards to re-run the PR gate. The PNG diff in the PR is the review step
([ADR 0004](decisions/0004-visual-baselines-from-ci.md)).

## Architecture tests
`tests/architecture/` (project `architecture`, run in the static stage in about a second) fails when:
- a workflow that pushes commits could trigger itself: it must not run on `push`, `workflow_run` or
  `repository_dispatch`; it must keep `GITHUB_TOKEN`, remove its trigger label, and have a concurrency group
- `workflow_run` triggers form a cycle, or a step starts or re-runs a workflow
- a local action reference points to no action
- composite actions, npm scripts, Playwright project dependencies, TypeScript imports or Java class references form a
  cycle
- a job has no `timeout-minutes` ≤ 60, or a shell step uses `while`/`until` instead of a bounded `for … in $(seq …)`
- a step installs browsers with `playwright install` (npx or the Java CLI) instead of the bounded, cached
  `install-browsers` action
- a step runs Playwright directly without running `bddgen` first
- a module contains an action, a step creates a locator, a page or module file breaks the naming, or a hand-written
  `*.spec.js` sits in `tests/` (layers)
- an A/U/S/C ID exists in only one language, or the test plan's "Java" column disagrees with `java/` (parity)
- the two suites retry differently in CI or at all locally, or use different Playwright minors

See [ADR 0008](decisions/0008-architecture-tests.md) for what they found on their first run.
