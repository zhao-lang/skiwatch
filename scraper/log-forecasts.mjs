// Saves today's 7-day snowfall forecast from every model, plus each resort's
// reported daily snowfall, to history/YYYY-MM-DD.json. Over a season this
// shows which models actually do best at each resort.
//
//   node scraper/log-forecasts.mjs [historyDir]
//
// Env:
//   REPORTS_URL  URL of the published reports.json (resort-reported snowfall).
//                Without it, the file is logged with forecasts only.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep in sync with MODELS in app.js.
const MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'ncep_nbm_conus', 'ncep_hrrr_conus'];
const FT_PER_M = 3.28084;

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const historyDir = process.argv[2] ?? path.join(root, 'history');
const resorts = JSON.parse(await fs.readFile(path.join(root, 'resorts.json'), 'utf8'));

async function getJSON(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

// Base and summit for every resort, in one request.
const points = resorts.flatMap((r) => [
  { resort: r, level: 'base', el: Math.round(r.baseFt / FT_PER_M) },
  { resort: r, level: 'summit', el: Math.round(r.summitFt / FT_PER_M) },
]);
const params = new URLSearchParams({
  latitude: points.map((p) => p.resort.lat).join(','),
  longitude: points.map((p) => p.resort.lon).join(','),
  elevation: points.map((p) => p.el).join(','),
  daily: 'snowfall_sum',
  models: MODELS.join(','),
  forecast_days: 7,
  timezone: 'auto',
  precipitation_unit: 'inch',
});
const fc = await getJSON(`https://api.open-meteo.com/v1/forecast?${params}`);
const fcArr = Array.isArray(fc) ? fc : [fc];

const out = { loggedAt: new Date().toISOString(), units: 'inches', resorts: {} };
points.forEach((p, i) => {
  const entry = (out.resorts[p.resort.id] ??= { days: fcArr[i].daily.time, forecast: {} });
  entry.forecast[p.level] = Object.fromEntries(
    MODELS.map((m) => [m, (fcArr[i].daily[`snowfall_sum_${m}`] ?? []).map((v) => (v == null ? null : Math.round(v * 100) / 100))]),
  );
});

if (process.env.REPORTS_URL) {
  try {
    const reports = await getJSON(process.env.REPORTS_URL);
    for (const r of resorts) {
      const rep = reports.resorts?.[r.id];
      if (rep?.recent?.length) {
        out.resorts[r.id].observed = { reportedAt: rep.reportedAt, stale: !!rep.stale, recent: rep.recent };
      }
    }
  } catch (err) {
    console.error(`Couldn't load resort reports: ${err.message}`);
  }
}

await fs.mkdir(historyDir, { recursive: true });
const file = path.join(historyDir, `${out.loggedAt.slice(0, 10)}.json`);
await fs.writeFile(file, JSON.stringify(out) + '\n');
const observed = Object.values(out.resorts).filter((r) => r.observed).length;
console.log(`wrote ${file}: ${resorts.length} resorts, ${MODELS.length} models, ${observed} with resort-reported snowfall`);
