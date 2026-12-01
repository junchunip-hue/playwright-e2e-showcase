# 0016 – Results leave the pipeline in Xray's format, traced to requirements
**Status:** Accepted
**Context:** The results reached developers (run summary, both reports, the results page) but not the people who
report quality in an enterprise: product owners, managers and auditors read Jira, usually through a test management
app such as Xray. They ask which requirement is covered by which tests and how those tests did, which the test IDs
answered only for someone who read the test plan. The project has no Jira, and a paid Xray instance would add
nothing a reviewer could check.
**Options considered:**
- A live Jira/Xray integration: needs an instance and credentials in CI, and could not be shown or checked here.
- A static sample file: shows the format once and goes stale with the next nightly.
- **An exporter in Xray's documented import format, run every night, plus a traceability matrix on the results
  page** (chosen).
**Decision:**
- Requirements are the rows of the risk table in `docs/test-strategy.md` (§2), each with a stable ID (R1, R2, …) and
  the test IDs that cover it. `scripts/traceability.mjs` reads the table; it stays the one place to edit.
- `scripts/export-xray.mjs` turns a run's raw results (the Playwright JSON and the Java scenario log) into one Test
  Execution per language. Each test-plan ID is one Xray Test, matched across both languages by its definition
  (`playwright-e2e-showcase:<ID>`); its cases and browsers are iterations; its status is FAILED if one failed, ABORTED
  if one did not run (ADR 0013), else PASSED, with a comment naming a pass on a retry (ADR 0011). Tests are labelled
  with their requirements and, given a map of requirement IDs to Jira keys, linked to them (`requirementKeys`). The
  failure controls are left out. `--flavour cloud` (default) or `server` writes Xray Cloud's or Server/Data Center's
  field names and statuses.
- The nightly's summary job runs the export on every run (artifact `xray-import`) and, from `master`, publishes it next
  to the results page (`xray/xray-typescript.json`, `xray/xray-java.json`). The results page shows the matrix:
  requirement, priority, its tests with their latest result in both languages, and the requirement's status (its worst
  test; "not covered" when it has none).
**Consequences:**
- Connecting a real Xray is one authenticated `POST` of each file to Xray's import endpoint; nothing in the suite
  changes. The project key, the test plan and the requirement keys are options of the export.
- A requirement without tests (R7) shows as not covered instead of disappearing, and a test outside every requirement
  is listed below the matrix (contracts and the non-functional checks apply to all requirements).
- The format was checked against Xray's published JSON schema, not against a running Xray.
