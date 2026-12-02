import type { APIRequestContext, APIResponse } from '@playwright/test';

import { env } from '../../src/config/env';
import { createCustomer } from '../../src/data/customers';
import { expect, Tag, test as base } from '../../src/fixtures';

/**
 * N5: security hygiene of the Toolshop API, the checks a release review asks for first: errors that reveal nothing,
 * sign-in that does not tell which accounts exist, tokens that are signed, short-lived and revocable, and no
 * cross-site access with credentials. Requests only, no browser. Each check covers a property that holds today; one
 * that does not hold is a finding in the test plan, not a known issue here (ADR 0020, ADR 0013).
 */

/** What an error body must never show: a stack trace, a server path, a query or a framework class. */
const INTERNALS =
  /stack ?trace|#\d+ \/|\/var\/www|vendor\/|\.php\b|SQLSTATE|\bselect\b[^"]*\bfrom\b|Illuminate\\|Symfony\\|App\\(Http|Models|Exceptions)\\/i;
/** Longest accepted lifetime of a sign-in token, in seconds. */
const MAX_TOKEN_SECONDS = 60 * 60;

const test = base.extend<{ http: APIRequestContext }>({
  http: async ({ playwright }, use) => {
    const http = await playwright.request.newContext({ baseURL: env.apiURL });
    await use(http);
    await http.dispose();
  },
});

const json = { 'content-type': 'application/json', accept: 'application/json' };
const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
const summary = async (response: APIResponse): Promise<string> =>
  `${response.status()} ${(await response.text()).slice(0, 200)}`;

/** The token of a successful sign-in, through the raw API so the test sees exactly what a client gets. */
async function signIn(http: APIRequestContext, email: string, password: string): Promise<string> {
  const response = await http.post('/users/login', { data: { email, password }, headers: json });
  expect(response.status(), `sign-in: ${await summary(response)}`).toBe(200);
  return ((await response.json()) as { access_token: string }).access_token;
}

/** The decoded parts of a JWT. */
function decode(token: string): { header: Record<string, unknown>; payload: Record<string, number | string> } {
  const [header, payload] = token
    .split('.')
    .slice(0, 2)
    .map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()));
  return { header, payload };
}

/** The same token with its payload kept and the signature unsigned ("alg": "none") or changed in its first character. */
function forgeries(token: string): [string, string][] {
  const [header, payload, signature] = token.split('.');
  const none = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'none' })).toString('base64url');
  const changed = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  return [
    ['unsigned (alg "none")', `${none}.${payload}.`],
    ['altered signature', `${header}.${payload}.${changed}`],
  ];
}

test.describe('API security hygiene', { tag: [Tag.regression, Tag.security] }, () => {
  test('N5: error responses show no stack trace, server path, query or framework class', async ({ http }) => {
    const errors: [string, () => Promise<APIResponse>][] = [
      ['unknown route', () => http.get('/no-such-route', { headers: json })],
      ['unknown product', () => http.get('/products/00000000000000000000000000', { headers: json })],
      ['no token', () => http.get('/users/me', { headers: json })],
      ['method not allowed', () => http.delete('/products', { headers: json })],
      ['invalid registration', () => http.post('/users/register', { data: {}, headers: json })],
      ['malformed JSON', () => http.post('/users/login', { data: '{"email":', headers: json })],
      ['unknown sort field', () => http.get('/products?sort=no_such_column,,desc', { headers: json })],
    ];

    for (const [name, send] of errors) {
      await test.step(name, async () => {
        const response = await send();
        const body = await response.text();
        expect(response.ok(), `${name} is an error: ${await summary(response)}`).toBe(false);
        expect(body, `${name}: the body reveals internals`).not.toMatch(INTERNALS);
      });
    }
  });

  test('N5: sign-in answers an unknown account exactly as a wrong password', async ({ api, http }) => {
    const customer = await createCustomer(api);
    const wrongPassword = await http.post('/users/login', {
      data: { email: customer.email, password: `${customer.password}x` },
      headers: json,
    });
    const unknownAccount = await http.post('/users/login', {
      data: { email: `unknown.${customer.email}`, password: customer.password },
      headers: json,
    });

    expect(wrongPassword.status(), await summary(wrongPassword)).toBe(401);
    expect(await summary(unknownAccount), 'unknown account vs wrong password').toBe(await summary(wrongPassword));
  });

  test(`N5: sign-in tokens are signed and live at most ${MAX_TOKEN_SECONDS / 60} minutes`, async ({ api, http }) => {
    const customer = await createCustomer(api);
    const { header, payload } = decode(await signIn(http, customer.email, customer.password));

    expect(String(header.alg), 'signing algorithm').toMatch(/^(HS|RS|ES|PS)(256|384|512)$/);
    expect(typeof payload.exp, 'the token has an expiry (exp)').toBe('number');
    expect(Number(payload.exp) - Number(payload.iat), 'token lifetime in seconds').toBeLessThanOrEqual(
      MAX_TOKEN_SECONDS,
    );
  });

  test('N5: the API rejects an unsigned or altered token', async ({ api, http }) => {
    const customer = await createCustomer(api);
    const token = await signIn(http, customer.email, customer.password);

    // The genuine token works, so a 401 below is the forgery being refused, not a broken request.
    expect((await http.get('/users/me', { headers: { ...json, ...bearer(token) } })).status(), 'genuine token').toBe(
      200,
    );
    for (const [name, forged] of forgeries(token)) {
      const response = await http.get('/users/me', { headers: { ...json, ...bearer(forged) } });
      expect(response.status(), `${name}: ${await summary(response)}`).toBe(401);
    }
  });

  test('N5: a token stops working when its customer signs out', async ({ api, http }) => {
    const customer = await createCustomer(api);
    const token = await signIn(http, customer.email, customer.password);

    const logout = await http.get('/users/logout', { headers: { ...json, ...bearer(token) } });
    expect(logout.status(), `sign-out: ${await summary(logout)}`).toBe(200);
    const after = await http.get('/users/me', { headers: { ...json, ...bearer(token) } });
    expect(after.status(), `the signed-out token: ${await summary(after)}`).toBe(401);
  });

  test('N5: no other site can send requests with the browser’s credentials', async ({ http }) => {
    const origin = 'https://attacker.example';
    const preflight = await http.fetch('/users/me', {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
    });
    const simple = await http.get('/products', { headers: { ...json, origin } });

    for (const [name, response] of [
      ['preflight', preflight],
      ['GET', simple],
    ] as const) {
      const headers = response.headers();
      expect(headers['access-control-allow-credentials'], `${name}: Access-Control-Allow-Credentials`).not.toBe('true');
      // "*" lets any site read public data without credentials; echoing the caller's origin would be a deliberate grant.
      expect(headers['access-control-allow-origin'], `${name}: Access-Control-Allow-Origin`).not.toBe(origin);
    }
  });

  // The headers come from the web server of the pinned build (server_tokens off, expose_php off), which the public demo
  // does not run: it is hosted differently.
  test('N5: the API names no server software version', { tag: [Tag.ownToolshop] }, async ({ http }) => {
    const response = await http.get('/products', { headers: json });
    const headers = response.headers();

    expect(headers.server ?? '', 'Server header').not.toMatch(/\d/);
    expect(headers['x-powered-by'], 'X-Powered-By header').toBeUndefined();
  });
});
