// The four quality KPIs on the results page (ADR 0018). Each comes from data the pipeline already keeps, never typed in:
//   feedback   PR feedback loop: minutes from a push to a PR until the PR gate's verdict (scripts/pr-feedback.mjs)
//   flake      flake rate: nightlies of the last 30 days with a test that passed only on a retry (history.json); the
//              share of test runs as well, for the nightlies that recorded their counts
//   detection  containment: of the red runs in 30 days, the share the PR gate stopped before master (red PR gate runs
//              vs red nightlies on master); and the failure controls caught tonight
//   drift      cross-language drift: A, U and S IDs not run in both languages, or with a different result (summary.json)
// Used by scripts/pages-site.mjs, which shows them as cards and publishes kpis.json and the README's KPI badges.

export const WINDOW_DAYS = 30;

/** The first day of the window, as YYYY-MM-DD. */
export const since = (today, days = WINDOW_DAYS) =>
  new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);

const sum = (rows, key) => rows.reduce((n, r) => n + (Number(r[key]) || 0), 0);

/** "0%", "0.4%", "12%". */
export const percent = (rate) =>
  rate === null || rate === undefined
    ? '–'
    : `${rate > 0 && rate < 0.1 ? (rate * 100).toFixed(1) : Math.round(rate * 100)}%`;

/** Nearest-rank percentile of a list of numbers. */
export const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
};

export function flake(history, today) {
  const recent = history.filter((r) => r.date >= since(today));
  // Nightlies from before the history kept counts have only a verdict: they count for the nightly rate only.
  const counted = recent.filter((r) => Number.isFinite(r.tests));
  const tests = sum(counted, 'tests');
  const flakyTests = sum(counted, 'flaky');
  const flakyNightlies = recent.filter((r) => r.verdict === 'flaky' || r.verdict === 'rerun').length;
  return {
    nightlies: recent.length,
    flakyNightlies,
    nightlyRate: recent.length ? flakyNightlies / recent.length : null,
    countedNightlies: counted.length,
    tests,
    flakyTests,
    rate: tests ? flakyTests / tests : null,
    // One entry per nightly, oldest first, for the strip on the results page.
    runs: recent.map((r) => ({ run: r.run, id: r.id, date: r.date, verdict: r.verdict })),
  };
}

export function drift(summary) {
  const red = (c) => Boolean(c && c.failed + c.notRun > 0);
  const ids = (summary?.rows ?? []).filter((r) => /^[AUS]\d/.test(r.id));
  const missing = ids.filter((r) => !r.ts || !r.java).map((r) => r.id);
  const differ = ids.filter((r) => r.ts && r.java && red(r.ts) !== red(r.java)).map((r) => r.id);
  return {
    ids: ids.length,
    both: ids.length - missing.length,
    missing,
    differ,
    rate: ids.length ? (missing.length + differ.length) / ids.length : null,
  };
}

export function detection(summary, history, feedback, today) {
  const control = summary?.control ?? [];
  const recent = history.filter((r) => r.date >= since(today));
  const recorded = recent.filter((r) => r.controls);
  return {
    controls: control.length,
    caught: control.filter((f) => f.failed).length,
    controlIds: [...new Set(control.map((f) => f.id))],
    nightsRecorded: recorded.length,
    nightsCaught: recorded.filter((r) => r.controls === 'caught').length,
    redNightlies: recent.filter((r) => r.verdict === 'failed').length,
    nightlies: recent.length,
    redPrRuns: feedback?.failedRuns ?? null,
    stoppedPrs: feedback?.stoppedPrs ?? null,
    prs: feedback?.prs ?? null,
    // Containment: of the red runs, the share stopped before master. Null without the PR gate's runs, or with no red run.
    contained:
      feedback && feedback.failedRuns + recent.filter((r) => r.verdict === 'failed').length
        ? feedback.failedRuns / (feedback.failedRuns + recent.filter((r) => r.verdict === 'failed').length)
        : null,
  };
}

const level = (value, ok, warn) => (value === null ? 'none' : value <= ok ? 'ok' : value <= warn ? 'warn' : 'bad');

/** All four, plus a status per card: ok (green), warn (gold), bad (red) or none; thresholds in ADR 0018. */
export function kpis({ summary, history, feedback, today = new Date() }) {
  const f = flake(history, today);
  const d = drift(summary);
  const x = detection(summary, history, feedback, today);
  const allCaught = x.controls > 0 && x.caught === x.controls;
  return {
    window: { days: WINDOW_DAYS, from: since(today), to: today.toISOString().slice(0, 10) },
    feedback: feedback ? { ...feedback, status: level(feedback.medianMinutes ?? null, 10, 20) } : null,
    flake: { ...f, status: level(f.nightlyRate, 0, 0.02) },
    detection: {
      ...x,
      status: x.controls && !allCaught ? 'bad' : x.redNightlies ? 'warn' : x.controls ? 'ok' : 'none',
    },
    drift: { ...d, status: level(d.rate, 0, 0) },
  };
}

const COLOR = { ok: 'brightgreen', warn: 'yellow', bad: 'red', none: 'lightgrey' };

/** shields.io endpoint badges for the README, one per KPI that the README shows. */
export function badges(k) {
  return {
    'kpi-feedback.json': {
      schemaVersion: 1,
      label: 'PR feedback',
      message: k.feedback?.medianMinutes != null ? `${k.feedback.medianMinutes} min median` : 'not measured',
      color: COLOR[k.feedback?.status ?? 'none'],
    },
    'kpi-flake.json': {
      schemaVersion: 1,
      label: 'flaky nightlies (30 days)',
      message: percent(k.flake.nightlyRate),
      color: COLOR[k.flake.status],
    },
    'kpi-drift.json': {
      schemaVersion: 1,
      label: 'TS ↔ Java drift',
      message: percent(k.drift.rate),
      color: COLOR[k.drift.status],
    },
  };
}
