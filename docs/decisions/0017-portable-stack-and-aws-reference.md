# 0017 – The PR gate runs on any Docker host; AWS is a documented reference, not a second pipeline
**Status:** Accepted
**Context:** Every way to run the suite against its own Toolshop was a GitHub Actions workflow built from composite
actions (`toolshop-start`, `toolshop-ready`, `install-browsers`). A team on Jenkins, GitLab CI or a cloud container
service could read the YAML but not run it, and nobody could run the full gate on a laptop or a build server without
installing Node, a JDK and browsers.
**Options considered:**
- Document the steps: easy to drift from what CI really does.
- Port the workflows to another CI: two pipelines to keep equal, and no host to prove the port on.
- **One Compose file and one command, the runners in Playwright's own images, proved by a workflow of its own; a
  reference architecture for AWS, clearly marked as not built** (chosen).
**Decision:**
- `docker-compose.yml` includes Toolshop's own Compose file at the pinned commit and adds two runner services, the
  TypeScript suite in `mcr.microsoft.com/playwright` and the Java suite in `mcr.microsoft.com/playwright/java`, both at
  the suite's Playwright version, so no browser is installed on the host. They use the host network: Toolshop's UI
  calls its API at `localhost:8091` from the browser.
- `npm run stack` (`scripts/stack.mjs`) checks out Toolshop at the commit pinned in `toolshop-start` (still the one
  place it is pinned), prepares, seeds and waits for it as the CI actions do, runs both suites at once (the PR gate:
  TypeScript suite `pr` without the visual tests, Java smoke) and removes everything; it exits non-zero if either suite failed. Waits are
  bounded, as in CI.
- `.github/workflows/compose-stack.yml` runs exactly that command on a plain runner for every PR that changes the
  stack and on demand, so the file is proved, not only written.
- `docs/aws-reference-architecture.md` maps the nightly onto AWS (ECR, ECS Fargate Spot tasks per shard, S3 and
  CloudFront for the reports, EventBridge for the schedule). It is a design for a team that runs on AWS, not a
  deployed system.
**Consequences:**
- The gate runs wherever Docker runs, with one command and the same pinned Toolshop; the runner images are what a
  Jenkins agent, a GitLab job or an ECS task would use.
- Docker Desktop needs host networking turned on for the runners; Linux hosts need nothing.
- The visual tests (N1) stay on GitHub's PR gate: their baselines are rendered with the CI runner's fonts (ADR 0004),
  and Playwright's image renders text a little differently (2 % of the pixels in the first run, the limit is 1 %).
  Baselines per image would double them for no new coverage.
- The AWS architecture is unproven until a team builds it; the document says so.
