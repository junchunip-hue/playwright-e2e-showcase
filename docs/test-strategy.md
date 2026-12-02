# Test Strategy – Toolshop (Practice Software Testing)

> **Why** the tests are built this way. What runs where: [test-plan.md](test-plan.md). How CI works: [ci.md](ci.md).
> Individual decisions with their context: [decisions/](decisions/).

## 1. System under test
- **App:** Practice Software Testing "Toolshop", an e-commerce demo (Angular frontend + Laravel REST API)
- **UI:** https://practicesoftwaretesting.com · **API:** https://api.practicesoftwaretesting.com (Swagger available)
- **CI** runs its own Toolshop instance, pinned and freshly seeded ([ADR 0001](decisions/0001-ci-runs-its-own-toolshop.md)).
  Local runs can target the public demo.

## 2. Risk-based prioritisation
| ID | Journey | Business impact | Change frequency | Priority | Layer | Covered by |
|---|---|---|---|---|---|---|
| R1 | Login / session | High (blocks everything) | Low | P1 | UI smoke + API | U1, U2, A2, A3 |
| R2 | Product search & filter | High (revenue entry point) | Medium | P1 | UI + API consistency | U3, U4, A1, A7 |
| R3 | Add to cart → checkout | Critical (revenue) | Medium | P1 | E2E journey | U5, U6 (S1), S2, S4, S5, S6, A9 |
| R4 | Who may read or change orders and products | High (privacy, integrity) | Low | P1 | API negatives | A6; A10/A11 removed (upstream defect, test plan "Findings") |
| R5 | Registration | Medium | Low | P2 | API rules, data setup | A4, A5 |
| R6 | Admin product management → customer purchase | Medium | Low | P2 | API + journey (own Toolshop only) | A8, S3 |
| R7 | Catalogue stays fast for concurrent shoppers | High (revenue entry point) | Medium | P2 | API performance (own Toolshop) | N4 |
| R8 | Contact form, i18n | Low | Low | Later | – | S7 (optional) |

Each row is a requirement with a stable ID (R1, R2, …): the results page shows each one with the latest result of
its tests, and the Xray export labels each test with it ([ADR 0016](decisions/0016-xray-export-and-traceability.md)).
Every API response is also contract-checked (A0); rendering and accessibility are N1 and N2, the catalogue API's
latency under concurrent users is N4.

## 3. Layers
- **API first:** contracts, validation and negative cases are faster and more stable at API level
  (`features/api`, as Gherkin). Every response is schema-checked ([ADR 0005](decisions/0005-api-contracts-with-zod.md)).
- **UI for what only a browser shows:** navigation, state and rendering (`features/ui`, single pages, as Gherkin).
- **Journeys** (`features/journeys`, as Gherkin) follow one pattern: **arrange via
  API (Given), act via UI (When), assert via UI and API (Then)**. Each step calls one page method
  (`src/pages/*.page.ts`, e.g. `checkoutPage.pay(...)`), and pages use locators declared in `src/modules`.
- **Quality checks** (`tests/quality`): accessibility ([ADR 0003](decisions/0003-accessibility-known-issues.md)) and
  visual regression ([ADR 0004](decisions/0004-visual-baselines-from-ci.md)) run on Chromium.
- **The framework checks itself** (`tests/architecture`): see [ADR 0008](decisions/0008-architecture-tests.md).

## 4. Locator strategy
1. `data-test` attributes via `getByTestId` (configured `testIdAttribute: 'data-test'`)
2. Role-based locators (`getByRole`) where no test id exists
3. No CSS/XPath tied to layout; the few exceptions (e.g. `nav.navbar`) live in a module (`src/modules`) with a comment

## 5. Test data & isolation
- Every test must be runnable alone and in parallel.
- Each test that needs an account registers its own customer through the API (`src/data/customers.ts`).
  The shared demo account is used only for successful logins
  ([ADR 0007](decisions/0007-throwaway-accounts-for-negative-logins.md)).
- Every shared scenario starts signed out in both languages (`@logged-out`) and signs in inside the test when it needs
  to. The signed-in state saved once by `tests/auth.setup.ts` (`storageState`) is the starting point of the signed-in
  N2 checks and of the agents' seed.
- The public demo is shared: catalogue counts change, and other users' data appears (e.g. new brands in the
  filter list). Tests do not depend on exact counts, and local visual baselines are personal for that reason.

### Retries and flaky tests
- **CI retries a failed test twice, locally never**, in both languages (`retries: isCI ? 2 : 0`; Surefire reruns in
  the `ci-retries` profile). A retry keeps one bad moment of shared infrastructure from turning a run red; locally a
  failure stays a failure, so it is seen at once.
- **Flaky is visible, never silent.** A test that failed and then passed on a retry is *flaky*: the run passes, but
  its verdict turns ⚠️ (gold), the test is listed by ID, browser and file with its attempts and first error, and the
  commit status names it. A test that fails every attempt fails the run.
- **A test that did not run is not a pass.** Tests planned for a run but without a result (their job failed first),
  and tests skipped in CI, are reported as not run and turn the run red; without the planned list the verdict is
  "unverified", never "passed".
- **A flaky test is a bug** in the test or the product until shown otherwise. The fix is the cause (a race, shared
  data, a missing wait), never more retries; an architecture test keeps the retry count equal in both languages.
- Flakes found so far were all test races with the app's own async work (postcode lookup, saved-address fill-in):
  the fixes wait for the state the user would see instead of a request, or stop racing the app.

See [ADR 0011](decisions/0011-retries-and-flaky-tests.md) and the verdicts in [ci.md](ci.md#pipeline-summary).

## 6. Tags, suites and IDs
Every test has one tier (`@smoke` for the PR gate, `@regression` nightly; the failure controls C1 and C2 alone have `@control`)
and a test-plan ID in its title (`U6: ...`).
Suites are selected by name (`SUITE=pr`), and a tag check keeps both honest
([ADR 0006](decisions/0006-tag-registry-and-test-ids.md), details in [ci.md](ci.md#tags-and-suites)).

## 7. Two languages
Scenarios are written once as Gherkin features (`features/`) and run by both suites through the same layers:
steps → pages → modules ([ADR 0012](decisions/0012-gherkin-features-with-layered-steps.md)). Only the quality and
architecture checks (N1–N4) are plain specs.

TypeScript is the primary suite. Java runs the very same feature files (Cucumber-JVM on JUnit 5), so every scenario (A, U, S)
has the same ID and tier in both, and each pipeline runs a TypeScript lane and a Java lane over the same scenarios; only the quality and architecture checks
(N1–N4) are TypeScript-only ([ADR 0002](decisions/0002-typescript-primary-java-twin.md),
[ADR 0009](decisions/0009-every-journey-in-both-languages.md), [java.md](java.md)).

## 8. Out of scope (deliberately)
Performance/load testing against the public demo (shared infrastructure; N4 measures our own Toolshop in CI, and as
a regression guard, not a capacity test), payment provider internals, email delivery,
accessibility or visual checks on more than one browser.
