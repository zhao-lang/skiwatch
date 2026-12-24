import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { resorts, runScript } from './helpers/run-script.mjs';

const REPORTS_URL = 'https://example.test/reports.json';
const [first, second] = resorts;
const run = (t, opts) => runScript(t, 'scraper/log-forecasts.mjs', opts);
const read = (r, day) => JSON.parse(fs.readFileSync(path.join(r.out, `${day}.json`), 'utf8'));

// One location per resort and level: base, summit, base, summit, ...
const forecast = resorts.flatMap((_, i) =>
  [1.234, 5.678].map((v) => ({
    // The last resort is still on the previous local day.
    daily: { time: [i === resorts.length - 1 ? '2026-12-19' : '2026-12-20'], snowfall_sum_gfs_seamless: [v, null] },
  })),
);

test('logs base and summit forecasts, named by the earliest local day', (t) => {
  const r = run(t, { routes: [['open-meteo.com', { body: forecast }]] });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(r.out), ['2026-12-19.json']);
  const entry = read(r, '2026-12-19').resorts[first.id];
  assert.deepEqual(entry.days, ['2026-12-20']);
  assert.deepEqual(entry.forecast.base.gfs_seamless, [1.23, null]);
  assert.deepEqual(entry.forecast.summit.gfs_seamless, [5.68, null]);
  assert.deepEqual(entry.forecast.base.ecmwf_ifs025, []); // model missing from the response
  assert.equal(entry.observed, undefined);

  const elevations = new URL(r.requests[0]).searchParams.get('elevation').split(',');
  assert.equal(elevations.length, resorts.length * 2);
  assert.equal(elevations[0], String(Math.round(first.baseFt / 3.28084)));
});

test('adds resort-reported snowfall', (t) => {
  const recent = [{ date: '2026-12-19', in: 4 }];
  const reports = {
    resorts: {
      [first.id]: { reportedAt: '2026-12-19T13:00:00Z', stale: true, recent },
      [second.id]: { recent: [] },
    },
  };
  const r = run(t, { env: { REPORTS_URL }, routes: [['open-meteo.com', { body: forecast }], [REPORTS_URL, { body: reports }]] });
  assert.equal(r.status, 0, r.stderr);
  const out = read(r, '2026-12-19').resorts;
  assert.deepEqual(out[first.id].observed, { reportedAt: '2026-12-19T13:00:00Z', stale: true, recent });
  assert.equal(out[second.id].observed, undefined);
});

test('still logs forecasts when resort reports are unavailable', (t) => {
  const r = run(t, { env: { REPORTS_URL }, routes: [['open-meteo.com', { body: forecast }], [REPORTS_URL, { status: 404 }]] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Couldn't load resort reports: HTTP 404/);
  assert.ok(read(r, '2026-12-19').resorts[first.id].forecast);
});

test('retries network errors, 429s and 5xx responses', (t) => {
  const r = run(t, { routes: [['open-meteo.com', { error: 'reset' }, { status: 429 }, { status: 502 }, { body: forecast }]] });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.requests.length, 4);
  assert.match(r.stderr, /attempt 3\/6.*retrying in 90s/);
});

test('gives up after 6 attempts', (t) => {
  const r = run(t, { routes: [['open-meteo.com', { status: 500 }]] });
  assert.notEqual(r.status, 0);
  assert.equal(r.requests.length, 6);
  assert.equal(fs.existsSync(r.out), false);
});

test('does not retry other 4xx responses', (t) => {
  const r = run(t, { routes: [['open-meteo.com', { status: 400 }]] });
  assert.notEqual(r.status, 0);
  assert.equal(r.requests.length, 1);
});
