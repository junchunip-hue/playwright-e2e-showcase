# Playwright E2E Showcase

[![PR Smoke Tests](https://github.com/junchunip-hue/playwright-e2e-showcase/actions/workflows/pr-smoke.yml/badge.svg)](https://github.com/junchunip-hue/playwright-e2e-showcase/actions/workflows/pr-smoke.yml)
[![Nightly tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fjunchunip-hue.github.io%2Fplaywright-e2e-showcase%2Fbadge.json&label=nightly%20tests&logo=githubactions&logoColor=white)](https://junchunip-hue.github.io/playwright-e2e-showcase/)
[![Clean nightlies](https://img.shields.io/endpoint?url=https%3A%2F%2Fjunchunip-hue.github.io%2Fplaywright-e2e-showcase%2Fstreak.json&logo=githubactions&logoColor=white)](https://junchunip-hue.github.io/playwright-e2e-showcase/#history)

[![PR feedback](https://img.shields.io/endpoint?url=https%3A%2F%2Fjunchunip-hue.github.io%2Fplaywright-e2e-showcase%2Fkpi-feedback.json)](https://junchunip-hue.github.io/playwright-e2e-showcase/#kpis)
[![Flaky nightlies](https://img.shields.io/endpoint?url=https%3A%2F%2Fjunchunip-hue.github.io%2Fplaywright-e2e-showcase%2Fkpi-flake.json)](https://junchunip-hue.github.io/playwright-e2e-showcase/#kpis)
[![TS-Java drift](https://img.shields.io/endpoint?url=https%3A%2F%2Fjunchunip-hue.github.io%2Fplaywright-e2e-showcase%2Fkpi-drift.json)](https://junchunip-hue.github.io/playwright-e2e-showcase/#kpis)

A test automation framework built the way I would set it up in a real team. Every scenario is written **once, as a
Gherkin feature**, and run by two suites: **Playwright + TypeScript** (playwright-bdd) and **Playwright for Java**
(Cucumber-JVM on JUnit 5). It targets the open-source [Toolshop](https://practicesoftwaretesting.com) demo shop.

**At a glance:** 34 feature scenarios (41 test cases with Scenario Outline examples, plus the failure controls C1 and C2)
run in both languages · 87 TypeScript test cases including quality, architecture, API performance and API security
checks: 125 runs a night (123 test runs, browser tests on Chromium, Firefox and WebKit, + 2 sign-in setups, one per shard with browser
tests) · one verdict per run: ✅ passed, ⚠️ passed with flaky (or only on a rerun), ❌ failed.

The "nightly tests" badge above is the latest nightly's count of runs in both languages (125 TypeScript, including the
sign-in setups, + 41 Java = 166), coloured like its verdict. On top of that run the failure controls C1 (API) and C2 (UI),
which fail on purpose and are never counted: the TypeScript and the Java report each list them as their failed tests,
and the results page shows them right below the two lanes. The "nightly tests" and "clean nightlies" badges open the
nightly's results page: the verdict, the quality KPIs, the count split by language with the TypeScript report and the
Java report (both Playwright HTML reports, in the same format), the failure controls, TypeScript vs Java per test ID,
and the history.

**Quality KPIs** (the second row of badges; [results page](https://junchunip-hue.github.io/playwright-e2e-showcase/#kpis),
[ADR 0018](docs/decisions/0018-quality-kpis-from-pipeline-data.md)): PR feedback time, flaky nightlies, red runs caught
before `master` and TypeScript ↔ Java drift, with their 30-day charts, recomputed by every nightly from the pipeline's
own data.

<p align="center">
  <img src="docs/images/checkout-journey.webp" width="720"
       alt="U6 checkout journey: product page, cart, sign-in, saved billing address, cash on delivery, order confirmation with invoice number">
  <br><sub>U6 as the test drives it, from the screencast of a real run's Playwright trace (Chromium; loading frames cut, slowed to read).</sub>
</p>

**Status:** done by its own [definition](docs/roadmap.md#5-definition-of-done): every P1/P2 risk covered, every demo
technique shown, five clean nightlies in a row in both languages. A flaky S2 on 2026-11-19 (a test race, fixed in
[#27](https://github.com/junchunip-hue/playwright-e2e-showcase/pull/27)) reset that count the same day it was first
met; it was earned again with nightlies #40–#53. Since then every scenario moved to shared Gherkin features
([ADR 0012](docs/decisions/0012-gherkin-features-with-layered-steps.md)), with a clean nightly after each step. The
"clean nightlies" badge above keeps counting after every nightly (the runs are in its `history.json`). Next steps are
in the [roadmap](docs/roadmap.md#6-what-comes-next). Test IDs (A = API, U = UI, S = journey, N = non-functional, C = control) and
why some numbers are missing are explained in the [test plan](docs/test-plan.md#how-ids-work).

## The 3-minute tour

**1. A journey that reads like the story it tests:** [`features/journeys/checkout.feature`](features/journeys/checkout.feature),
one file that both the TypeScript and the Java suite run
```gherkin
Scenario: U6: new customer buys an in-stock product with cash on delivery
  Given a newly registered customer                  # arrange via API: fresh data, no shared state
  And a product that is in stock
  When I open that product's page                    # act via UI; each sentence names the page it acts on
  And I add it to the cart on the product page
  Then the cart badge shows 1
  When I review the cart
  And I sign in as that customer at the checkout's sign-in step
  And I confirm my saved billing address             # the app fills in and looks up the saved address
  And I pay with "cash-on-delivery"
  Then that customer's invoice exists at the cart total   # assert via API
  And the invoice is billed to the customer's country
```

**2. Each sentence goes down the same layers in both languages**
([ADR 0012](docs/decisions/0012-gherkin-features-with-layered-steps.md)); an architecture test keeps every layer to its job.

```mermaid
flowchart LR
  F["Feature<br/>(the shared story)"] --> S["Steps<br/>(one sentence, one call)"]
  S --> P["Pages<br/>(user actions, waits)"]
  S --> A["API client<br/>(requests, contracts)"]
  P --> M["Modules<br/>(locators only)"]
```
Folders, TypeScript · Java: `features/` (shared) → `src/steps` · `steps/` → `src/pages` · `pages/` and `src/api` · `api/`
→ `src/modules` · `modules/` (Java under `java/src/test/java/com/showcase/`).

| Layer | `I pay with "cash-on-delivery"` in TypeScript | … and in Java |
|---|---|---|
| Step | [`checkout.steps.ts`](src/steps/checkout.steps.ts): `ctx.invoiceNumber = await checkoutPage.pay(paymentFor(method))` | [`CheckoutSteps.java`](java/src/test/java/com/showcase/steps/CheckoutSteps.java): `ctx.invoiceNumber = checkoutPage().pay(Payments.forMethod(method))` |
| Page | [`checkout.page.ts`](src/pages/checkout.page.ts) `pay()`: enter details, payment check, place the order, wait for `POST /invoices` | [`CheckoutPage.java`](java/src/test/java/com/showcase/pages/CheckoutPage.java) `pay()`: the same sequence |
| Module | [`checkout.module.ts`](src/modules/checkout.module.ts): `finish`, `paymentSuccess`, `orderConfirmation` | [`CheckoutModule.java`](java/src/test/java/com/showcase/modules/CheckoutModule.java): the same locators |

API scenarios read the same way; the API client stands in for the page
([`features/api/`](features/api/), steps in [`src/steps/api/`](src/steps/api/)).

**3. Quality beyond "it works"**
- Every API response is checked against a schema ([`src/api/schemas.ts`](src/api/schemas.ts), Java: [`Contracts.java`](java/src/test/java/com/showcase/api/Contracts.java)).
- A failing test stays a failure: no "known issue" markers, no expected failures. A failed scenario shows, in every
  report, the steps that passed, the one step that failed, and each step after it as not run (TypeScript report,
  Java report, run summary and results page). The fix goes into the test or the product until everything passes
  ([ADR 0013](docs/decisions/0013-failures-stay-failures.md)).
- A UI step that fails carries its evidence: a full-page screenshot taken at that step and attached to it, in both
  languages ([`evidence.ts`](src/fixtures/evidence.ts), Java [`Hooks.java`](java/src/test/java/com/showcase/steps/Hooks.java)).
  In the report a click on it opens it enlarged, with a download button. An API step has no page, so no screenshot:
  its error shows the expected and received values. A failed UI test also has its Playwright trace; API tests record
  none, in either language. Playwright's extra `error-context.md` download is left out
  ([`no-error-context.ts`](src/reporters/no-error-context.ts)). One difference is left: TypeScript also keeps a video of
  a failed UI test, Java records none.
- Every step opens in both reports to what it did: browser actions, API requests and assertions, each with its target,
  duration and line of code. Playwright Test records them in TypeScript,
  [`ActionLog.java`](java/src/test/java/com/showcase/report/ActionLog.java) in Java, without logging code in steps or
  pages.
- To show failures and their evidence every night, two failure controls fail on purpose at step 2 of 4, in both languages, with steps 3 and 4
  listed as not run: C1 an API test ([`api-failure.feature`](features/control/api-failure.feature)), C2 a UI test with
  its screenshot ([`ui-failure.feature`](features/control/ui-failure.feature)). They appear in the reports as real
  failures and are left out of the verdict, the counts and the badge
  ([results page, "Failure controls"](https://junchunip-hue.github.io/playwright-e2e-showcase/#control)).
- Network mocking shows what a customer sees when the backend is slow or fails ([`resilience.feature`](features/journeys/resilience.feature), mocking in [`network.page.ts`](src/pages/network.page.ts)).
- Accessibility (axe, WCAG 2.1 AA) and visual regression run in [`tests/quality/`](tests/quality/).
- The API has a latency budget: every night, alone on its own Toolshop, 20 concurrent users browse the catalogue API
  and N4 fails when p95 latency or the error rate exceeds [`performance/budget.json`](performance/budget.json); k6
  runs the same load from the same budget ([`api-latency.spec.ts`](tests/performance/api-latency.spec.ts),
  [`catalogue.k6.js`](performance/catalogue.k6.js), [ADR 0015](docs/decisions/0015-api-performance-gate.md)).
- API security hygiene (N5): error bodies reveal no internals, sign-in does not tell which accounts exist, tokens are
  signed, short-lived and revoked on sign-out, forged tokens and credentialed cross-site requests are refused
  ([`api-security.spec.ts`](tests/security/api-security.spec.ts)). What Toolshop gets wrong (account enumeration through
  registration and password reset, among others) is a [finding](docs/test-plan.md#findings), not a green test with an
  exception ([ADR 0020](docs/decisions/0020-api-security-hygiene.md)).
- The full suite runs nightly on Chromium, Firefox and WebKit.
- **Release gate:** every nightly then decides GO or NO-GO for its commit under a written policy,
  [`release-gate.json`](release-gate.json): a clean verdict (a flaky night is NO-GO), every test of a P1/P2 requirement
  passed in both languages, N1–N5 passed. The decision is a commit status and
  [`release-attestation.json`](https://junchunip-hue.github.io/playwright-e2e-showcase/release-attestation.json): the
  checks, the tested commit, the pinned Toolshop, the policy's hash and the SHA-256 of every result file it judged
  ([ADR 0019](docs/decisions/0019-release-gate-and-attestation.md)).

**4. A pipeline that guards itself**
- Tags and suites live in one registry ([`src/tags.ts`](src/tags.ts)); Gherkin tags are the tiers, and every scenario
  title carries its test-plan ID, checked by `npm run check:tags` for both languages at once.
- [Architecture tests](tests/architecture/) fail if a workflow could trigger itself, a dependency loops, a job could
  hang, a step creates a locator, or the test plan and the two languages disagree.
- One code style for everyone, applied by tools, not by review: Spotless (Java) and Prettier with ESLint's import order
  (TypeScript, Gherkin). `npm run format` fixes it all; a pre-push hook and the PR gate check it
  ([coding rules](docs/coding-rules.md)).
- One sentence per action: the [step catalogue](docs/steps.md) lists every step by the page it acts on, generated from
  the code; the PR fails if it is stale, a step is unused or exists in one language only.
- Every scenario runs in a TypeScript lane and a Java lane. A missing step fails the PR in either language: `bddgen` for
  TypeScript, a Cucumber dry run over every feature for Java. A summary on each CI run compares the lanes per test ID
  and lists every failed test with its failed and not-run steps (see "How it runs").
- Every PR shows what else it can break: a comment lists each scenario, in either language, that uses the changed
  code, with the steps and the chain of code that leads there (`CheckoutModule.finish → CheckoutPage.pay`), its tier and
  whether the PR's smoke runs it; a second comment checks the structure (architecture rules, types, Java compile and dry
  run, dependency cycles and layer direction across the whole repository, and every dependency the PR adds). Both update on every push
  ([ADR 0014](docs/decisions/0014-pr-impact-comments.md)).
- Results reach Jira too: every night the run is exported in Xray's JSON import format, one Test Execution per
  language, each test labelled with the requirements it covers, and the results page shows the requirements
  traceability matrix: requirement, priority, tests, latest result ([`export-xray.mjs`](scripts/export-xray.mjs),
  [ADR 0016](docs/decisions/0016-xray-export-and-traceability.md)).
- Flaky is visible, never silent: both lanes retry a failed test twice in CI, and a test that passed only on a retry
  turns the verdict gold (⚠️ passed with flaky) and is listed by name with its first error, as an annotation and in the
  commit status ([ADR 0011](docs/decisions/0011-retries-and-flaky-tests.md)).
- Browser installs are bounded, retried on other mirrors and served from a package cache, so a slow Ubuntu mirror
  cannot stall a run ([ci.md](docs/ci.md#workflows)).

## How it runs

```mermaid
flowchart LR
  subgraph PR["Every pull request: two lanes in parallel, each with its own Toolshop"]
    direction LR
    S["Static: lint · format · types ·<br/>tags · step catalogue ·<br/>architecture + parity"] --> TS["TypeScript: API + Chromium<br/>smoke · a11y · visual"]
    J["Java: step dry run of every feature ·<br/>Cucumber-JVM smoke (same features)"]
    TS --> SUM["Summary: verdict ✅ ⚠️ ❌ · run diagram ·<br/>failed and flaky tests · TS vs Java per ID<br/>+ commit status"]
    J --> SUM
    IMP["Impact (static, two PR comments):<br/>scenarios and steps the change can affect ·<br/>structure check"]
  end
  subgraph N["Nightly 02:00 UTC"]
    direction LR
    SH["TypeScript: 3 shards ×<br/>Chromium, Firefox, WebKit"] --> M["Merged HTML report"] --> NS["Summary: verdict<br/>+ commit status"]
    PF["N4 API performance:<br/>own job, own Toolshop<br/>+ k6, same budget"] --> M
    NJ["Java: every feature"] --> NS
    C["Failure controls C1 (API), C2 (UI),<br/>both languages (fail on purpose,<br/>not counted)"] -.-> NS
    NS --> P["GitHub Pages: results page,<br/>TS report, Java report, badges"]
  end
  L["PR label<br/>update-snapshots"] --> B["Regenerate visual baselines<br/>and commit to the PR"]
```

Every run ends with a summary on its Actions page: one verdict, the run as a diagram, every failed test with the step
where it failed and the steps that did not run, every flaky test by name, TypeScript vs Java per test ID, and the failure
controls C1 and C2 (not counted). The verdict is also posted as a commit status (`test verdict / nightly`), and the
nightly's lands on its [results page](https://junchunip-hue.github.io/playwright-e2e-showcase/) with both reports and
the history.

<p align="center">
  <img src="docs/images/pipeline-summary.png" width="760"
       alt="Pipeline summary of nightly 44511396786: Passed with 1 flaky test, run diagram with the TypeScript result node gold, and the flaky table naming S2 on Firefox with its attempts and first error">
  <br><sub>Nightly 44511396786, rendered from its results by the same summary script (top part): it passed, but S2
  failed once on Firefox and passed on the retry, so the verdict is gold and the test is listed with its first error.
  That flake was a test race, fixed in <a href="https://github.com/junchunip-hue/playwright-e2e-showcase/pull/27">#27</a>.
  The run predates the Gherkin features: S2 lived in <code>tests/e2e/payments.spec.ts</code> then and is now in
  <code>features/journeys/checkout.feature</code>.</sub>
</p>

<details>
<summary>The three verdicts, from three real nightlies</summary>
<p align="center"><img src="docs/images/verdicts.png" width="760"
  alt="Three run summaries: Passed (green), Passed with flaky (gold result node), Failed (red TypeScript lane after a shard could not install its browsers)"></p>
<sub>Rendered from each run's results by the same summary script. Passed: 44526643813. Passed with flaky: 44511396786.
Failed: 44520009695, where one shard could not reach any Ubuntu mirror to install its browsers, so no test failed but
the TypeScript lane did. That run itself still said "Passed": it exposed the bug fixed in
<a href="https://github.com/junchunip-hue/playwright-e2e-showcase/pull/28">#28</a>, and is shown here as scored since.</sub>
</details>

| Layer | IDs | What it proves | Where |
|---|---|---|---|
| API | A0–A9 | Contracts, auth, registration rules, invoice access, catalogue filters, payment check, admin publishing (A10/A11 removed: [test plan](docs/test-plan.md#findings)) | [`features/api`](features/api/), TS + Java |
| UI | U1–U5 | Login, search (incl. UI = API), cart | [`features/ui`](features/ui/), TS + Java |
| Journeys | U6 (S1), S2–S6 | First purchase, every payment method, admin → customer → admin, guest checkout, returning customer with invoice download, slow or failing backend (network mocking) | [`features/journeys`](features/journeys/), TS + Java |
| Quality | N1, N2 | Visual regression, accessibility (WCAG 2.1 AA) | [`tests/quality`](tests/quality/), TS |
| Performance | N4 | Catalogue API under 20 concurrent users: p95 latency and error rate within budget; k6 on the same budget | [`tests/performance`](tests/performance/), [`performance`](performance/), TS |
| Security | N5 | API hygiene: errors reveal no internals, sign-in does not reveal accounts, tokens are signed, short-lived and revoked on sign-out, forged tokens and credentialed cross-site requests are refused | [`tests/security`](tests/security/), TS |
| Architecture | N3 | Pipeline cannot loop or hang (bounded, cached browser installs), pinned actions with least-privilege tokens, layer rules, no dependency cycle (TS imports, Java classes), TS/Java parity, equal CI retries, same Playwright minor, a consistent release gate | [`tests/architecture`](tests/architecture/), TS |
| Control | C1, C2 | Not product tests: fail on purpose every night to show how an API failure (C1) and a UI failure with its screenshot (C2) are reported; never counted | [`features/control`](features/control/), TS + Java |

Full inventory, with where each ID runs: [docs/test-plan.md](docs/test-plan.md#3-test-inventory).

CI never uses the public demo: it boots its own Toolshop for every run, from a pinned commit and with the Angular CLI of
its UI image pinned too, so results depend only on the code ([why](docs/ci.md#system-under-test)).

## Layout

```
features/       the scenarios, shared by both languages (ADR 0012): api/ (A0–A9), ui/ (U1–U5), journeys/ (U6 = S1, S2–S6),
                control/ (C1 API, C2 UI: fail on purpose, outside the verdict)
src/
  steps/        Gherkin bindings: one sentence → one page method (playwright-bdd); api/ calls the API client;
                hooks that take the failure screenshot, list not-run steps after a failure and label the failure
                controls
  pages/        what a user does on a page (*.page.ts), built on its module; network.page.ts mocks the backend (S6)
  modules/      locators only (*.module.ts)
  api/          API client per resource + zod schemas (types derived from them)
  data/         test data builders (fresh customers per test)
  fixtures/     pages, API client and the scenario context, injected into steps and specs; not-run.ts lists the
                steps after a failed one at the same level; evidence.ts takes the failure screenshot
  tags.ts       tag and suite registry
  a11y/ visual/ reporters/ config/
tests/
  quality/      accessibility and visual regression (N1, N2)
  architecture/ rules about the pipeline and the code itself (N3)
  performance/  the API latency gate (N4)
  security/     API security hygiene (N5)
  auth.setup.ts the sign-in setup: signs the demo customer in once per shard with browser tests
  ui/           the Playwright Test Agents' seed
  features/     generated from features/ by `npx bddgen` (git-ignored)
java/           the same features in Java: RunCucumberTest + steps/ → pages/ → modules/, api/, data/; report/ScenarioLog
                logs every scenario attempt with its steps, hooks and errors for the summary and the Java report;
                report/ActionLog records what each step did, called by ActionAgent (Byte Buddy)
scripts/        suite runner, demo, formatter (format.mjs), step catalogue (step-catalog.mjs), bounded browser
                install, the CI pipeline summary, the Java report (java-report.mjs), the screenshot viewer for both
                reports (report-lightbox.mjs), the step colours (report-step-colors.mjs) and fonts (report-fonts.mjs), the
                site's navigation bar (site-nav.mjs), the nightly's history and results page on GitHub Pages, the Xray
                export and the requirements traceability (export-xray.mjs, traceability.mjs), and the PR impact comments
                (pr-impact.mjs, pr-structure.mjs, impact/model.mjs)
.claude/agents/ Playwright Test Agents (planner, generator, healer) with .mcp.json: an exploration aid; plans land in
                specs/ and become features, never committed generated specs (see specs/README.md)
docs/           strategy, test plan, coding rules, step catalogue (steps.md), CI, Java, roadmap, decisions (ADRs)
.github/        workflows (PR smoke, PR impact, nightly, baselines), shared actions, Dependabot, the PR template
performance/    the N4 latency budget (budget.json) and the k6 script on the same budget
release-gate.json the nightly's release policy, decided by scripts/release-gate.mjs (ADR 0019)
.githooks/      pre-push: code style and step checks (installed by npm install)
docker-compose.yml the pinned Toolshop and both suites' runners (npm run stack, scripts/stack.mjs)
CONTRIBUTING.md how to add a scenario, step by step
CLAUDE.md       guide for Claude Code sessions, local or cloud: what to read, structure, checks, working rules
```

## Run it

```bash
npm install && npx playwright install && cp .env.example .env
npm run test:pr             # what the PR gate runs (API + Chromium)
npm run test:api            # the API features only, no browser
npm run test:architecture   # pipeline/code rules, no browser
npm run test:security       # API security hygiene (N5), no browser
npm run check:tags          # tag counts; fails on unknown tags, missing tier or ID
npm run format              # code style for both languages (Spotless, Prettier, import order); format:check only checks
npm run steps               # rebuild docs/steps.md; check:steps fails on a stale catalogue or an unused step
npm test                    # everything but the failure controls and the agents' seed (Chromium locally; ALL_BROWSERS=1 adds Firefox and WebKit)
npm run report              # open the HTML report
npm run demo                # live demo: U6 in a visible, slowed-down Chromium, trace kept (`npm run demo -- S2` for another ID, `-- C1` / `-- C2` for an API / UI failure)
```
Every npm test script runs `bddgen` first, which turns the features into Playwright tests; after editing a feature or
a step outside these scripts, run `npx bddgen` before `npx playwright test`.

Locally the tests run against the public demo, which other people use too:
- **`@admin` scenarios (A8, S3, S4) and `@own-toolshop` (S5) are skipped** there: they change catalogue or orders, or
  need Toolshop's background jobs, so they run against our own Toolshop only (CI).
- **Visual baselines are per OS and stay local:** CI compares the committed Linux ones. Your first run creates baselines
  for your OS, and the demo's shared data (e.g. new brands in the filter list) can make them stale later. Refresh them
  with `npx playwright test tests/quality/visual.spec.ts --update-snapshots`
  ([why](docs/decisions/0004-visual-baselines-from-ci.md)).

Or everything at once on any Docker host, against the pinned Toolshop instead of the public demo:
```bash
npm run stack               # Toolshop + both suites' PR gate in containers (visual tests stay in CI), then cleans up
```
It runs the same pinned Toolshop as CI and both suites in Playwright's images (ADR 0017), all of the PR gate but the
visual tests, whose baselines belong to the CI runner's fonts; the `Compose stack` workflow
proves it on every change. How the nightly would run on AWS (ECS Fargate, S3, CloudFront):
[reference architecture](docs/aws-reference-architecture.md).

Java (JDK 21+, the same `.env`), see [docs/java.md](docs/java.md):
```bash
cd java
./mvnw exec:java -Dexec.args="install chromium"   # once: the suite downloads no browser by itself
./mvnw test -Dgroups=smoke   # the smoke scenarios (the PR gate)
./mvnw test                  # every feature (nightly), without the failure controls
./mvnw test -Dgroups=control -DexcludedGroups=   # only the failure controls C1, C2: fail on purpose
HEADED=1 SLOW_MO=400 ./mvnw test -Dcucumber.filter.name="U6: .*"   # live demo of one scenario
```

## Read more

| Question | Document |
|---|---|
| How do I add a scenario? | [CONTRIBUTING.md](CONTRIBUTING.md): from test-plan ID to a green PR · rules: [docs/coding-rules.md](docs/coding-rules.md) · existing steps: [docs/steps.md](docs/steps.md) |
| Why is it built this way? | [docs/test-strategy.md](docs/test-strategy.md) |
| What runs, where, and which IDs exist? | [docs/test-plan.md](docs/test-plan.md) |
| How does the pipeline work and protect itself? | [docs/ci.md](docs/ci.md) · on any Docker host: `npm run stack` · on AWS: [reference architecture](docs/aws-reference-architecture.md) |
| Which decisions were made, and why? | [docs/decisions/](docs/decisions/) |
| Where do I see the latest results? | [Nightly results page](https://junchunip-hue.github.io/playwright-e2e-showcase/): verdict, [TypeScript report](https://junchunip-hue.github.io/playwright-e2e-showcase/typescript/) (3 browsers), [Java report](https://junchunip-hue.github.io/playwright-e2e-showcase/java/) (same format), history · each run's summary in [Actions](https://github.com/junchunip-hue/playwright-e2e-showcase/actions): run diagram, failed tests with their steps, TS vs Java per ID ([how](docs/ci.md#pipeline-summary)) |
| What comes next? | [docs/roadmap.md §6](docs/roadmap.md#6-what-comes-next): keep it green, optional S7, ranked candidates, backlog |
| How do the TypeScript and Java lanes stay in sync? | [docs/java.md](docs/java.md) |

## License

[MIT](LICENSE) for the code in this repository. Toolshop, the application under test, is
[testsmith-io/practice-software-testing](https://github.com/testsmith-io/practice-software-testing) under its own
license; the animation and summary images show its UI and results from runs against it.
