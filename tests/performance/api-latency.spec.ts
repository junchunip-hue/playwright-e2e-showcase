import { env } from '../../src/config/env';
import { expect, test } from '../../src/fixtures';
import { budget, runLoad, summarise, warmUp } from '../../src/performance/load';
import { Tag } from '../../src/tags';

/**
 * N4: API latency gate. The catalogue a shopper browses (list, detail, search) under a short burst of concurrent
 * users must stay within the budget in performance/budget.json: p95 latency and error rate. Runs in its own nightly
 * job against its own Toolshop, so no other test shares the server while it measures (ADR 0015); never against the
 * public demo, which other people use. The k6 script performance/catalogue.k6.js measures the same with k6.
 */
test.describe('API performance', { tag: [Tag.regression, Tag.performance, Tag.ownToolshop] }, () => {
  test('N4: the catalogue API keeps p95 latency and errors within budget under concurrent users', async ({
    api,
    playwright,
  }, testInfo) => {
    const productId = (await api.products.findInStock()).id;
    const request = await playwright.request.newContext({ baseURL: env.apiURL });
    try {
      await test.step(`warm up: ${budget.warmupRequests} requests`, () => warmUp(request, budget, productId));

      const samples =
        await test.step(`${budget.virtualUsers} users × ${budget.iterationsPerUser} iterations × ${budget.endpoints.length} endpoints`, () =>
          runLoad(request, budget, productId));

      const result = summarise(samples);
      const line =
        `p50 ${result.p50Ms} ms · p95 ${result.p95Ms} ms (budget ${budget.p95Ms}) · max ${result.maxMs} ms · ` +
        `errors ${result.errors}/${result.requests} · ${budget.virtualUsers} users`;
      testInfo.annotations.push({ type: 'performance', description: line });
      await testInfo.attach('performance.json', {
        body: JSON.stringify({ budget, result }, null, 2),
        contentType: 'application/json',
      });

      expect(result.requests, 'every planned request was sent').toBe(
        budget.virtualUsers * budget.iterationsPerUser * budget.endpoints.length,
      );
      expect.soft(result.errorRate, `error rate (${line})`).toBeLessThanOrEqual(budget.maxErrorRate);
      expect(result.p95Ms, `p95 latency in ms (${line})`).toBeLessThan(budget.p95Ms);
    } finally {
      await request.dispose();
    }
  });
});
