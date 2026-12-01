# Reference architecture: the nightly on AWS

> **A design, not a deployed system.** This repository runs on GitHub Actions; this page shows how the same nightly
> maps onto AWS for a team that runs there ([ADR 0017](decisions/0017-portable-stack-and-aws-reference.md)). The
> building blocks it relies on exist and are proved: the runner images and the one-command stack
> (`docker-compose.yml`, `npm run stack`, checked by the `Compose stack` workflow).

```mermaid
flowchart LR
  EB["EventBridge Scheduler<br/>02:00 UTC"] --> SF["Step Functions<br/>nightly state machine"]
  GH["GitHub webhook<br/>on PR"] --> SF
  subgraph VPC["VPC, private subnets"]
    direction TB
    SF --> SUT["ECS task: Toolshop<br/>(pinned commit, per shard)"]
    SF --> S1["ECS Fargate Spot ×3<br/>TypeScript shards<br/>playwright image"]
    SF --> J["ECS Fargate Spot<br/>Java suite<br/>playwright/java image"]
    SF --> P["ECS Fargate (on-demand)<br/>N4 performance, alone"]
    S1 --> SUT
    J --> SUT
    P --> SUT
  end
  ECR[("ECR<br/>runner + Toolshop images")] -.-> S1 & J & P & SUT
  S1 & J & P --> S3[("S3: blob reports,<br/>JUnit, traces")]
  S3 --> M["ECS task: merge-reports<br/>+ pipeline summary"]
  M --> WEB[("S3 static site<br/>+ CloudFront")]
  M --> XR["Xray import<br/>(Secrets Manager token)"]
  M --> CW["CloudWatch<br/>metrics + alarm on red verdict"]
```

| GitHub Actions today | On AWS | Why this service |
|---|---|---|
| `schedule: 02:00 UTC`, `workflow_dispatch` | EventBridge Scheduler → Step Functions | Fan-out to shards and fan-in to the summary as a state machine, with retries per state |
| A job per shard, `runs-on: ubuntu-latest` | One ECS Fargate task per shard, from the `mcr.microsoft.com/playwright` image (Java: `playwright/java`) | No servers; the same images as `docker-compose.yml`; Spot for the shards (they are retried, ADR 0011) |
| `toolshop-start` / `toolshop-ready` per shard | One Toolshop task per shard (images from ECR, built at the pinned commit) | Shards never share data, as today |
| N4 job alone on its Toolshop | On-demand Fargate (not Spot) next to its own Toolshop task | A latency budget needs steady capacity (ADR 0015) |
| Artifacts (blob reports, JUnit, traces) | S3 bucket, lifecycle rule (30 days) | Merge and summary read them like `download-artifact` |
| `merge-reports` + `pipeline summary` | One task after the shards | Same scripts (`pipeline-summary.mjs`, `pages-site.mjs`) |
| GitHub Pages | S3 static website + CloudFront | Same files as `site/`; CloudFront caches like Pages |
| Commit status, badges | CloudWatch metric per verdict + alarm; badges from S3 | Alerting on a red nightly without opening the site |
| Xray export (artifact) | `POST` of `xray/*.json` to Xray's import API, token in Secrets Manager | ADR 0016 |

**Cost and scale (estimate, not measured):** a nightly is about 6 tasks plus their Toolshops for 10–15 minutes; on
Fargate Spot that is cents per night. More shards are more tasks in the same state, with no new infrastructure.

**What it would take:** push the two runner images and a Toolshop image to ECR, a task definition per role, the
state machine, a bucket and a distribution. The test code does not change.
