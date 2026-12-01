// A run's results in Xray's JSON import format: one Test Execution per language, ready for Xray's REST import
// (Xray Cloud: POST /api/v2/import/execution; Server/Data Center: POST /rest/raven/2.0/import/execution).
//
// - One Xray Test per test-plan ID (A0, U6, S2, N4, …), the same issue in both languages: testInfo.definition is the
//   ID, which Xray matches to an existing Generic test before it creates one. Its summary is the ID and its first title.
// - Each test case and browser of that ID is an iteration (parameters "case" and "project"), so Xray shows the
//   data-driven detail; the ID's status is FAILED if any iteration failed, ABORTED if one did not run (a test that did
//   not run is not a pass, ADR 0013), else PASSED. A pass on a retry is PASSED with a comment naming it (ADR 0011).
// - Every test is labelled with its requirements (R1, R2, … from docs/test-strategy.md, scripts/traceability.mjs) and
//   its tier; with --requirement-keys (a JSON map such as {"R1": "SHOP-12"}) they also become Xray requirementKeys.
// - The failure controls (C IDs) fail on purpose and are left out, as everywhere they are not counted.
//
// Usage: node scripts/export-xray.mjs --ts reports/ts-results.json --java java/target/surefire-reports --out site/xray
//          [--project SHOW] [--flavour cloud|server] [--test-plan SHOW-1] [--requirement-keys map.json]
//          [--run-url URL] [--run-number N] [--revision SHA]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { readRequirements, requirementsByTest } from './traceability.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const flag = /^--(.+)$/.exec(process.argv[i]);
  if (flag) args[flag[1]] = process.argv[i + 1]?.startsWith('--') === false ? process.argv[++i] : '';
}
if (!args.out || (!args.ts && !args.java)) {
  console.error(
    'Usage: node scripts/export-xray.mjs --ts <ts-results.json> --java <surefire dir> --out <dir> [options]',
  );
  process.exit(2);
}

const project = args.project || 'SHOW';
const cloud = (args.flavour || 'cloud') !== 'server';
// Xray Cloud and Server/DC name the same things differently.
const STATUS = cloud
  ? { passed: 'PASSED', failed: 'FAILED', aborted: 'ABORTED' }
  : { passed: 'PASS', failed: 'FAIL', aborted: 'ABORTED' };
const keys = args['requirement-keys'] ? JSON.parse(readFileSync(args['requirement-keys'], 'utf8')) : {};
const reqsByTest = requirementsByTest(readRequirements());
const ID = /^([AUSN]\d+):/;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Test runs of the TypeScript lane: { id, title, project, outcome, start, finish }. */
function typescriptRuns(file) {
  const runs = [];
  const walk = (suite) => {
    for (const s of suite.suites ?? []) walk(s);
    for (const spec of suite.specs ?? []) {
      const id = ID.exec(spec.title)?.[1];
      if (!id) continue; // the sign-in setup and the agents' seed are not test cases
      for (const t of spec.tests) {
        const results = t.results ?? [];
        const start = results.length ? Date.parse(results[0].startTime) : NaN;
        const last = results.at(-1);
        const finish = last ? Date.parse(last.startTime) + (last.duration ?? 0) : NaN;
        const outcome =
          t.status === 'expected'
            ? 'passed'
            : t.status === 'flaky'
              ? 'flaky'
              : t.status === 'skipped'
                ? 'notRun'
                : 'failed';
        runs.push({ id, title: spec.title, project: t.projectName, outcome, start, finish });
      }
    }
  };
  walk(JSON.parse(readFileSync(file, 'utf8')));
  return runs;
}

/** Test runs of the Java lane, from the scenario log: every attempt of every scenario, in run order. */
function javaRuns(dir) {
  const file = join(dir, 'scenarios.jsonl');
  if (!existsSync(file)) return [];
  const byScenario = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let a;
    try {
      a = JSON.parse(line);
    } catch {
      continue; // a line cut off by a crashed JVM
    }
    const key = `${a.uri}:${a.line}:${a.name}`;
    byScenario.set(key, [...(byScenario.get(key) ?? []), a]);
  }
  const runs = [];
  for (const attempts of byScenario.values()) {
    const first = attempts[0];
    const last = attempts.at(-1);
    const id = ID.exec(first.name)?.[1];
    if (!id) continue;
    const failedBefore = attempts.slice(0, -1).some((x) => x.status !== 'passed');
    const outcome =
      last.status === 'passed' ? (failedBefore ? 'flaky' : 'passed') : last.status === 'skipped' ? 'notRun' : 'failed';
    const project = /^features\/(api\/|control\/api-)/.test(first.uri) ? 'api' : 'chromium';
    runs.push({
      id,
      title: first.name,
      project,
      outcome,
      start: first.start,
      finish: last.start + (last.duration ?? 0),
    });
  }
  return runs;
}

/** One Xray Test Execution: info and one test per ID, its cases and browsers as iterations. */
function execution(lang, environments, runs) {
  const ids = [...new Set(runs.map((r) => r.id))];
  const times = runs.flatMap((r) => [r.start, r.finish]).filter(Number.isFinite);
  const tests = ids.map((id) => {
    const of = runs.filter((r) => r.id === id);
    const failed = of.filter((r) => r.outcome === 'failed');
    const notRun = of.filter((r) => r.outcome === 'notRun');
    const flaky = of.filter((r) => r.outcome === 'flaky');
    const status = failed.length ? STATUS.failed : notRun.length ? STATUS.aborted : STATUS.passed;
    const reqs = reqsByTest[id] ?? [];
    const requirementKeys = reqs.map((r) => keys[r]).filter(Boolean);
    const caseTitle = (t) => t.replace(ID, '').trim();
    const comment = [
      `${of.length - failed.length - notRun.length} of ${of.length} runs passed (${[...new Set(of.map((r) => r.project))].join(', ')}).`,
      ...(flaky.length
        ? [`Passed only on a retry: ${flaky.map((r) => `${caseTitle(r.title)} (${r.project})`).join('; ')}.`]
        : []),
      ...(failed.length ? [`Failed: ${failed.map((r) => `${caseTitle(r.title)} (${r.project})`).join('; ')}.`] : []),
      ...(notRun.length
        ? [`Did not run: ${notRun.map((r) => `${caseTitle(r.title)} (${r.project})`).join('; ')}.`]
        : []),
      ...(args['run-url'] ? [`Run: ${args['run-url']}`] : []),
    ].join('\n');
    const starts = of.map((r) => r.start).filter(Number.isFinite);
    const finishes = of.map((r) => r.finish).filter(Number.isFinite);
    return {
      testInfo: {
        projectKey: project,
        summary: `${id}: ${caseTitle(of[0].title)}`,
        [cloud ? 'type' : 'testType']: 'Generic',
        definition: `playwright-e2e-showcase:${id}`,
        labels: ['playwright-e2e-showcase', ...reqs.map((r) => `requirement-${r}`)],
        ...(requirementKeys.length ? { requirementKeys } : {}),
      },
      ...(starts.length ? { start: iso(Math.min(...starts)), finish: iso(Math.max(...finishes)) } : {}),
      status,
      comment,
      iterations: of.map((r) => ({
        parameters: [
          { name: 'case', value: caseTitle(r.title) },
          { name: 'project', value: r.project },
        ],
        status: r.outcome === 'failed' ? STATUS.failed : r.outcome === 'notRun' ? STATUS.aborted : STATUS.passed,
      })),
    };
  });
  const run = args['run-number'] ? ` #${args['run-number']}` : '';
  return {
    info: {
      project,
      summary: `Nightly${run} · ${lang}`,
      description: [
        `${lang} results of the playwright-e2e-showcase nightly${run}, exported by scripts/export-xray.mjs.`,
        ...(args['run-url'] ? [`Run: ${args['run-url']}`] : []),
      ].join('\n'),
      ...(args.revision ? { revision: args.revision } : {}),
      ...(times.length ? { startDate: iso(Math.min(...times)), finishDate: iso(Math.max(...times)) } : {}),
      ...(args['test-plan'] ? { testPlanKey: args['test-plan'] } : {}),
      testEnvironments: environments,
    },
    tests,
  };
}

mkdirSync(args.out, { recursive: true });
const written = [];
if (args.ts && existsSync(args.ts)) {
  const runs = typescriptRuns(args.ts);
  const browsers = [...new Set(runs.map((r) => r.project))].filter(
    (p) => !['api', 'architecture', 'performance'].includes(p),
  );
  const file = join(args.out, 'xray-typescript.json');
  writeFileSync(
    file,
    `${JSON.stringify(execution('TypeScript (Playwright Test)', ['TypeScript', ...browsers], runs), null, 2)}\n`,
  );
  written.push(`${file} (${new Set(runs.map((r) => r.id)).size} tests, ${runs.length} runs)`);
}
if (args.java && existsSync(args.java)) {
  const runs = javaRuns(args.java);
  const file = join(args.out, 'xray-java.json');
  writeFileSync(file, `${JSON.stringify(execution('Java (Cucumber-JVM)', ['Java', 'chromium'], runs), null, 2)}\n`);
  written.push(`${file} (${new Set(runs.map((r) => r.id)).size} tests, ${runs.length} runs)`);
}
console.log(written.length ? `Xray import files: ${written.join('; ')}` : 'Xray export: no results found');
