// Fetches each resort's snow report and writes reports.json.
//
//   node scraper/run.mjs [outFile]
//
// Env:
//   PREVIOUS_URL  URL of the currently published reports.json. When a resort
//                 fails to scrape, its last good report is kept (marked stale)
//                 instead of disappearing from the page.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as onthesnow from './adapters/onthesnow.mjs';

// To read a resort's own site instead, add an adapter with the same
// { sourceUrl(resort), parse(html, resort) } shape, register it here, and set
// "source": "<name>" on that resort in resorts.json.
const ADAPTERS = { onthesnow };

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outFile = process.argv[2] ?? path.join(root, 'reports.json');
const USER_AGENT = 'Mozilla/5.0 (compatible; skiwatch/1.0; personal snow dashboard)';
const DELAY_MS = 1500; // be polite: one request at a time

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadPrevious() {
  if (!process.env.PREVIOUS_URL) return {};
  try {
    const res = await fetch(process.env.PREVIOUS_URL, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return {};
    return (await res.json()).resorts ?? {};
  } catch {
    return {};
  }
}

async function scrape(resort) {
  const name = resort.source ?? 'onthesnow';
  const adapter = ADAPTERS[name];
  if (!adapter) throw new Error(`Unknown source "${name}"`);
  const url = adapter.sourceUrl(resort);
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return { source: name, sourceUrl: url, ...adapter.parse(await res.text(), resort) };
}

const resorts = JSON.parse(await fs.readFile(path.join(root, 'resorts.json'), 'utf8'));
const previous = await loadPrevious();
const out = { generatedAt: new Date().toISOString(), resorts: {} };
let failures = 0;

for (const [i, resort] of resorts.entries()) {
  if (i > 0) await sleep(DELAY_MS);
  try {
    out.resorts[resort.id] = { ok: true, scrapedAt: out.generatedAt, ...(await scrape(resort)) };
    console.log(`ok    ${resort.id}`);
  } catch (err) {
    failures++;
    const prev = previous[resort.id];
    out.resorts[resort.id] = prev?.reportedAt
      ? { ...prev, ok: false, stale: true, error: err.message }
      : { ok: false, error: err.message };
    console.error(`FAIL  ${resort.id}: ${err.message}`);
  }
}

await fs.writeFile(outFile, JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${outFile} (${resorts.length - failures}/${resorts.length} ok)`);
// Only fail the job when nothing worked; one broken resort shouldn't block the rest.
if (failures === resorts.length) process.exit(1);
