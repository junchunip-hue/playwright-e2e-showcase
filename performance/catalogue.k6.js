// N4 with k6: the same load and budget as the Playwright gate (tests/performance/api-latency.spec.ts), both read from
// performance/budget.json. The nightly runs it after the gate, against the same Toolshop; the gate decides the verdict,
// this run gives the standard load-tool view of it (k6's own summary, an artifact of the run). ADR 0015.
//
//   k6 run -e API_URL=http://localhost:8091 performance/catalogue.k6.js
import http from 'k6/http';

const budget = JSON.parse(open('./budget.json'));
const API = (__ENV.API_URL || 'http://localhost:8091').replace(/\/$/, '');

export const options = {
  scenarios: {
    catalogue: {
      executor: 'per-vu-iterations',
      vus: budget.virtualUsers,
      iterations: budget.iterationsPerUser,
      maxDuration: '5m',
    },
  },
  // Only the measured load: setup()'s cold warm-up requests also feed http_req_duration, and the Playwright gate
  // (tests/performance/api-latency.spec.ts) leaves its warm-up out of the budget too.
  thresholds: {
    'http_req_duration{scenario:catalogue}': [`p(95)<${budget.p95Ms}`],
    'http_req_failed{scenario:catalogue}': [`rate<=${budget.maxErrorRate}`],
  },
  summaryTrendStats: ['p(50)', 'p(95)', 'max'],
};

export function setup() {
  const res = http.get(`${API}/products?page=1`);
  const product = res.json('data').find((p) => p.in_stock && !p.is_rental);
  for (let i = 0; i < budget.warmupRequests; i++) {
    const e = budget.endpoints[i % budget.endpoints.length];
    http.get(API + e.path.replace('{productId}', product.id));
  }
  return { productId: product.id };
}

export default function (data) {
  for (const e of budget.endpoints) {
    http.get(API + e.path.replace('{productId}', data.productId), { tags: { endpoint: e.name } });
  }
}
