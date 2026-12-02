// The requirements this suite is traced to: the risk table of docs/test-strategy.md (§2), one row per requirement
// with a stable ID (R1, R2, …), its priority and the test IDs that cover it. Read by the Xray export
// (scripts/export-xray.mjs, which labels each test with its requirements) and by the results page
// (scripts/pages-site.mjs, which shows the matrix with the latest results). The table stays the one place to edit.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Test IDs as the test plan writes them: A0, U6, S2, N4, … (aliases such as "U6 (S1)" count as both). */
const ID = /\b[AUSNC]\d+\b/g;

/**
 * Requirements from the markdown of docs/test-strategy.md: [{ id, journey, impact, priority, layer, tests, note }].
 * `tests` are the IDs in the "Covered by" column before a ";" (what follows names removed tests and their reason).
 */
export function requirements(markdown) {
  const lines = markdown.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\|\s*ID\s*\|\s*Journey\s*\|/.test(l));
  if (at < 0) throw new Error('docs/test-strategy.md: no risk table with an "ID | Journey" header');
  const header = lines[at].split('|').map((c) => c.trim().toLowerCase());
  const col = (name) => header.findIndex((c) => c.startsWith(name));
  const rows = [];
  for (const line of lines.slice(at + 2)) {
    if (!line.startsWith('|')) break;
    const c = line.split('|').map((x) => x.trim());
    const covered = c[col('covered by')] ?? '';
    const [ids, ...rest] = covered.split(';');
    rows.push({
      id: c[col('id')],
      journey: c[col('journey')],
      impact: c[col('business impact')],
      priority: c[col('priority')],
      layer: c[col('layer')],
      tests: [...new Set(ids.match(ID) ?? [])],
      note: rest.join(';').trim(),
    });
  }
  return rows;
}

export function readRequirements(root = process.cwd()) {
  return requirements(readFileSync(join(root, 'docs', 'test-strategy.md'), 'utf8'));
}

/** Test-plan aliases (docs/test-plan.md, "How IDs work"): one test, two IDs. U6 is the first journey, S1. */
export const ALIASES = { U6: 'S1' };

/** A requirement's test IDs as the results name them: "U6 (S1)" is one test, counted once under U6. */
export const resultIds = (req) => req.tests.filter((t) => !req.tests.some((k) => ALIASES[k] === t));

/** Requirement IDs per test ID, e.g. { U6: ['R3'], A9: ['R3'] }. */
export function requirementsByTest(reqs) {
  const map = {};
  for (const r of reqs) for (const t of r.tests) (map[t] ??= []).push(r.id);
  return map;
}
