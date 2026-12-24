import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { page, report, row } from './helpers/flight.mjs';
import { resorts, runScript } from './helpers/run-script.mjs';

const PREVIOUS_URL = 'https://example.test/reports.json';
const good = { body: page(row('1', report())) };
const [first, second] = resorts;
const run = (t, opts) => runScript(t, 'scraper/run.mjs', opts);
const read = (r) => JSON.parse(fs.readFileSync(r.out, 'utf8'));

test('writes a report for every resort', (t) => {
  const r = run(t, { routes: [['onthesnow.com', good]] });
  assert.equal(r.status, 0, r.stderr);
  const out = read(r);
  assert.deepEqual(Object.keys(out.resorts), resorts.map((x) => x.id));
  assert.equal(r.requests.length, resorts.length);
  const rep = out.resorts[first.id];
  assert.equal(rep.ok, true);
  assert.equal(rep.source, 'onthesnow');
  assert.equal(rep.scrapedAt, out.generatedAt);
  assert.equal(rep.depth.summit, 100);
});

test('keeps the last good report, marked stale, when a resort fails', (t) => {
  const previous = { resorts: { [first.id]: { ok: true, reportedAt: '2026-12-19T13:00:00Z', depth: { base: 30 } } } };
  const r = run(t, {
    env: { PREVIOUS_URL },
    routes: [
      [PREVIOUS_URL, { body: previous }],
      [first.onthesnow, { status: 503 }],
      [second.onthesnow, { error: 'connection reset' }],
      ['onthesnow.com', good],
    ],
  });
  assert.equal(r.status, 0, r.stderr);
  const out = read(r).resorts;
  assert.equal(out[first.id].ok, false);
  assert.equal(out[first.id].stale, true);
  assert.equal(out[first.id].depth.base, 30);
  assert.match(out[first.id].error, /HTTP 503/);
  // Nothing previous to fall back on.
  assert.deepEqual(out[second.id], { ok: false, error: 'connection reset' });
});

for (const [name, response] of [['missing', { status: 404 }], ['unreachable', { error: 'timeout' }]]) {
  test(`still scrapes when the previous reports are ${name}`, (t) => {
    const r = run(t, { env: { PREVIOUS_URL }, routes: [[PREVIOUS_URL, response], ['onthesnow.com', good]] });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(read(r).resorts[first.id].ok, true);
  });
}

test('exits with an error only when every resort fails', (t) => {
  const r = run(t, { routes: [['onthesnow.com', { status: 500 }]] });
  assert.equal(r.status, 1);
  assert.equal(read(r).resorts[first.id].ok, false);
});
