// The release gate (ADR 0019): decides whether a nightly run makes its commit a release candidate, and records the
// decision with what it was based on.
//
// Usage: node scripts/release-gate.mjs <summary.json> --out <release-attestation.json> [--evidence <file|dir>]...
//   summary.json      from scripts/pipeline-summary.mjs (env SUMMARY_JSON): verdict, both lanes, results per test ID
//   --evidence        result files the decision rests on; each is hashed (SHA-256) into the attestation, so anyone can
//                     check that the artifacts they download are the ones that were judged
//
// The policy is release-gate.json (repository root); the requirements are the risk table of docs/test-strategy.md
// (scripts/traceability.mjs). The decision is GO only if every check passes. A NO-GO is a result, not an error: the
// script exits 0 and says why. It exits 1 only when it cannot decide (no summary, unreadable policy), and then writes
// a NO-GO attestation saying so, so a missing decision never reads as a release.
//
// COMMIT (optional) names the tested commit when it is not GITHUB_SHA.
// In GitHub Actions it also writes the decision to GITHUB_OUTPUT (decision, description) and GITHUB_STEP_SUMMARY.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { readRequirements, resultIds } from './traceability.mjs';

const POLICY_FILE = 'release-gate.json';
const SUT_ACTION = '.github/actions/toolshop-start/action.yml';

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const files = (path) =>
  statSync(path).isDirectory()
    ? readdirSync(path)
        .sort()
        .flatMap((name) => files(join(path, name)))
    : [path];
const zero = { passed: 0, failed: 0, flaky: 0, notRun: 0, skipped: 0 };
const add = (a, b) => Object.fromEntries(Object.keys(zero).map((k) => [k, (a?.[k] ?? 0) + (b?.[k] ?? 0)]));

/** A test ID passed in a lane: it ran, and nothing about it failed, was flaky, did not run or was skipped. */
const clean = (runs) =>
  Boolean(runs && runs.passed > 0 && !runs.failed && !runs.flaky && !runs.notRun && !runs.skipped);

/**
 * The checks, each { id, title, passed, detail }. Pure: the decision depends on the summary, the policy and the
 * requirements only, so the same inputs always give the same decision.
 */
export function evaluate(summary, policy, requirements) {
  const checks = [];
  const check = (id, title, problems, ok) =>
    checks.push({ id, title, passed: problems.length === 0, detail: problems.length ? problems.join('; ') : ok });
  const rows = new Map((summary.rows ?? []).map((r) => [r.id, r]));

  check(
    'verdict',
    'The run passed',
    policy.allowedVerdicts.includes(summary.verdict)
      ? []
      : [`verdict "${summary.verdict}" (allowed: ${policy.allowedVerdicts.join(', ')})`],
    `verdict "${summary.verdict}"`,
  );

  const lanes = Object.entries(summary.lanes ?? {});
  const totals = lanes.reduce((sum, [, lane]) => add(sum, lane.runs), zero);
  check(
    'lanes',
    'Both languages ran to the end',
    [
      ...(lanes.length < 2 ? [`${lanes.length} of 2 lanes in the summary`] : []),
      ...lanes.filter(([, l]) => l.job !== 'success').map(([name, l]) => `${name} job: ${l.job}`),
    ],
    lanes.map(([name, l]) => `${name}: ${l.runs.passed} passed`).join(', '),
  );
  check(
    'counts',
    'No failed, flaky or not-run test',
    [
      ...(totals.failed > policy.maxFailed ? [`${totals.failed} failed (max ${policy.maxFailed})`] : []),
      ...(totals.flaky > policy.maxFlaky ? [`${totals.flaky} flaky (max ${policy.maxFlaky})`] : []),
      ...(totals.notRun > policy.maxNotRun ? [`${totals.notRun} not run (max ${policy.maxNotRun})`] : []),
    ],
    `${totals.passed} passed, ${totals.failed} failed, ${totals.flaky} flaky, ${totals.notRun} not run`,
  );

  // Risk-based: every requirement of a gated priority is only as good as its worst test, in every language it runs in.
  const gated = requirements.filter((r) => policy.requirementPriorities.includes(r.priority));
  check(
    'requirements',
    `Every ${policy.requirementPriorities.join('/')} requirement has passing tests`,
    gated.flatMap((r) => {
      const ids = resultIds(r);
      if (!ids.length) return [`${r.id}: no test covers it`];
      return ids.flatMap((id) => {
        const row = rows.get(id);
        if (!row) return [`${r.id}: ${id} did not run`];
        return [row.ts, row.java].some((lane) => lane && !clean(lane)) ? [`${r.id}: ${id} did not pass`] : [];
      });
    }),
    gated.map((r) => r.id).join(', '),
  );

  check(
    'quality',
    'The quality checks passed',
    policy.qualityChecks.flatMap((id) =>
      clean(rows.get(id)?.ts) ? [] : [`${id} ${rows.has(id) ? 'did not pass' : 'did not run'}`],
    ),
    policy.qualityChecks.join(', '),
  );

  if (policy.scenariosInBothLanguages) {
    const scenarios = [...rows.values()].filter((r) => /^[AUS]\d+$/.test(r.id));
    check(
      'parity',
      'Every scenario ran in both languages',
      scenarios.filter((r) => r.coverage !== 'both').map((r) => `${r.id}: ${r.coverage} only`),
      `${scenarios.length} scenarios`,
    );
  }

  return checks;
}

/** The pinned system under test, from the one place that pins it (CLAUDE.md rule 6). */
function systemUnderTest() {
  try {
    const action = readFileSync(SUT_ACTION, 'utf8');
    const input = (name) => new RegExp(`\\n  ${name}:[\\s\\S]*?default:\\s*(\\S+)`).exec(action)?.[1] ?? null;
    return { repository: 'testsmith-io/practice-software-testing', commit: input('ref'), sprint: input('sprint') };
  } catch {
    return null;
  }
}

function playwrightVersions() {
  const read = (fn) => {
    try {
      return fn();
    } catch {
      return null;
    }
  };
  return {
    typescript: read(
      () => JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['node_modules/@playwright/test'].version,
    ),
    java: read(() => /<playwright\.version>\s*([^<\s]+)/.exec(readFileSync('java/pom.xml', 'utf8'))[1]),
  };
}

function main(args) {
  const summaryFile = args[0];
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : undefined;
  const evidencePaths = args.flatMap((a, i) => (args[i - 1] === '--evidence' ? [a] : []));
  if (!summaryFile || summaryFile.startsWith('--') || !out) {
    console.error('Usage: node scripts/release-gate.mjs <summary.json> --out <file> [--evidence <file|dir>]...');
    process.exit(2);
  }

  const { GITHUB_REPOSITORY, GITHUB_REF, GITHUB_RUN_ID, GITHUB_RUN_NUMBER, GITHUB_RUN_ATTEMPT } = process.env;
  // COMMIT: the commit the run tested (a PR's head, not the merge commit GitHub runs a PR on).
  const GITHUB_SHA = process.env.COMMIT || process.env.GITHUB_SHA;
  const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
  let checks;
  let policyHash = null;
  let error = null;
  try {
    if (!existsSync(summaryFile)) throw new Error(`no run summary (${summaryFile})`);
    const policyText = readFileSync(POLICY_FILE);
    policyHash = sha256(policyText);
    checks = evaluate(JSON.parse(readFileSync(summaryFile, 'utf8')), JSON.parse(policyText), readRequirements());
  } catch (e) {
    error = e.message;
    checks = [{ id: 'inputs', title: 'The gate could read its inputs', passed: false, detail: error }];
  }

  const evidence = evidencePaths
    .filter((p) => existsSync(p))
    .flatMap(files)
    .map((file) => {
      const body = readFileSync(file);
      return { path: relative(process.cwd(), file).replaceAll('\\', '/'), bytes: body.length, sha256: sha256(body) };
    });
  const missing = evidencePaths.filter((p) => !existsSync(p));

  const failed = checks.filter((c) => !c.passed);
  const decision = failed.length ? 'NO-GO' : 'GO';
  // A commit status description holds at most 140 characters.
  const description = failed.length
    ? `NO-GO: ${failed.length} of ${checks.length} release checks failed, first: ${failed[0].detail}`.slice(0, 140)
    : `GO: all ${checks.length} release checks passed`;

  const attestation = {
    schemaVersion: 1,
    decision,
    description,
    decidedAt: new Date().toISOString(),
    subject: {
      repository: GITHUB_REPOSITORY ?? null,
      commit: GITHUB_SHA ?? null,
      ref: GITHUB_REF ?? null,
      run: GITHUB_RUN_ID
        ? {
            id: Number(GITHUB_RUN_ID),
            number: Number(GITHUB_RUN_NUMBER),
            attempt: Number(GITHUB_RUN_ATTEMPT ?? 1),
            url: `${server}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`,
          }
        : null,
      systemUnderTest: systemUnderTest(),
      playwright: playwrightVersions(),
    },
    policy: { file: POLICY_FILE, sha256: policyHash },
    checks,
    evidence,
    ...(missing.length ? { missingEvidence: missing } : {}),
  };
  writeFileSync(out, `${JSON.stringify(attestation, null, 2)}\n`);

  const sut = attestation.subject.systemUnderTest?.commit ?? '?';
  const lines = [
    `## Release gate: ${decision === 'GO' ? '✅ GO' : '⛔ NO-GO'}`,
    '',
    `Policy \`${POLICY_FILE}\` (ADR 0019) · commit \`${(GITHUB_SHA ?? 'local').slice(0, 7)}\` · Toolshop ` +
      `\`${sut.slice(0, 7)}\` · ${evidence.length} evidence files hashed in \`${out}\``,
    '',
    '| Check | Result | Detail |',
    '|---|---|---|',
    ...checks.map((c) => `| ${c.title} | ${c.passed ? '✅' : '❌'} | ${c.detail.replaceAll('|', '\\|')} |`),
  ];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${lines.join('\n')}\n`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `decision=${decision}\ndescription=${description}\n`);
  }
  if (error) {
    console.error(`::error title=Release gate::${error}`);
    process.exit(1);
  }
}

// Run as a script; imported (by a test), it only provides evaluate().
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
