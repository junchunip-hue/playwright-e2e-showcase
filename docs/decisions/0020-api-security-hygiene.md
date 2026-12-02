# 0020 – API security hygiene is checked every night (N5); what does not hold is a finding
**Status:** Accepted
**Context:** The suite checked who may read or change orders (A6, R4) but none of the hygiene a security review asks
for first: what errors reveal, whether sign-in tells which accounts exist, whether tokens can be forged, outlive a
sign-out or be used from another site. Probing the pinned Toolshop and the public demo showed some of these hold and
some do not (account enumeration through registration and password reset, a 500 on an unknown sort column, no
`nosniff` header). Two ways to handle the ones that do not hold: a known-issue list per check, as ADR 0003 does for
axe rules, or a finding with no test, as ADR 0013 does for the permission defects A10 and A11.
**Options considered:**
- A scanner (OWASP ZAP baseline): broad, but noisy on a development build, slow, and its findings would need their
  own triage path into the verdict.
- Known issues per check, like ADR 0003: a test that is green while a known weakness is present, and a second
  exception to "a failing test stays a failure" (CLAUDE.md rule 2 names ADR 0003 as no precedent).
- **Targeted API checks of properties that hold, and findings for those that do not** (chosen).
**Decision:**
- N5 (`tests/security/api-security.spec.ts`, project `security`, tags `@regression @security`): seven checks over
  plain requests, no browser, run by the nightly's shards and by `npm run test:security`:
  error bodies (404, 401, 405, 422, malformed JSON, a server error) show no stack trace, path, query or class; sign-in
  answers an unknown account exactly like a wrong password; tokens are signed (no `alg: none`) and live at most 60
  minutes; an unsigned or altered token is refused while the genuine one works; sign-out revokes the token; CORS never
  allows credentials or echoes a foreign origin; and, on our own Toolshop only, no server version in the headers (the
  public demo is hosted differently, so that check is `@own-toolshop`).
- Each check creates its own customer through the API and never uses the shared demo customer's session.
- What does not hold is recorded under "Findings" in the test plan, with where it was seen, and is not a test. If the
  pinned Toolshop fixes one, it becomes an N5 check.
- N5 is one of the quality checks the release gate requires (ADR 0019).
**Consequences:**
- A Toolshop upgrade that starts leaking internals, accepting forged tokens or allowing credentialed cross-site
  requests fails the nightly and blocks the release decision.
- The known weaknesses are visible in one place, the test plan, instead of hidden in green tests.
- N5 is hygiene, not a penetration test: no injection fuzzing, no authorization matrix beyond A6, no TLS checks (CI
  serves plain HTTP on localhost).
