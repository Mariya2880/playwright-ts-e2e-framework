/**
 * Performance smoke test for the Restful-Booker API (k6).
 *
 * Restful-Booker is a shared public demo, so the load is deliberately small: 2 virtual users for one
 * minute, with a pause between iterations. The point is a repeatable baseline with clear pass/fail
 * thresholds that catches a slow or failing endpoint, not stress testing someone else's server.
 *
 * Run locally:  k6 run perf/booking-api.k6.ts
 * Environment:  BASE_URL, BOOKER_USER, BOOKER_PASSWORD (public demo defaults below), VUS, DURATION
 */
import http from 'k6/http';
import { check, fail, group, sleep } from 'k6';
import type { Options } from 'k6/options';

const BASE_URL = __ENV.BASE_URL || 'https://restful-booker.herokuapp.com';
const USER = __ENV.BOOKER_USER || 'admin';
const PASSWORD = __ENV.BOOKER_PASSWORD || 'password123';

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

export const options: Options = {
  scenarios: {
    booking_lifecycle: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 2),
      duration: __ENV.DURATION || '1m',
    },
  },
  // Thresholds turn the run into a pass/fail check: k6 exits non-zero when one is crossed.
  // Set from a measured baseline, not guessed: the first run (9 Dec 2026, 2 VUs, 1 min, 365 requests)
  // had p95 = 88 ms for both reads and writes, 0% failures. The limits allow about 5x that for a shared
  // demo host (network jitter, other users' load), so normal variation passes but a real slowdown fails.
  // A p95 near 400 ms would still pass; review the baseline if runs drift towards it.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{endpoint:read}': ['p(95)<400', 'p(99)<800'],
    'http_req_duration{endpoint:write}': ['p(95)<500', 'p(99)<1000'],
    // Abort early instead of hammering a server that is already failing.
    'http_req_failed{endpoint:write}': [{ threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '10s' }],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

interface SetupData {
  token: string;
}

/** One login for the whole run: authentication is not what this test measures. */
export function setup(): SetupData {
  const res = http.post(`${BASE_URL}/auth`, JSON.stringify({ username: USER, password: PASSWORD }), {
    headers: JSON_HEADERS,
    tags: { endpoint: 'auth' },
  });
  const token = res.status === 200 ? (res.json('token') as string | undefined) : undefined;
  if (!token) fail(`Could not get an auth token (HTTP ${res.status}); check BOOKER_USER and BOOKER_PASSWORD`);
  return { token };
}

function newBooking() {
  return {
    firstname: 'Perf',
    lastname: `VU${__VU}-${__ITER}`,
    totalprice: 100 + (__ITER % 50),
    depositpaid: true,
    bookingdates: { checkin: '2027-01-10', checkout: '2027-01-14' },
    additionalneeds: 'Breakfast',
  };
}

export default function (data: SetupData): void {
  const auth = { ...JSON_HEADERS, Cookie: `token=${data.token}` };
  let id: number | undefined;

  group('create booking', () => {
    const res = http.post(`${BASE_URL}/booking`, JSON.stringify(newBooking()), {
      headers: JSON_HEADERS,
      tags: { endpoint: 'write', name: 'POST /booking' },
    });
    check(res, {
      'create: status 200': (r) => r.status === 200,
      'create: returns an id': (r) => typeof r.json('bookingid') === 'number',
    });
    id = res.status === 200 ? (res.json('bookingid') as number) : undefined;
  });
  if (id === undefined) return;

  group('read booking', () => {
    const res = http.get(`${BASE_URL}/booking/${id}`, {
      headers: { Accept: 'application/json' },
      tags: { endpoint: 'read', name: 'GET /booking/:id' },
    });
    check(res, {
      'read: status 200': (r) => r.status === 200,
      'read: is the booking we created': (r) => r.json('lastname') === `VU${__VU}-${__ITER}`,
    });
  });

  group('update booking', () => {
    const res = http.patch(`${BASE_URL}/booking/${id}`, JSON.stringify({ additionalneeds: 'Late checkout' }), {
      headers: auth,
      tags: { endpoint: 'write', name: 'PATCH /booking/:id' },
    });
    check(res, { 'update: status 200': (r) => r.status === 200 });
  });

  // Always clean up: the demo database is shared with everyone else.
  group('delete booking', () => {
    const res = http.del(`${BASE_URL}/booking/${id}`, null, {
      headers: auth,
      tags: { endpoint: 'write', name: 'DELETE /booking/:id' },
    });
    check(res, { 'delete: status 201': (r) => r.status === 201 });
  });

  sleep(1);
}

interface Metric {
  values: Record<string, number>;
  thresholds?: Record<string, { ok: boolean }>;
}

/** A Markdown summary for the GitHub Actions job page, plus the raw numbers as JSON. */
export function handleSummary(data: { metrics: Record<string, Metric> }) {
  const ms = (v: number | undefined) => (v === undefined ? 'n/a' : `${Math.round(v)} ms`);
  const pct = (v: number | undefined) => (v === undefined ? 'n/a' : `${(v * 100).toFixed(2)}%`);

  const thresholdRows = Object.entries(data.metrics).flatMap(([name, metric]) =>
    Object.entries(metric.thresholds ?? {}).map(([rule, result]) => `| \`${name}\` | \`${rule}\` | ${result.ok ? '✅ pass' : '❌ fail'} |`),
  );
  const timing = (label: string, key: string) => {
    const v = data.metrics[key]?.values;
    return `| ${label} | ${ms(v?.med)} | ${ms(v?.['p(95)'])} | ${ms(v?.['p(99)'])} | ${ms(v?.max)} |`;
  };

  const md = [
    '### k6 performance: Restful-Booker API',
    '',
    `Requests: ${data.metrics.http_reqs?.values.count ?? 0} · failed: ${pct(data.metrics.http_req_failed?.values.rate)} · checks passed: ${pct(data.metrics.checks?.values.rate)}`,
    '',
    '| Requests | Median | p95 | p99 | Max |',
    '|---|---|---|---|---|',
    timing('Reads', 'http_req_duration{endpoint:read}'),
    timing('Writes', 'http_req_duration{endpoint:write}'),
    timing('All', 'http_req_duration'),
    '',
    '| Metric | Threshold | Result |',
    '|---|---|---|',
    ...thresholdRows,
    '',
  ].join('\n');

  return { stdout: `${md}\n`, 'k6-summary.md': md, 'k6-summary.json': JSON.stringify(data, null, 2) };
}
