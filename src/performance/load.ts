import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { APIRequestContext } from '@playwright/test';

/**
 * The N4 latency budget (performance/budget.json): shared with the k6 script, so both measure the same thing against
 * the same limits.
 */
export interface Budget {
  virtualUsers: number;
  iterationsPerUser: number;
  warmupRequests: number;
  p95Ms: number;
  maxErrorRate: number;
  endpoints: { name: string; path: string }[];
}

export const budget: Budget = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'performance', 'budget.json'), 'utf8'),
) as Budget;

export interface Sample {
  endpoint: string;
  ms: number;
  status: number;
}

export interface Result {
  requests: number;
  errors: number;
  errorRate: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /** Per endpoint, so a slow one is named instead of hidden in the total. */
  byEndpoint: Record<string, { requests: number; p95Ms: number; errors: number }>;
}

/** The q-th percentile (0–100) of the values, nearest rank, as k6 and most load tools report it. */
export function percentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((q / 100) * sorted.length) - 1)];
}

const round = (ms: number) => Math.round(ms * 10) / 10;
const pathOf = (path: string, productId: string) => path.replace('{productId}', productId);

async function timed(request: APIRequestContext, endpoint: string, path: string): Promise<Sample> {
  const start = performance.now();
  try {
    const res = await request.get(path);
    await res.body(); // the full response, as a client receives it
    return { endpoint, ms: performance.now() - start, status: res.status() };
  } catch {
    return { endpoint, ms: performance.now() - start, status: 0 }; // a network error counts as an error
  }
}

/** Warm-up before measuring: the first requests compile PHP and fill caches, which no user sees twice. */
export async function warmUp(request: APIRequestContext, b: Budget, productId: string): Promise<void> {
  for (let i = 0; i < b.warmupRequests; i++) {
    const e = b.endpoints[i % b.endpoints.length];
    await timed(request, e.name, pathOf(e.path, productId));
  }
}

/**
 * Closed-model load, like k6's per-VU iterations: each virtual user sends the endpoints one after the other,
 * `iterationsPerUser` times, and all users run at once. A request is an error unless it answers 2xx.
 */
export async function runLoad(request: APIRequestContext, b: Budget, productId: string): Promise<Sample[]> {
  const user = async (): Promise<Sample[]> => {
    const samples: Sample[] = [];
    for (let i = 0; i < b.iterationsPerUser; i++) {
      for (const e of b.endpoints) samples.push(await timed(request, e.name, pathOf(e.path, productId)));
    }
    return samples;
  };
  return (await Promise.all(Array.from({ length: b.virtualUsers }, user))).flat();
}

export function summarise(samples: Sample[]): Result {
  const isError = (s: Sample) => s.status < 200 || s.status >= 300;
  const byEndpoint: Result['byEndpoint'] = {};
  for (const name of [...new Set(samples.map((s) => s.endpoint))]) {
    const of = samples.filter((s) => s.endpoint === name);
    byEndpoint[name] = {
      requests: of.length,
      p95Ms: round(
        percentile(
          of.map((s) => s.ms),
          95,
        ),
      ),
      errors: of.filter(isError).length,
    };
  }
  const errors = samples.filter(isError).length;
  const ms = samples.map((s) => s.ms);
  return {
    requests: samples.length,
    errors,
    errorRate: samples.length ? errors / samples.length : 0,
    p50Ms: round(percentile(ms, 50)),
    p95Ms: round(percentile(ms, 95)),
    maxMs: round(Math.max(0, ...ms)),
    byEndpoint,
  };
}
