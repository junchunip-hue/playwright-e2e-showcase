/**
 * Single registry of test tags and of the suites built from them.
 *
 * Tags decide which tests gate a PR and which only run at night, so they are a review-critical part of the
 * framework. Tests reference tags only through `Tag` (a typo is a compile error), CI and npm scripts select
 * suites only by name (`SUITE=pr`), and `npm run check:tags` fails on unknown tags or a test without a tier.
 * Changing what a suite runs therefore means changing this file, which keeps the decision visible in review.
 */
export const Tag = {
  // Tier: every test has exactly one (enforced by src/reporters/tag-guard.ts).
  smoke: '@smoke', // fast, business-critical; gates every PR
  regression: '@regression', // broader coverage; nightly
  setup: '@setup', // auth setup project, a dependency of the UI tests
  seed: '@seed', // starting state for Playwright Test Agents, not a test case
  // The failure control (C IDs, ADR 0013): fails on purpose every night so the reports show what a failure looks
  // like. Runs only in its own nightly step, never in the verdict, the badge or a suite that gates anything.
  control: '@control',

  // Kind: optional, any number.
  negative: '@negative',
  e2e: '@e2e',
  a11y: '@a11y',
  visual: '@visual',
  architecture: '@architecture', // static rules about the pipeline and code, no browser or Toolshop
  admin: '@admin', // signs in as admin or can change catalogue/orders: only against our own Toolshop
  loggedOut: '@logged-out', // Gherkin: the scenario starts without the shared signed-in session
  ownToolshop: '@own-toolshop', // needs our own Toolshop (e.g. its background jobs): skipped on the public demo
  performance: '@performance', // measures latency under load (N4): its own nightly job, alone on its Toolshop
  security: '@security', // security hygiene of the API (N5, ADR 0020): no browser
} as const;

export type TagValue = (typeof Tag)[keyof typeof Tag];

/**
 * playwright-bdd's runner tags, which configure a scenario instead of classifying it (e.g. @timeout:300000 for a
 * journey that waits on a background job). They become Playwright tags too, so the tag guard accepts them.
 */
export const RUNNER_TAG = /^@timeout:\d+$/;

export const TIER_TAGS: readonly TagValue[] = [Tag.smoke, Tag.regression, Tag.setup, Tag.seed, Tag.control];

/** Kinds that run on Chromium only: axe results and screenshots do not depend on the engine. */
export const CHROMIUM_ONLY: readonly TagValue[] = [Tag.a11y, Tag.visual];

export interface Suite {
  /** Run tests with any of these tags (all tests when omitted). */
  include?: readonly TagValue[];
  /** Skip tests with any of these tags. */
  exclude?: readonly TagValue[];
}

/**
 * Named suites, selected with the SUITE environment variable (see playwright.config.ts).
 * `include` lists never need Tag.setup: suiteGrep adds it, because a grep also filters dependency projects
 * and the logged-in UI tests would otherwise run without a session.
 */
export const SUITES = {
  /** PR gate (TypeScript job): smoke + accessibility + visual. */
  pr: { include: [Tag.smoke, Tag.a11y, Tag.visual] },
  smoke: { include: [Tag.smoke] },
  a11y: { include: [Tag.a11y] },
  visual: { include: [Tag.visual] },
  /** Static pipeline/code rules; runs in the PR static stage before Toolshop is up. */
  architecture: { include: [Tag.architecture] },
  /** Nightly: everything except the agents' seed and the failure control (which runs in its own step). */
  nightly: { exclude: [Tag.seed, Tag.control] },
  /**
   * What the nightly's shards run: the nightly suite without the performance gate, which runs in its own job so that
   * no other test shares its Toolshop while it measures (ADR 0015). The planned-test list still uses `nightly`.
   */
  shards: { exclude: [Tag.seed, Tag.control, Tag.performance] },
  /** The performance gate alone (N4): the nightly's performance job. */
  performance: { include: [Tag.performance] },
  /** The API security hygiene checks alone (N5); the nightly runs them in its shards. */
  security: { include: [Tag.security] },
  /** The failure control alone (C IDs): the nightly runs it separately and leaves it out of the verdict. */
  control: { include: [Tag.control] },
  /** Every test, the control included: for listing (`npm run check:tags`), never for a run that gates anything. */
  all: {},
} as const satisfies Record<string, Suite>;

export type SuiteName = keyof typeof SUITES;

const anyOf = (tags: readonly string[]): RegExp =>
  new RegExp(tags.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));

export function suiteGrep(suite: Suite): RegExp | undefined {
  return suite.include ? anyOf([...suite.include, Tag.setup]) : undefined;
}

export function suiteGrepInvert(suite: Suite, extra: readonly TagValue[] = []): RegExp | undefined {
  const tags = [...(suite.exclude ?? []), ...extra];
  return tags.length ? anyOf(tags) : undefined;
}

export function resolveSuite(name: string | undefined): Suite {
  // No suite (e.g. `npm test`): everything but the agents' seed (not a test case) and the failure control, which fails
  // on purpose.
  if (!name) return { exclude: [Tag.seed, Tag.control] };
  if (!(name in SUITES)) {
    throw new Error(`Unknown SUITE "${name}". Known suites: ${Object.keys(SUITES).join(', ')}`);
  }
  return SUITES[name as SuiteName];
}
