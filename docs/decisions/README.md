# Decisions

Short records of choices that shape the framework: the context, the decision, and what follows from it.
New decisions get the next number; a reversed decision is marked "Superseded" and links its replacement.

| # | Decision |
|---|---|
| [0001](0001-ci-runs-its-own-toolshop.md) | CI runs its own Toolshop instead of the public demo |
| [0002](0002-typescript-primary-java-twin.md) | TypeScript is primary, with a Java twin (scope widened to every scenario by 0009) |
| [0003](0003-accessibility-known-issues.md) | Accessibility: known issues per axe rule instead of exclusions |
| [0004](0004-visual-baselines-from-ci.md) | Visual baselines come from CI, on Chromium only |
| [0005](0005-api-contracts-with-zod.md) | Every API response is validated against a zod schema |
| [0006](0006-tag-registry-and-test-ids.md) | One tag registry, one tier and one test-plan ID per test |
| [0007](0007-throwaway-accounts-for-negative-logins.md) | Negative logins use throwaway accounts |
| [0008](0008-architecture-tests.md) | Architecture tests guard the pipeline against loops |
| [0009](0009-every-journey-in-both-languages.md) | Every scenario (A, U, S) ships in TypeScript and Java with the same tier; parity is checked |
| [0010](0010-known-defects-as-tests.md) | ~~Known product defects are tracked as tests that pin today's exact behaviour~~ Superseded by 0013 |
| [0011](0011-retries-and-flaky-tests.md) | CI retries failed tests in both languages, and a test that passed only on a retry is reported as flaky, never hidden |
| [0012](0012-gherkin-features-with-layered-steps.md) | Scenarios are shared Gherkin features, run in both languages through steps → pages → modules |
| [0013](0013-failures-stay-failures.md) | A failing test stays a failure (no known-issue markers), and every report shows the failed step and the steps not run |
| [0014](0014-pr-impact-comments.md) | Every PR gets two comments: the scenarios (and steps) it can affect, and a structure check |
| [0015](0015-api-performance-gate.md) | The catalogue API has a latency budget (N4): a Playwright gate and k6 on the same budget, in a nightly job of their own |
| [0016](0016-xray-export-and-traceability.md) | Results leave the pipeline in Xray's import format, every night, and the results page traces them to requirements |
| [0017](0017-portable-stack-and-aws-reference.md) | The PR gate runs on any Docker host with one command (`npm run stack`); AWS is a documented reference architecture |
| [0018](0018-quality-kpis-from-pipeline-data.md) | Four quality KPIs (PR feedback loop, flake rate, defect detection, cross-language drift), computed every night from the pipeline's own data |
| [0019](0019-release-gate-and-attestation.md) | Every nightly decides GO or NO-GO under a written policy (`release-gate.json`) and attests the decision with its evidence |
| [0020](0020-api-security-hygiene.md) | API security hygiene is checked every night (N5); what does not hold is a finding in the test plan, not a known issue |
