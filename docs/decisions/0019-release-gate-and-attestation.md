# 0019 – Every nightly decides GO or NO-GO under a written policy, and attests the decision
**Status:** Accepted
**Context:** The nightly had a verdict (passed, passed with flaky, failed) and a results page, but no answer to the
question a release asks: may this commit ship? A green verdict also covers "passed with flaky", a run whose planned
tests could not be listed, or a requirement whose only test silently stopped running. And nothing tied a decision to
what it was based on: the reports are rebuilt, artifacts expire, and the Toolshop version lived only in the workflow.
**Options considered:**
- Read the verdict as the release decision: it was not made for that (flaky passes it), and its rules live in code.
- A required status on `master`: it would block merging, which the PR gate already does, not releasing.
- **A separate gate after the summary, with its policy in a file and its decision written down** (chosen).
**Decision:**
- `release-gate.json` is the policy: the verdicts that may ship (`passed`), the most failed, flaky and not-run tests
  (0), the requirement priorities whose tests must all pass (P1, P2 of the risk table in `docs/test-strategy.md`), the
  quality checks that must pass (N1–N5), and that every scenario ran in both languages.
- `scripts/release-gate.mjs` evaluates the run's `summary.json` against it, in the nightly's summary job, and writes
  `release-attestation.json`: the decision, every check with its detail, the tested commit and run, the pinned Toolshop
  commit, both Playwright versions, the policy file's SHA-256, and the SHA-256 of every result file it judged
  (`summary.json`, the TypeScript JSON results, the Java JUnit results and scenario logs).
- The decision is a commit status, `release gate / nightly` (GO green, NO-GO red, with the first failed check), a run
  artifact kept 90 days, a section of the job summary, and, from `master`, `release-attestation.json` on the results
  site, next to the reports it judged.
- A NO-GO is a result, not a broken job; the script fails only when it cannot decide, and then still writes a NO-GO.
- N3 checks that the policy names only verdicts, priorities and N checks that exist (and every N check in the test
  plan), and that the nightly runs the gate after the summary and keeps the attestation.
**Consequences:**
- "Can we release?" has a yes or no per commit, with the reason, the evidence and the rules it was decided under. A
  flaky night is green in the verdict but NO-GO here, on purpose: a release needs a clean run.
- Loosening the gate is a reviewed change to one file, and its hash in every attestation shows which policy applied.
- The attestation is a record, not a signature: anyone who can push to the repository could write one. Signing it
  (GitHub artifact attestations, Sigstore) is the next step if a release process needs non-repudiation.
- Nothing ships from this repository, so no deployment waits on the status yet: it is the contract a deployment
  pipeline would read.
