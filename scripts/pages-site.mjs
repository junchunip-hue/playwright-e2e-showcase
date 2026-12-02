// Builds the nightly's GitHub Pages landing page, so the README badges open one page for both languages:
//   index.html       the verdict, the quality KPIs (scripts/kpis.mjs), both lanes with their counts (the badge's total, split), the failure controls,
//                    TypeScript vs Java per test ID, flaky tests, failed tests with their failed and not-run steps,
//                    and the nightly history
//   typescript/      the merged Playwright HTML report (put there by the workflow)
//   java/            the Java results as the same kind of Playwright HTML report (scripts/java-report.mjs, workflow)
// Every page carries the same navigation bar (scripts/site-nav.mjs): back one level, a breadcrumb up to the README.
// Usage: node scripts/pages-site.mjs <summary.json> <site-dir> [pr-feedback.json]
//   summary.json comes from pipeline-summary.mjs (env SUMMARY_JSON); <site-dir>/history.json and streak.json from
//   nightly-history.mjs; pr-feedback.json from pr-feedback.mjs. Missing inputs leave their section out instead of
//   failing the publish. Also writes <site-dir>/kpis.json and the README's KPI badges (kpi-*.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { badges, kpis, percent } from './kpis.mjs';
import { CODE_FONT, TEXT_FONT } from './report-fonts.mjs';
// The site's navigation bar, the same on every page: back one level, or any level above.
import { NAV_CSS, navBar, REPO } from './site-nav.mjs';
import { ALIASES, readRequirements, resultIds } from './traceability.mjs';

const [summaryFile, siteDir, feedbackFile] = process.argv.slice(2);
if (!summaryFile || !siteDir) {
  console.error('Usage: node scripts/pages-site.mjs <summary.json> <site-dir>');
  process.exit(2);
}
const read = (file) => {
  try {
    return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
};
const summary = read(summaryFile);
const history = read(join(siteDir, 'history.json')) ?? [];
const streak = read(join(siteDir, 'streak.json'));
const feedback = read(feedbackFile);

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

const VERDICT = {
  passed: { cls: 'ok', icon: '✅', title: 'Passed', text: 'no failed and no flaky tests' },
  flaky: {
    cls: 'flaky',
    icon: '⚠️',
    title: 'Passed with flaky',
    text: 'every test passed in the end, but some only on a retry',
  },
  rerun: {
    cls: 'flaky',
    icon: '⚠️',
    title: 'Passed on a rerun',
    text: 'every test passed on this attempt, but an earlier one did not',
  },
  failed: { cls: 'bad', icon: '❌', title: 'Failed', text: '' },
  unverified: {
    cls: 'flaky',
    icon: '⚠️',
    title: 'Unverified',
    text: 'what ran passed, but the planned test list is missing',
  },
  none: { cls: 'skip', icon: '⏹️', title: 'No result', text: 'neither lane ran' },
};

// --- Page shell ---------------------------------------------------------------------------------------------------

const STYLE = `
:root{--bg:#fff;--fg:#1f2328;--muted:#59636e;--line:#d1d9e0;--card:#f6f8fa;--link:#0969da;
--ok-bg:#eaf3de;--ok-fg:#27500a;--ok-line:#3b6d11;--flaky-bg:#faeeda;--flaky-fg:#633806;--flaky-line:#b07a1c;
--bad-bg:#fcebeb;--bad-fg:#791f1f;--bad-line:#a32d2d;--skip-bg:#f1efe8;--skip-fg:#444441;--skip-line:#5f5e5a}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#e6edf3;--muted:#9198a1;--line:#3d444d;--card:#151b23;--link:#4493f8;
--ok-bg:#16260d;--ok-fg:#b5dd8f;--ok-line:#5a9a2a;--flaky-bg:#2e2210;--flaky-fg:#f0c674;--flaky-line:#b07a1c;
--bad-bg:#2d1212;--bad-fg:#f2a7a7;--bad-line:#c94a4a;--skip-bg:#1f1f1c;--skip-fg:#c9c7bf;--skip-line:#77766f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 ${TEXT_FONT}}
main{max-width:980px;margin:0 auto;padding:24px 16px 48px}a{color:var(--link)}h1{font-size:24px;margin:0 0 4px}
h2{font-size:18px;margin:32px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}.muted{color:var(--muted)}
.verdict{margin:18px 0;padding:14px 16px;border-radius:8px;border-left:5px solid}.verdict strong{font-size:17px}
.ok{background:var(--ok-bg);color:var(--ok-fg);border-color:var(--ok-line)}.flaky{background:var(--flaky-bg);color:var(--flaky-fg);border-color:var(--flaky-line)}
.bad{background:var(--bad-bg);color:var(--bad-fg);border-color:var(--bad-line)}.skip{background:var(--skip-bg);color:var(--skip-fg);border-color:var(--skip-line)}
.lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.lane{border:1px solid var(--line);border-radius:8px;padding:14px 16px;background:var(--card);display:flex;flex-direction:column}
.lane>div:last-of-type{margin-bottom:10px}.lane .button{margin-top:auto;align-self:flex-start}.lane h3{margin:0 0 6px;font-size:16px}
.big{font-size:28px;font-weight:600}
.button{display:inline-flex;align-items:center;gap:8px;margin-top:12px;padding:9px 16px;border-radius:8px;
  border:1.5px solid var(--link);color:var(--link);background:var(--bg);background:color-mix(in srgb,var(--link) 7%,var(--bg));
  font-weight:600;font-size:14.5px;letter-spacing:.01em;text-decoration:none;box-shadow:0 1px 2px rgba(31,35,40,.08);
  transition:background-color .15s ease,color .15s ease,box-shadow .15s ease}
.button span{transition:transform .15s ease}
.button:hover{background:var(--link);color:var(--bg);box-shadow:0 3px 10px rgba(9,105,218,.25)}.button:hover span{transform:translateX(3px)}
.button:focus-visible{outline:2px solid var(--link);outline-offset:3px}
@media (prefers-reduced-motion:reduce){.button,.button span{transition:none}}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}.scroll{overflow-x:auto}code{font:12.5px ${CODE_FONT};font-variant-ligatures:none}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 10px}
.kpi{border-radius:8px;padding:12px 14px;background:var(--card);border:1px solid var(--line)}
.kpi-label{font-size:13px;color:var(--muted)}.kpi-value{font-size:30px;font-weight:600;line-height:1.25;font-variant-numeric:tabular-nums}
.kpi-value span{font-size:15px;font-weight:400;color:var(--muted)}.kpi-note{font-size:13px;color:var(--muted)}
.kpi-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--skip-line)}
.kpi-ok .kpi-dot{background:var(--ok-line)}.kpi-warn .kpi-dot{background:var(--flaky-line)}.kpi-bad .kpi-dot{background:var(--bad-line)}
.charts{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:10px;margin-bottom:10px}.charts.even{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
@media (max-width:700px){.charts,.charts.even{grid-template-columns:minmax(0,1fr)}}
.chart{margin:0;border:1px solid var(--line);border-radius:8px;padding:10px 12px}figcaption{font-size:13px;color:var(--muted);margin-bottom:6px}
.chart svg{width:100%;height:auto;display:block}.ch-grid{stroke:var(--line);stroke-width:1}.ch-text{fill:var(--muted);font-size:11px}
.ch-target{stroke:var(--ok-line);stroke-width:1.5;stroke-dasharray:5 4}.ch-median{fill:none;stroke:var(--link);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.ch-p90{fill:none;stroke:var(--muted);stroke-width:1.5;stroke-dasharray:2 3}.ch-point{fill:var(--link);stroke:var(--bg);stroke-width:2}
.ring-bg{fill:none;stroke:var(--line);stroke-width:16}.ring-escaped{stroke:var(--bad-line)}.ring-stopped{fill:none;stroke:var(--ok-line);stroke-width:16}
.ch-big{fill:var(--fg);font-size:20px;font-weight:600}.ch-label{fill:var(--fg);font-size:13px}.key-stopped{fill:var(--ok-line)}.key-escaped{fill:var(--bad-line)}
.strip{display:flex;flex-wrap:wrap;gap:3px}.cell{width:10px;height:16px;border-radius:2px;background:var(--ok-line)}.cell.flaky{background:var(--flaky-line)}.cell.bad{background:var(--bad-line)}
.bar{display:flex;height:16px;border-radius:4px;overflow:hidden;gap:2px;background:var(--line)}.bar .same{background:var(--ok-line)}.bar .differ{background:var(--bad-line)}.bar .missing{background:var(--flaky-line)}
.legend{margin:6px 0 0;font-size:12.5px;color:var(--muted)}.key{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px 0 10px;vertical-align:-1px}.key:first-child{margin-left:0}
.key.ok,.key.same{background:var(--ok-line)}.key.flaky,.key.missing{background:var(--flaky-line)}.key.bad,.key.differ{background:var(--bad-line)}
.key.median{background:var(--link)}.key.p90{background:var(--muted)}
details.how{margin-top:10px}details.how ul{margin:4px 0 8px;padding:0 16px 0 34px;font-size:14px}details.how li{margin:4px 0}
.dots{display:flex;flex-wrap:wrap;gap:6px}.dot{display:inline-block;min-width:44px;text-align:center;padding:3px 6px;border-radius:6px;border:1px solid;text-decoration:none;font-size:13px}
details{border:1px solid var(--line);border-radius:6px;margin:6px 0;background:var(--card)}summary{cursor:pointer;padding:8px 10px}
details ol{margin:0 0 10px;padding:0 12px 0 40px}details p{margin:6px 12px}.step-failed,.step-undefined{color:var(--bad-fg)}.step-skipped,.step-pending{color:var(--muted)}`;

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${STYLE}${NAV_CSS}</style></head>
<body>${navBar(
    { href: `${REPO}#readme`, label: 'Project README' },
    [{ href: `${REPO}#readme`, label: 'Project README' }, { label: 'Nightly results' }],
    { about: false },
  )}<main>${body}</main></body></html>
`;
}

// --- Landing page -------------------------------------------------------------------------------------------------

const cell = (r) => {
  if (!r) return '–';
  const parts = [];
  if (r.passed || !(r.flaky || r.failed || r.skipped || r.notRun)) parts.push(`${r.passed} ✅`);
  if (r.notRun) parts.push(r.notRunCountUnknown ? '⛔ not run' : `${r.notRun} ⛔ not run`);
  if (r.flaky) parts.push(`${r.flaky} ⚠️ flaky`);
  if (r.failed) parts.push(`${r.failed} ❌`);
  if (r.skipped) parts.push(`${r.skipped} ⏭️ skipped`);
  return parts.join(' · ');
};
const runCounts = (runs) => {
  if (!runs) return 'no results';
  return [
    `${runs.passed + runs.flaky} passed`,
    `${runs.flaky} flaky`,
    `${runs.failed} failed`,
    ...(runs.notRun ? [`${runs.notRun} not run`] : []),
    ...(runs.skipped ? [`${runs.skipped} skipped`] : []),
  ].join(' · ');
};
const total = (runs) => (runs ? runs.passed + runs.flaky + runs.failed + runs.notRun + runs.skipped : 0);
const rowRuns = (r) => (r ? r.passed + r.flaky + r.failed + r.notRun + r.skipped : 0);
const withAlias = (id) => (ALIASES[id] ? `${id} (${ALIASES[id]})` : id);
/** The test plan's order: API, UI, journeys, then the TypeScript-only checks. */
const LAYER = 'AUSN';
const byPlanOrder = (a, b) => LAYER.indexOf(a[0]) - LAYER.indexOf(b[0]) || Number(a.slice(1)) - Number(b.slice(1));

/** "9 in a row" or "3 in a row (goal 5)" from streak.json → "9 clean nightlies in a row". */
const streakText = (message) => {
  const m = /^(\d+) in a row(.*)$/.exec(message ?? '');
  return m ? `${m[1]} clean ${Number(m[1]) === 1 ? 'nightly' : 'nightlies'} in a row${m[2]}` : message;
};

/** One test ID's latest result over both languages: the worst outcome wins. */
const idState = (row) => {
  if (!row) return { icon: '–', worst: 0 };
  const sum = (k) => (row.ts?.[k] ?? 0) + (row.java?.[k] ?? 0);
  if (sum('failed')) return { icon: '❌', worst: 4 };
  if (sum('notRun') || sum('skipped')) return { icon: '⛔', worst: 3 };
  if (sum('flaky')) return { icon: '⚠️', worst: 2 };
  return { icon: '✅', worst: 1 };
};

/**
 * Requirements → tests → latest result (docs/test-strategy.md §2, scripts/traceability.mjs): what a PM or an auditor
 * asks of a test suite. A requirement is as good as its worst test; one without tests says so instead of passing.
 */
function traceability(s) {
  let reqs;
  try {
    reqs = readRequirements();
  } catch (e) {
    return `<h2 id="traceability">Requirements traceability</h2><p>⚠️ Could not read the requirements: ${esc(e.message)}</p>`;
  }
  const byId = new Map(s.rows.map((r) => [r.id, r]));
  const traced = new Set(reqs.flatMap((r) => r.tests));
  const untraced = s.rows.map((r) => r.id).filter((id) => !traced.has(id) && !(ALIASES[id] && traced.has(ALIASES[id])));
  const LABEL = ['not covered', 'passed', 'passed, with a flaky test', 'a test did not run', 'a test failed'];
  const rows = reqs.map((r) => {
    // "U6 (S1)" is one test with two IDs: shown once, under the ID the results use.
    const ids = resultIds(r);
    const tests = ids.map((t) => [withAlias(t), idState(byId.get(t))]);
    const ran = tests.filter(([, st]) => st.worst);
    const worst = Math.max(0, ...ran.map(([, st]) => st.worst));
    const status = ran.length ? `${['', '✅', '⚠️', '⛔', '❌'][worst]} ${LABEL[worst]}` : `– ${LABEL[0]}`;
    const list = tests.length ? tests.map(([t, st]) => `${st.icon} ${esc(t)}`).join(' · ') : '–';
    return `<tr><td>${esc(r.id)}</td><td>${esc(r.journey)}</td><td>${esc(r.priority)}</td><td>${list}${r.note ? `<br><span class="muted">${esc(r.note)}</span>` : ''}</td><td>${status}</td></tr>`;
  });
  const xray = existsSync(join(siteDir, 'xray', 'xray-typescript.json'))
    ? ' The same results in Xray\'s import format, one Test Execution per language: <a href="xray/xray-typescript.json">xray-typescript.json</a>, <a href="xray/xray-java.json">xray-java.json</a>.'
    : '';
  return `<h2 id="traceability">Requirements traceability</h2>
<p>Each requirement is a row of the risk table in <a href="${REPO}/blob/master/docs/test-strategy.md">test-strategy.md</a>; its tests show their latest result in both languages.${xray}</p>
<div class="scroll"><table><tr><th>ID</th><th>Requirement</th><th>Priority</th><th>Tests</th><th>Status</th></tr>
${rows.join('\n')}
</table></div>
<p class="muted">Not tied to one requirement, they apply to all: ${untraced.sort(byPlanOrder).map(esc).join(', ') || 'none'} (contracts, visual, accessibility, architecture, API security).</p>`;
}

/** The four quality KPIs (ADR 0018): a row of tiles, the charts behind them, and how each is measured. */
function kpiCards(k) {
  const fb = k.feedback;
  const fl = k.flake;
  const dx = k.detection;
  const dr = k.drift;
  const days = `last ${k.window.days} days`;
  const STATUS = { ok: 'on target', warn: 'to watch', bad: 'off target', none: 'not measured' };
  // Status in words as well as colour: "on target (≤ 10 min) · p90 6.7".
  const tile = (status, label, value, unit, target, fact) =>
    `<div class="kpi kpi-${status}"><div class="kpi-label">${label}</div><div class="kpi-value">${esc(value)}<span>${unit}</span></div><div class="kpi-note"><span class="kpi-dot"></span>${STATUS[status]}${target ? ` (${target})` : ''}${fact ? ` · ${fact}` : ''}</div></div>`;
  const num = (rate) => (rate === null || rate === undefined ? '–' : percent(rate).replace('%', ''));
  const tiles = [
    tile(
      fb?.status ?? 'none',
      'PR feedback',
      fb?.medianMinutes ?? '–',
      fb?.medianMinutes != null ? ' min' : '',
      '≤ 10 min',
      fb?.p90Minutes != null ? `p90 ${esc(fb.p90Minutes)}` : '',
    ),
    tile(
      fl.status,
      'Flaky nightlies',
      num(fl.nightlyRate),
      fl.nightlyRate !== null ? '%' : '',
      'target 0',
      `${fl.flakyNightlies} of ${fl.nightlies}`,
    ),
    tile(
      dx.status,
      'Caught before master',
      num(dx.contained),
      dx.contained !== null ? '%' : '',
      '',
      dx.controls ? `controls ${dx.caught}/${dx.controls}` : '',
    ),
    tile(
      dr.status,
      'TS ↔ Java drift',
      num(dr.rate),
      dr.rate !== null ? '%' : '',
      'target 0',
      `${dr.both} of ${dr.ids} IDs`,
    ),
  ];

  const strip = fl.runs
    .map(
      (r) =>
        `<a class="cell ${{ passed: 'ok', failed: 'bad' }[r.verdict] ?? 'flaky'}" href="${REPO}/actions/runs/${esc(r.id)}" title="${esc(`#${r.run} · ${r.date} · ${r.verdict}`)}"></a>`,
    )
    .join('');
  const charts = `<div class="charts">
<figure class="chart"><figcaption>PR feedback per day (minutes), ${days}</figcaption>${trendSvg(fb?.daily, 10)}</figure>
<figure class="chart"><figcaption>Where red runs were stopped, ${days}</figcaption>${containmentSvg(dx.redPrRuns, dx.redNightlies)}</figure>
</div><div class="charts even">
<figure class="chart"><figcaption>Nightlies on <code>master</code>, ${days}, oldest first</figcaption><div class="strip">${strip}</div>
<p class="legend"><span class="key ok"></span>passed <span class="key flaky"></span>flaky or rerun <span class="key bad"></span>failed</p></figure>
<figure class="chart"><figcaption>A, U and S IDs by language, tonight</figcaption>${parityBar(dr)}</figure>
</div>`;

  const details = `<details class="how"><summary>How each is measured</summary><ul>
<li><strong>PR feedback</strong>: minutes from a push to a PR until the PR gate's verdict (both languages), first attempts that passed or failed; ${fb?.runs ? `${plural(fb.runs, 'run')} on ${plural(fb.prs, 'PR')}, ${days}` : 'not measured on this run'}.</li>
<li><strong>Flaky nightlies</strong>: nightlies on <code>master</code> with a test that passed only on a retry, ${days}${fl.rate !== null ? `; per test run ${percent(fl.rate)} (${fl.flakyTests} of ${fl.tests}, over the ${plural(fl.countedNightlies, 'nightly', 'nightlies')} that recorded counts)` : ''}.</li>
<li><strong>Caught before master</strong>: of the red runs in the ${days}, the share the PR gate stopped (${dx.redPrRuns ?? '–'} red PR gate runs on ${dx.stoppedPrs ?? '–'} PRs) rather than a nightly on <code>master</code> (${dx.redNightlies}). The failure controls ${esc(dx.controlIds.join(', ')) || '–'} show tonight that a failure is caught and reported: ${dx.caught} of ${dx.controls}, in both languages.</li>
<li><strong>TS ↔ Java drift</strong>: A, U and S IDs not run in both languages tonight, or with a different result in each${dr.missing.length ? ` (missing: ${esc(dr.missing.join(', '))})` : ''}${dr.differ.length ? ` (different: ${esc(dr.differ.join(', '))})` : ''}.</li>
</ul><p>Computed by every nightly from the pipeline's own data, never typed in: the PR gate's runs from the GitHub API, the nightly history and this run's results (<a href="kpis.json">kpis.json</a>, ADR 0018).</p></details>`;

  return `<h2 id="kpis">Quality KPIs</h2><div class="kpis">${tiles.join('\n')}</div>\n${charts}\n${details}`;
}

const shortDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The daily median and p90 against the target, as inline SVG: no script, follows the colour scheme. */
function trendSvg(daily, target) {
  if (!daily?.length) return '<p class="muted">No PR gate runs in this window.</p>';
  const [W, H, L, R, T, B] = [440, 170, 30, 10, 12, 22];
  // The scale fits the medians and the target; a p90 above it is drawn at the top edge with its value.
  const top = Math.ceil(Math.max(target * 1.5, ...daily.map((d) => d.medianMinutes * 1.2)) / 5) * 5;
  const capped = (v) => Math.min(v, top);
  const t0 = Date.parse(daily[0].date);
  const span = Math.max(Date.parse(daily.at(-1).date) - t0, 86_400_000);
  const x = (d) => (L + ((Date.parse(d) - t0) / span) * (W - L - R)).toFixed(1);
  const y = (v) => (H - B - (v / top) * (H - B - T)).toFixed(1);
  const line = (key) => daily.map((d) => `${x(d.date)},${y(capped(d[key]))}`).join(' ');
  // A p90 above the scale keeps its real value as a label at the top edge.
  const over = daily
    .filter((d) => d.p90Minutes > top)
    .map(
      (d) =>
        `<text class="ch-text" x="${x(d.date)}" y="${T + 8}" text-anchor="start" dx="5">p90 ${esc(d.p90Minutes)}</text>`,
    )
    .join('');
  const grid = [];
  for (let v = 0; v <= top; v += 5) {
    grid.push(
      `<line class="ch-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ch-text" x="${L - 6}" y="${Number(y(v)) + 4}" text-anchor="end">${v}</text>`,
    );
  }
  const last = daily.at(-1);
  const points = daily
    .map(
      (d) =>
        `<circle class="ch-point" cx="${x(d.date)}" cy="${y(d.medianMinutes)}" r="3.5"><title>${esc(`${d.date}: median ${d.medianMinutes} min, p90 ${d.p90Minutes} min, ${plural(d.runs, 'run')}${d.failed ? `, ${d.failed} red` : ''}`)}</title></circle>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="PR feedback per day: median from ${esc(daily[0].medianMinutes)} to ${esc(last.medianMinutes)} minutes, target ${target}">
${grid.join('')}
<line class="ch-target" x1="${L}" x2="${W - R}" y1="${y(target)}" y2="${y(target)}"/><text class="ch-text" x="${W - R}" y="${Number(y(target)) - 5}" text-anchor="end">target ${target} min</text>
<polyline class="ch-p90" points="${line('p90Minutes')}"/><polyline class="ch-median" points="${line('medianMinutes')}"/>${points}${over}
<text class="ch-text" x="${L}" y="${H - 5}">${esc(shortDate(daily[0].date))}</text><text class="ch-text" x="${W - R}" y="${H - 5}" text-anchor="end">${esc(shortDate(last.date))}</text>
</svg><p class="legend"><span class="key median"></span>median <span class="key p90"></span>p90 (dotted) · hover a point for the day</p>`;
}

/** Red PR gate runs (stopped before master) against red nightlies on master, as a ring. */
function containmentSvg(stopped, escaped) {
  if (stopped === null || stopped === undefined) return '<p class="muted">Not measured on this run.</p>';
  const total = stopped + escaped;
  const r = 46;
  const c = 2 * Math.PI * r;
  const arc = total ? (stopped / total) * c : 0;
  const ring = arc
    ? `<circle class="ring-stopped" cx="60" cy="60" r="${r}" stroke-dasharray="${arc.toFixed(1)} ${(c - arc).toFixed(1)}"/>`
    : '';
  return `<svg viewBox="0 0 240 120" role="img" aria-label="${stopped} red runs stopped at the PR gate, ${escaped} red nightlies on master">
<g transform="rotate(-90 60 60)"><circle class="ring-bg${total ? ' ring-escaped' : ''}" cx="60" cy="60" r="${r}"/>${ring}</g>
<text class="ch-big" x="60" y="67" text-anchor="middle">${total ? `${Math.round((stopped / total) * 100)}%` : '–'}</text>
<rect class="key-stopped" x="130" y="40" width="10" height="10" rx="2"/><text class="ch-label" x="146" y="49">PR gate ${stopped}</text>
<rect class="key-escaped" x="130" y="66" width="10" height="10" rx="2"/><text class="ch-label" x="146" y="75">master ${escaped}</text>
</svg><p class="legend">${total ? `${plural(stopped, 'red run')} never reached <code>master</code>` : 'No red run in this window.'}</p>`;
}

/** A, U and S IDs run in both languages with the same result, with a different one, or in one language only. */
function parityBar(d) {
  const same = d.both - d.differ.length;
  const seg = (n, cls) => (n ? `<span class="${cls}" style="flex:${n}"></span>` : '');
  return `<div class="bar">${seg(same, 'same')}${seg(d.differ.length, 'differ')}${seg(d.missing.length, 'missing')}</div>
<p class="legend"><span class="key same"></span>both, same result ${same} <span class="key differ"></span>different result ${d.differ.length} <span class="key missing"></span>one language only ${d.missing.length}</p>`;
}

function landing(s) {
  if (!s) return page('Nightly results', '<h1>Nightly results</h1><p>No summary for the latest nightly.</p>');
  const v = VERDICT[s.verdict] ?? VERDICT.none;
  const when = new Date(s.date).toUTCString().replace(' GMT', ' UTC');
  const ts = s.lanes.ts;
  const jv = s.lanes.java;
  const badgeTotal = (ts.runs ? ts.runs.passed + ts.runs.flaky : 0) + (jv.runs ? jv.runs.passed + jv.runs.flaky : 0);
  const failedText =
    s.verdict === 'failed'
      ? [...s.problems, ...(s.cause ? [`cause: ${s.cause}`] : [])].join('; ') || 'a job ended red'
      : v.text;

  // The test runs with a plan ID, and the rest: the sign-in setup, which a shard runs before its browser tests.
  const tsTests = s.rows.reduce((n, r) => n + rowRuns(r.ts), 0);
  const tsSetup = Math.max(total(ts.runs) - tsTests, 0);
  // The failure control (C IDs): fails on purpose, never counted; shows on a known example how a failure is reported.
  // Named in the verdict box and on both lane cards (the TypeScript report counts it as 1 failed), and shown right
  // below the cards, so it is seen before the long tables.
  const control = s.control ?? [];
  const controlFailed = control.filter((f) => f.failed);
  const controlIds = [...new Set(control.map((f) => f.id))].join(', ');
  const controlNote = control.length
    ? `<br>Failure controls ${esc(controlIds)}: ${controlFailed.length === control.length ? 'failed on purpose, as intended' : '⚠️ did not fail: check the failure reporting'}, not counted. <a href="#control">See where they failed ↓</a>`
    : '';
  const tsControl = control.filter((f) => !f.project.startsWith('Java')).length;
  const javaControl = control.length - tsControl;
  const controlHtml = control.length
    ? `<h2 id="control">Failure controls (not counted)</h2>
<p>${esc(controlIds)} fail on purpose every night, in both languages, so this page always shows what a failure looks
like: the steps before it passed, the failing step with its error, and the steps after it not run. C1 is an API test
(no page, so no screenshot and, as in Java, no trace); C2 is a UI test, with a screenshot of the page at the failed step
(click it in the report to enlarge or download it) and its trace. They are left out of the verdict, the counts above, the badge and the clean streak. Open
them in the <a href="typescript/#?q=@control">TypeScript report</a> or the <a href="java/#?q=@control">Java report</a>:
in both they are the failed tests.</p>
<div class="scroll"><table><tr><th>ID</th><th>Where</th><th>Result</th><th>Failed at step</th><th>Not run after it</th></tr>
${control.map((f) => `<tr><td>${esc(f.id)}</td><td>${esc(f.project)}</td><td>${esc(f.failed ? 'failed, as intended' : '⚠️ did not fail: check the failure reporting')}</td><td>${f.step ? `❌ ${esc(f.step)}` : '–'}${f.error ? `<br><code>${esc(f.error.slice(0, 200))}</code>` : ''}</td><td>${f.notRun.length ? f.notRun.map((st) => `⏭️ ${esc(st)}`).join('<br>') : '–'}</td></tr>`).join('\n')}
</table></div>`
    : '';

  const sections = [];
  sections.push(`<h1>Nightly results</h1>
<p class="muted">Playwright E2E Showcase: the same Gherkin scenarios in TypeScript and Java, against our own Toolshop.
<a href="${REPO}#readme">About the project</a></p>
<div class="verdict ${v.cls}"><strong>${v.icon} ${esc(v.title)}</strong>${failedText ? `: ${esc(failedText)}` : ''}<br>
${s.rerunNote ? `${esc(s.rerunNote)}<br>` : ''}${controlNote ? `${controlNote.slice(4)}<br>` : ''}
<span>${esc(when)}${s.run.url ? ` · <a href="${esc(s.run.url)}">run #${esc(s.run.number)}</a>` : ''}${s.run.sha ? ` · commit <a href="${REPO}/commit/${esc(s.run.sha)}"><code>${esc(s.run.sha)}</code></a>` : ''}</span></div>`);

  sections.push(kpiCards(kpis({ summary: s, history, feedback })));

  sections.push(`<div class="lanes">
<div class="lane"><h3>TypeScript</h3><div class="big">${total(ts.runs)}</div>
<div class="muted">${tsTests} test runs: API, performance, security and architecture checks, and browser tests on Chromium, Firefox and WebKit${tsSetup ? ` + ${plural(tsSetup, 'sign-in setup')} (one per shard with browser tests)` : ''}</div><div>${esc(runCounts(ts.runs))}</div>
${tsControl ? `<div class="muted">The report also lists the failure controls as ${tsControl} failed (${total(ts.runs) + tsControl} tests in all): on purpose, not counted.</div>` : ''}
<a class="button" href="typescript/">Open the TypeScript report <span aria-hidden="true">→</span></a></div>
<div class="lane"><h3>Java</h3><div class="big">${total(jv.runs)}</div>
<div class="muted">test cases of the same feature files (Cucumber-JVM, Chromium)</div><div>${esc(runCounts(jv.runs))}</div>
${javaControl ? `<div class="muted">The report also lists the failure controls as ${javaControl} failed (${total(jv.runs) + javaControl} tests in all): on purpose, not counted.</div>` : ''}
<a class="button" href="java/">Open the Java report <span aria-hidden="true">→</span></a></div>
</div>
<p class="muted">The README's "nightly tests" badge shows ${badgeTotal} passed: TypeScript and Java together.</p>
${controlHtml}`);

  if (s.failedJobs?.length) {
    sections.push(`<h2>What failed</h2><div class="scroll"><table><tr><th>Job</th><th>Failed step</th><th>What it reported</th></tr>
${s.failedJobs.map((j) => `<tr><td>❌ <a href="${esc(j.url)}">${esc(j.name)}</a></td><td>${esc(j.steps.join(', ') || (j.timedOut ? 'timed out' : '–'))}</td><td>${j.why.map(esc).join('<br>') || 'see the job log'}</td></tr>`).join('\n')}
</table></div>`);
  }

  // Each failed test: the step where it failed, and the steps after it, which did not run.
  if (s.failed?.length) {
    sections.push(`<h2>Failed tests</h2><p>${plural(s.failed.length, 'test')} failed. Each stops at its first failing step; the steps after it did not run.</p>
<div class="scroll"><table><tr><th>ID</th><th>Where</th><th>Test</th><th>Failed at step</th><th>Not run after it</th></tr>
${s.failed.map((f) => `<tr><td>❌ ${esc(f.id)}</td><td>${esc(f.project)}</td><td>${esc(f.title)}<br><code>${esc(f.where)}</code></td><td>${f.step ? `❌ ${esc(f.step)}` : '–'}${f.error ? `<br><code>${esc(f.error.slice(0, 200))}</code>` : ''}</td><td>${f.notRun.length ? f.notRun.map((st) => `⏭️ ${esc(st)}`).join('<br>') : '–'}</td></tr>`).join('\n')}
</table></div>`);
  }

  if (!s.flaky?.length && s.verdict !== 'failed' && s.verdict !== 'none') {
    sections.push('<h2>Flaky tests</h2><p>No flaky tests in this run: no test needed a retry to pass.</p>');
  }
  if (s.flaky?.length) {
    const ATTEMPT = { passed: '✅', failed: '❌', timedOut: '⏱️', interrupted: '⏹️', skipped: '⏭️' };
    sections.push(`<h2>Flaky tests</h2><p>${plural(s.flaky.length, 'test')} passed only on a retry: the run counts as passed, but the cause gets fixed.</p>
<div class="scroll"><table><tr><th>ID</th><th>Where</th><th>Test</th><th>Attempts</th><th>First failure</th></tr>
${s.flaky.map((f) => `<tr><td>⚠️ ${esc(f.id)}</td><td>${esc(f.project)}</td><td>${esc(f.title)}<br><code>${esc(f.where)}</code></td><td>${f.attempts.map((a) => ATTEMPT[a] ?? esc(a)).join(' → ')}</td><td><code>${esc((f.error ?? '').slice(0, 200)) || '–'}</code></td></tr>`).join('\n')}
</table></div>`);
  }

  sections.push(`<h2>TypeScript vs Java by test ID</h2><div class="scroll"><table><tr><th>ID</th><th>TypeScript</th><th>Java</th><th>Coverage</th></tr>
${[...s.rows]
  .sort((a, b) => byPlanOrder(a.id, b.id))
  .map(
    (r) =>
      `<tr><td>${esc(withAlias(r.id))}</td><td>${cell(r.ts)}</td><td>${cell(r.java)}</td><td>${esc(r.coverage)}</td></tr>`,
  )
  .join('\n')}
</table></div>
<p class="muted">Every A, U and S ID runs in both languages; N IDs (visual, accessibility, architecture, API performance, API security) are TypeScript-only.
TypeScript runs U and S IDs once per browser (Chromium, Firefox, WebKit), A and N IDs once. U6 is also S1, the first journey.${control.length ? ` The failure controls (${esc(controlIds)}) are not in this table: they are shown above, not counted.` : ''}</p>`);

  sections.push(traceability(s));

  if (history.length) {
    const cls = { passed: 'ok', flaky: 'flaky', rerun: 'flaky', failed: 'bad', unverified: 'flaky' };
    const recent = history.slice(-30).reverse();
    sections.push(`<h2 id="history">Nightly history</h2>
<p>${streak ? `<strong>${esc(streakText(streak.message))}</strong> (no failed, flaky, skipped or not-run test in either language, and no rerun; the failure controls do not count). ` : ''}Latest first${history.length > recent.length ? ` (the last ${recent.length} of ${history.length})` : ''}; each links to its run.</p>
<div class="dots">${recent.map((r) => `<a class="dot ${cls[r.verdict] ?? 'skip'}" href="${REPO}/actions/runs/${esc(r.id)}" title="${esc(`#${r.run} · ${r.date} · ${r.verdict}${r.note ? ` · ${r.note}` : ''}`)}">#${esc(r.run)}</a>`).join('')}</div>
<p class="muted">Green passed · gold flaky, passed on a rerun or unverified · red failed. Only nightlies on <code>master</code> are listed: a missing number is a run of the same workflow on a branch or a pull request, which never publishes here. Data: <a href="history.json">history.json</a>.</p>`);
  }

  sections.push(
    `<p class="muted" style="margin-top:32px">Java test cases on this run: ${total(jv.runs)}${javaControl ? ', plus the failure controls' : ''}. Built by <code>scripts/pages-site.mjs</code> from the same results as the run's summary; both reports are Playwright HTML reports (Java: <code>scripts/java-report.mjs</code>).</p>`,
  );
  return page('Nightly results · Playwright E2E Showcase', sections.join('\n'));
}

mkdirSync(siteDir, { recursive: true });
writeFileSync(join(siteDir, 'index.html'), landing(summary));
if (summary) {
  const k = kpis({ summary, history, feedback });
  writeFileSync(
    join(siteDir, 'kpis.json'),
    `${JSON.stringify(k, null, 2)}
`,
  );
  for (const [file, badge] of Object.entries(badges(k)))
    writeFileSync(
      join(siteDir, file),
      `${JSON.stringify(badge)}
`,
    );
}
console.log(`Pages: index.html (verdict ${summary?.verdict ?? 'missing'})`);
