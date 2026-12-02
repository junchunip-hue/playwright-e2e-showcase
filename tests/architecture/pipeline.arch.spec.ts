import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, Tag, test } from '../../src/fixtures';
import { allSteps, compositeActions, findCycle, pushesCommits, ROOT, selfTriggerRisks, workflows } from './repo';

// Architecture rules for the CI pipeline: nothing can trigger itself, call itself, or run without a bound.
// Each rule names the offending file so a failure is actionable. Runs in the PR static stage (no Toolshop needed).

const MAX_JOB_MINUTES = 60;

test.describe('Pipeline architecture', { tag: [Tag.smoke, Tag.architecture] }, () => {
  test('N3: every local action reference points to an existing action', () => {
    const missing = allSteps()
      .filter(({ step }) => step.uses?.startsWith('./'))
      .filter(({ step }) => !existsSync(join(ROOT, step.uses!, 'action.yml')))
      .map(({ where, step }) => `${where}: ${step.uses}`);

    expect(missing, 'missing local actions').toEqual([]);
  });

  test('N3: composite actions do not call each other in a cycle', () => {
    const graph = new Map(
      compositeActions().map((a) => [a.ref, a.steps.flatMap((s) => (s.uses?.startsWith('./') ? [s.uses] : []))]),
    );

    expect(findCycle(graph), 'composite action cycle').toBeNull();
  });

  test('N3: workflow_run triggers do not form a cycle', () => {
    // Edge: triggering workflow → triggered workflow.
    const graph = new Map<string, string[]>(workflows().map((w) => [w.name, []]));
    for (const w of workflows()) {
      const sources = (w.on.workflow_run as { workflows?: string[] } | undefined)?.workflows ?? [];
      for (const source of sources) graph.set(source, [...(graph.get(source) ?? []), w.name]);
    }

    expect(findCycle(graph), 'workflow_run cycle').toBeNull();
  });

  test('N3: no step starts or re-runs a workflow', () => {
    // A workflow that dispatches workflows is how pipelines recurse; this repo needs none.
    const offenders = allSteps()
      .filter(({ step }) => /gh\s+(workflow\s+run|run\s+rerun)|\/dispatches\b|repository_dispatch/.test(step.run ?? ''))
      .map(({ where, step }) => `${where}: ${step.name ?? step.run?.split('\n')[0]}`);

    expect(offenders, 'steps that trigger workflows').toEqual([]);
  });

  test('N3: workflows that push commits cannot trigger themselves', () => {
    const pushing = workflows().filter(pushesCommits);

    // The baseline workflow is the one that pushes; if it ever stops, this rule silently checks nothing.
    expect(pushing.map((w) => w.file)).toContain('.github/workflows/update-visual-baselines.yml');
    expect(pushing.flatMap(selfTriggerRisks), 'self-triggering risks').toEqual([]);
  });

  test(`N3: every job has a timeout of at most ${MAX_JOB_MINUTES} minutes`, () => {
    const problems = workflows().flatMap((w) =>
      Object.entries(w.jobs)
        .filter(([, job]) => !(job['timeout-minutes'] && job['timeout-minutes'] <= MAX_JOB_MINUTES))
        .map(([id, job]) => `${w.file} › ${id}: timeout-minutes = ${job['timeout-minutes'] ?? 'missing'}`),
    );

    expect(problems, 'jobs without a bounded timeout').toEqual([]);
  });

  test('N3: shell scripts only use bounded loops', () => {
    // Waits are written as `for i in $(seq 1 N)`; while/until loops can spin until the job timeout.
    const offenders = allSteps()
      .filter(({ step }) => /(^|[;\s])(while|until)\s/m.test(step.run ?? ''))
      .map(({ where, step }) => `${where}: ${step.name ?? 'unnamed step'}`);

    expect(offenders, 'unbounded shell loops').toEqual([]);
  });

  test('N3: every step that runs Playwright directly generates the Gherkin tests first', () => {
    // Without `bddgen`, the features (features/*.feature) would silently not run: only the npm scripts and
    // scripts/run-suite.mjs generate them on their own.
    const offenders = allSteps()
      .filter(({ step }) => /\bplaywright test\b/.test(step.run ?? '') && !/\bbddgen\b/.test(step.run ?? ''))
      .map(({ where, step }) => `${where}: ${step.name ?? step.run?.split('\n')[0]}`);

    expect(offenders, 'playwright test without bddgen').toEqual([]);
  });

  test('N3: browsers are installed only through the bounded, cached install action', () => {
    // A raw `playwright install --with-deps` (npx or the Java CLI) waits on the Ubuntu mirror without limit (once
    // 29 minutes). The install-browsers action caches the OS packages; its script caps each attempt and retries.
    const INSTALL_ACTION = '.github/actions/install-browsers/action.yml';
    const offenders = allSteps()
      .filter(({ where }) => where.replaceAll('\\', '/') !== INSTALL_ACTION)
      .filter(({ step }) => /playwright\s+install|install\s+--with-deps|install-browsers\.sh/.test(step.run ?? ''))
      .map(({ where, step }) => `${where}: ${step.name ?? step.run?.split('\n')[0]}`);

    expect(offenders, 'browser installs outside the install-browsers action').toEqual([]);
  });
});

// Supply-chain rules: what the pipeline runs and what its token may do are fixed in the repository, not by whoever
// moves a tag or names a branch. Dependabot (github-actions) keeps the pinned versions current.
test.describe('Pipeline supply chain', { tag: [Tag.smoke, Tag.architecture] }, () => {
  test('N3: every external action is pinned to a full commit SHA, with its version as a comment', () => {
    const unpinned = allSteps()
      .filter(({ step }) => step.uses && !step.uses.startsWith('./') && !step.uses.startsWith('docker://'))
      .filter(({ step }) => !/@[0-9a-f]{40}$/.test(step.uses!))
      .map(({ where, step }) => `${where}: ${step.uses}`);
    // The YAML parser drops comments: read the lines to check that every pin names its version for reviewers.
    const unlabelled = [...workflows().map((w) => w.file), ...compositeActions().map((a) => a.file)].flatMap((file) =>
      readFileSync(join(ROOT, file), 'utf8')
        .split('\n')
        .filter((line) => /uses:\s*[^.\s][^@\s]*@[0-9a-f]{40}/.test(line) && !/#\s*v\d+\.\d+\.\d+/.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );

    expect(unpinned, 'actions referenced by a tag or branch (pin the commit SHA)').toEqual([]);
    expect(unlabelled, 'pinned actions without "# vX.Y.Z"').toEqual([]);
  });

  test('N3: every workflow declares its token permissions', () => {
    // Without a workflow-level block a job gets the repository's default token, which may be read-write everywhere.
    const undeclared = workflows()
      .filter((w) => w.permissions === undefined)
      .map((w) => w.file);

    expect(undeclared, 'workflows without a top-level permissions block').toEqual([]);
  });

  test('N3: no script interpolates inputs or event data', () => {
    // `${{ }}` is pasted into the script before the shell runs it: a branch name or input with quotes or `$(...)`
    // would run as code. Those values reach a script through env instead.
    const UNTRUSTED = /\$\{\{\s*(inputs\.|github\.event\.|github\.head_ref)/;
    const offenders = allSteps()
      .filter(({ step }) => UNTRUSTED.test(step.run ?? ''))
      .map(({ where, step }) => `${where}: ${step.name ?? step.run?.split('\n')[0]}`);

    expect(offenders, 'scripts with ${{ inputs.* }}, ${{ github.event.* }} or ${{ github.head_ref }}').toEqual([]);
  });
});

// The release gate (ADR 0019): its policy can only name what exists, and the nightly always decides it.
test.describe('Release gate', { tag: [Tag.smoke, Tag.architecture] }, () => {
  test("N3: the release gate's policy names only verdicts, priorities and checks that exist", () => {
    const policy = JSON.parse(readFileSync(join(ROOT, 'release-gate.json'), 'utf8')) as {
      allowedVerdicts: string[];
      requirementPriorities: string[];
      qualityChecks: string[];
    };
    // The verdicts scripts/pipeline-summary.mjs writes to summary.json.
    const verdicts = ['passed', 'flaky', 'rerun', 'unverified', 'failed', 'none'];
    const strategy = readFileSync(join(ROOT, 'docs', 'test-strategy.md'), 'utf8');
    const priorities = new Set(
      [...strategy.matchAll(/^\|\s*R\d+\s*\|(?:[^|]*\|){3}\s*([^|]+?)\s*\|/gm)].map((m) => m[1]),
    );
    const plan = readFileSync(join(ROOT, 'docs', 'test-plan.md'), 'utf8');
    const nIds = new Set([...plan.matchAll(/^\|\s*(N\d+)\s*\|/gm)].map((m) => m[1]));

    expect(priorities.size, 'no requirement rows found in docs/test-strategy.md').toBeGreaterThan(0);
    expect(
      policy.allowedVerdicts.filter((v) => !verdicts.includes(v)),
      'unknown verdicts',
    ).toEqual([]);
    expect(
      policy.requirementPriorities.filter((p) => !priorities.has(p)),
      'priorities no requirement has',
    ).toEqual([]);
    expect(
      policy.qualityChecks.filter((id) => !nIds.has(id)),
      'checks missing from docs/test-plan.md',
    ).toEqual([]);
    expect(
      [...nIds].filter((id) => !policy.qualityChecks.includes(id)),
      'N checks in the test plan the gate ignores',
    ).toEqual([]);
  });

  test('N3: the nightly decides the release gate after its summary, and publishes the attestation', () => {
    const nightly = workflows().find((w) => w.file === '.github/workflows/nightly-regression.yml');
    const steps = nightly?.jobs.summary?.steps ?? [];
    const at = (pattern: RegExp): number => steps.findIndex((s) => pattern.test(s.run ?? ''));
    const summary = at(/scripts\/pipeline-summary\.mjs/);
    const gate = at(/scripts\/release-gate\.mjs\s+summary\.json\s+--out\s+release-attestation\.json/);

    expect(summary, 'nightly › summary: the step that writes summary.json').toBeGreaterThanOrEqual(0);
    expect(gate, 'nightly › summary: the step that runs scripts/release-gate.mjs').toBeGreaterThan(summary);
    expect(
      steps.some((s) => s.uses?.startsWith('actions/upload-artifact') && s.with?.path === 'release-attestation.json'),
      'nightly › summary: release-attestation.json uploaded as an artifact',
    ).toBe(true);
  });
});
