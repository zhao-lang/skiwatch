import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, sourceUrl } from '../scraper/adapters/onthesnow.mjs';
import { page, report, row, textRow } from './helpers/flight.mjs';

const resort = { onthesnow: 'utah/snowbird' };

test('sourceUrl points at the ski report page', () => {
  assert.equal(sourceUrl(resort), 'https://www.onthesnow.com/utah/snowbird/skireport');
});

test('parses a report and converts cm to inches', () => {
  assert.deepEqual(parse(page(row('1', report())), resort), {
    reportedAt: '2026-12-20T13:00:00Z',
    open: true,
    openingDate: '2026-11-27',
    closingDate: '2027-05-25',
    depth: { base: 39.4, mid: null, summit: 100 },
    newSnow: { h24: 0, h48: 2, h72: 5 },
    recent: [{ date: '2026-12-20', in: 10 }, { date: '2026-12-19', in: null }],
    lifts: { open: 8, total: 10 },
    runs: { open: 90, total: 140 },
  });
});

test('follows references to other rows', () => {
  const html = page(
    row('1', report({ snow: '$2a', recent: '$2b' })) +
      row('2a', { base: 254 }) +
      row('2b', ['$2c']) +
      row('2c', { date: '2026-12-18', snow: 2.54 }),
  );
  const r = parse(html, resort);
  assert.equal(r.depth.base, 100);
  assert.deepEqual(r.recent, [{ date: '2026-12-18', in: 1 }]);
});

test('finds a report nested in component props', () => {
  const html = page(row('1', ['$', 'div', null, { children: [{ data: report() }] }]));
  assert.equal(parse(html, resort).lifts.open, 8);
});

test('skips text rows by UTF-8 byte length', () => {
  const html = page(textRow('5', 'Señor ❄ says\n9:"hi"') + row('1', report()));
  assert.equal(parse(html, resort).lifts.open, 8);
});

test('ignores rows that are not JSON', () => {
  const html = page('3:I[broken\n:HL["/style.css"]\n' + row('1', report()));
  assert.equal(parse(html, resort).lifts.open, 8);
});

test('prefers the report for the requested resort', () => {
  const other = report({ slug: 'alta', lifts: { open: 1, total: 6 } });
  assert.equal(parse(page(row('1', other) + row('2', report())), resort).lifts.open, 8);
});

test('fills missing fields with null', () => {
  const html = page(row('1', { snowconeUuid: 'uuid', slug: 'snowbird', snow: null }));
  assert.deepEqual(parse(html, resort), {
    reportedAt: null,
    open: false,
    openingDate: null,
    closingDate: null,
    depth: { base: null, mid: null, summit: null },
    newSnow: { h24: null, h48: null, h72: null },
    recent: [],
    lifts: { open: null, total: null },
    runs: { open: null, total: null },
  });
});

test('openFlag 2 means closed', () => {
  assert.equal(parse(page(row('1', report({ status: { openFlag: 2 } }))), resort).open, false);
});

test('throws when the page has no report', () => {
  assert.throws(() => parse('<html></html>', resort), /No snow report found/);
});
