// Measures the PR feedback loop for the results page's KPIs (scripts/kpis.mjs, ADR 0018): for every pull request run of
// the PR gate (pr-smoke.yml) in the last 30 days, the minutes from the push (the run's creation, so queueing counts) to
// its verdict. Only first attempts that ended passed or failed: a cancelled run (a newer push replaced it) gave no
// verdict, and a re-run would measure the wait for a person.
// Usage: node scripts/pr-feedback.mjs <out.json>   env: GH_TOKEN or GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY
import { writeFileSync } from 'node:fs';

import { percentile, since } from './kpis.mjs';

const [outFile] = process.argv.slice(2);
const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
if (!outFile || !token || !repo) {
  console.error('Usage: node scripts/pr-feedback.mjs <out.json> (env GH_TOKEN or GITHUB_TOKEN, GITHUB_REPOSITORY)');
  process.exit(2);
}

const from = since(new Date());
const runs = [];
for (let page = 1; page <= 10; page++) {
  const url = `https://api.github.com/repos/${repo}/actions/workflows/pr-smoke.yml/runs?event=pull_request&status=completed&created=%3E%3D${from}&per_page=100&page=${page}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for the PR gate's runs`);
  const { workflow_runs: batch } = await res.json();
  runs.push(...batch);
  if (batch.length < 100) break;
}

const verdicts = runs.filter((r) => r.run_attempt === 1 && (r.conclusion === 'success' || r.conclusion === 'failure'));
const minutes = verdicts.map((r) => (Date.parse(r.updated_at) - Date.parse(r.created_at)) / 60_000);
const pr = (r) => String(r.pull_requests?.[0]?.number ?? r.head_branch);
const failed = verdicts.filter((r) => r.conclusion === 'failure');
const round = (m) => (m === null ? null : Math.round(m * 10) / 10);

const result = {
  workflow: 'pr-smoke.yml',
  from,
  runs: verdicts.length,
  prs: new Set(verdicts.map(pr)).size,
  medianMinutes: round(percentile(minutes, 50)),
  p90Minutes: round(percentile(minutes, 90)),
  failedRuns: failed.length,
  stoppedPrs: new Set(failed.map(pr)).size,
  // The trend on the results page: one point per day with a verdict (UTC), oldest first.
  daily: [...Map.groupBy(verdicts, (r) => r.created_at.slice(0, 10))]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => {
      const m = day.map((r) => (Date.parse(r.updated_at) - Date.parse(r.created_at)) / 60_000);
      return {
        date,
        runs: day.length,
        failed: day.filter((r) => r.conclusion === 'failure').length,
        medianMinutes: round(percentile(m, 50)),
        p90Minutes: round(percentile(m, 90)),
      };
    }),
};
writeFileSync(outFile, `${JSON.stringify(result, null, 2)}\n`);
console.log(
  `PR feedback since ${from}: ${result.runs} runs on ${result.prs} PRs, median ${result.medianMinutes} min, p90 ${result.p90Minutes} min, ${result.failedRuns} red`,
);
