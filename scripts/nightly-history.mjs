// Keeps the history of nightly verdicts on master and the "clean nightlies in a row" count (roadmap §5: five in a row).
// Runs in the nightly summary job on master; the files are published with the report on GitHub Pages, and the next run
// reads them back from there.
// Usage: node scripts/nightly-history.mjs <previous-history.json> <seed.json> <out-dir>
//   env: VERDICT (passed | flaky | rerun | failed | unverified, from pipeline-summary.mjs), RUN_NUMBER, RUN_ID, SHA,
//        SUMMARY_JSON (optional, pipeline-summary.mjs's summary.json): adds the run's counts for the KPIs (kpis.mjs):
//        tests (counted test runs, both languages), flaky (of them, passed only on a retry), controls (caught | missed)
//   Writes <out-dir>/history.json and <out-dir>/streak.json (a shields.io endpoint badge).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [previousFile, seedFile, outDir] = process.argv.slice(2);
const { VERDICT, RUN_NUMBER, RUN_ID, SHA, SUMMARY_JSON } = process.env;
const KEEP = 90; // about three months of nightlies
const TARGET = 5;

const read = (file) => {
  try {
    return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  } catch {
    return null; // a broken file must not stop the report from publishing
  }
};

// The published history wins; the seed (runs before the history existed) is only used when there is none. A history
// file that is there but unreadable stops the run: falling back to the seed would publish a shorter history over it.
const previous = read(previousFile);
if (existsSync(previousFile) && !Array.isArray(previous)) {
  console.error(`${previousFile} is not a readable history (a JSON array): not replacing the published one`);
  process.exit(1);
}
const history = previous ?? read(seedFile) ?? [];
if (VERDICT && VERDICT !== 'none' && !history.some((r) => String(r.id) === String(RUN_ID))) {
  history.push({
    run: Number(RUN_NUMBER),
    id: Number(RUN_ID),
    sha: (SHA ?? '').slice(0, 7),
    date: new Date().toISOString().slice(0, 10),
    verdict: VERDICT,
    ...counts(read(SUMMARY_JSON)),
  });
}
const kept = history.slice(-KEEP);

/** The run's counts from summary.json, or nothing when it is missing: the verdict alone still makes the entry. */
function counts(summary) {
  const lanes = summary?.lanes ? [summary.lanes.ts?.runs, summary.lanes.java?.runs].filter(Boolean) : [];
  if (!lanes.length) return {};
  const control = summary.control ?? [];
  return {
    tests: lanes.reduce((n, r) => n + r.passed + r.flaky + r.failed + r.notRun + r.skipped, 0),
    flaky: lanes.reduce((n, r) => n + r.flaky, 0),
    ...(control.length ? { controls: control.every((f) => f.failed) ? 'caught' : 'missed' } : {}),
  };
}

// Clean = passed, nothing flaky, failed, unverified or passed only on a rerun. The streak counts back from the latest run.
let streak = 0;
for (let i = kept.length - 1; i >= 0 && kept[i].verdict === 'passed'; i--) streak++;

const badge = {
  schemaVersion: 1,
  label: 'clean nightlies',
  message: `${streak} in a row${streak >= TARGET ? '' : ` (goal ${TARGET})`}`,
  color: streak >= TARGET ? 'brightgreen' : streak > 0 ? 'yellow' : 'red',
};
writeFileSync(join(outDir, 'history.json'), `${JSON.stringify(kept, null, 2)}\n`);
writeFileSync(join(outDir, 'streak.json'), `${JSON.stringify(badge)}\n`);
console.log(`${kept.length} nightlies in the history, ${streak} clean in a row: ${badge.message}`);
