// Skiwatch: resort reports (reports.json, built by the GitHub Action) plus
// live forecasts fetched from Open-Meteo and the NWS on every page load.

const MODELS = [
  { id: 'ecmwf_ifs025', label: 'ECMWF' },
  { id: 'gfs_seamless', label: 'GFS' },
  { id: 'icon_seamless', label: 'ICON' },
  { id: 'ncep_nbm_conus', label: 'NBM' }, // NWS National Blend of Models (US only)
  { id: 'ncep_hrrr_conus', label: 'HRRR', shortRange: true }, // only ~48 h out
];
const FT_PER_M = 3.28084;
const PREFS_KEY = 'skiwatch.prefs';
const NWS_POINTS_KEY = 'skiwatch.nwsPoints';

// ---------- small helpers ----------

const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtIn = (v) => (v == null ? '–' : `${Math.round(v * 10) / 10}"`);
const fmtInRound = (v) => (v == null ? '–' : `${Math.round(v)}"`);
const fmtDeg = (v) => (v == null ? '–' : `${Math.round(v)}°`);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);

function readStore(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable (private mode etc.): preferences just won't persist.
  }
}

function ago(iso) {
  if (!iso) return 'unknown';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const dayName = (date, i) =>
  i === 0 ? 'Today' : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });

const WEATHER = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy rain showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail',
};

// ---------- data loading ----------

async function getJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

const asArray = (x) => (Array.isArray(x) ? x : [x]);

// Every resort at base and summit elevation, in one request per kind.
function locationParams(resorts) {
  const pts = resorts.flatMap((r) => [
    { lat: r.lat, lon: r.lon, el: Math.round(r.baseFt / FT_PER_M) },
    { lat: r.lat, lon: r.lon, el: Math.round(r.summitFt / FT_PER_M) },
  ]);
  return {
    latitude: pts.map((p) => p.lat).join(','),
    longitude: pts.map((p) => p.lon).join(','),
    elevation: pts.map((p) => p.el).join(','),
    timezone: 'auto',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
  };
}

async function loadForecasts(resorts) {
  const base = locationParams(resorts);
  const daily = new URLSearchParams({
    ...base,
    daily: 'snowfall_sum,temperature_2m_max,temperature_2m_min,wind_speed_10m_max',
    models: MODELS.map((m) => m.id).join(','),
    forecast_days: 7,
  });
  const now = new URLSearchParams({
    ...base,
    current: 'temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code',
    hourly: 'freezing_level_height',
    forecast_days: 1,
  });
  const [d, c] = await Promise.all([
    getJSON(`https://api.open-meteo.com/v1/forecast?${daily}`),
    getJSON(`https://api.open-meteo.com/v1/forecast?${now}`),
  ]);
  const dailyArr = asArray(d);
  const nowArr = asArray(c);
  const out = {};
  resorts.forEach((r, i) => {
    out[r.id] = {
      base: dailyArr[i * 2],
      summit: dailyArr[i * 2 + 1],
      nowBase: nowArr[i * 2],
      nowSummit: nowArr[i * 2 + 1],
    };
  });
  return out;
}

// Turn Open-Meteo's per-model daily arrays into what the card needs.
function summarize(fc) {
  const days = fc.summit.daily.time;
  const models = MODELS.map((m) => {
    const snow = fc.summit.daily[`snowfall_sum_${m.id}`] ?? [];
    return { ...m, snow, total: m.shortRange ? null : sum(snow.map((v) => v ?? 0)) };
  }).filter((m) => m.snow.some((v) => v != null));

  // The headline forecast prefers the most accurate source available:
  // NBM (the NWS's bias-corrected blend), averaged with HRRR for the first
  // two days, where HRRR's fine terrain detail helps most. The other models
  // still set the uncertainty range and the agreement tag.
  const nbm = models.find((m) => m.id === 'ncep_nbm_conus');
  const hrrr = models.find((m) => m.id === 'ncep_hrrr_conus');
  const sources = new Set();

  const perDay = days.map((date, i) => {
    const vals = models.map((m) => m.snow[i]).filter((v) => v != null);
    const n = nbm?.snow[i];
    const h = hrrr?.snow[i];
    let best;
    if (i < 2 && n != null && h != null) {
      best = (n + h) / 2;
      sources.add('hrrr');
    } else if (n != null) {
      best = n;
    } else {
      best = mean(vals) ?? 0;
      sources.add('avg');
    }
    if (n != null) sources.add('nbm');
    const pick = (key) => {
      const ecmwf = fc.summit.daily[`${key}_ecmwf_ifs025`]?.[i];
      return ecmwf ?? mean(MODELS.map((m) => fc.summit.daily[`${key}_${m.id}`]?.[i]).filter((v) => v != null));
    };
    return {
      date,
      best,
      min: vals.length ? Math.min(...vals) : 0,
      max: vals.length ? Math.max(...vals) : 0,
      hi: pick('temperature_2m_max'),
      lo: pick('temperature_2m_min'),
    };
  });

  const totals = models.filter((m) => m.total != null).map((m) => m.total);
  const best = sum(perDay.map((d) => d.best));
  const total = {
    best,
    mean: mean(totals) ?? 0,
    min: Math.min(best, ...totals),
    max: Math.max(best, ...totals),
  };
  const source = !sources.has('nbm') ? 'average of models'
    : sources.has('hrrr') ? 'NBM (+ HRRR for 2 days)'
    : sources.has('avg') ? 'NBM, else model average'
    : 'NBM';
  let agreement;
  if (total.max < 1) agreement = { cls: 'good', text: 'Dry week' };
  else {
    const spread = (total.max - total.min) / Math.max(total.mean, 2);
    agreement =
      spread < 0.5 ? { cls: 'good', text: 'Models agree' }
      : spread < 1 ? { cls: 'mixed', text: 'Some disagreement' }
      : { cls: 'bad', text: 'Models disagree' };
  }
  return { days, models, perDay, total, agreement, source };
}

function currentConditions(fc) {
  const pick = (loc) => {
    if (!loc?.current) return null;
    const hour = loc.current.time.slice(0, 13);
    const idx = loc.hourly.time.findIndex((t) => t.startsWith(hour));
    let fl = idx >= 0 ? loc.hourly.freezing_level_height[idx] : null;
    if (fl != null && (loc.hourly_units?.freezing_level_height ?? 'm') === 'm') fl *= FT_PER_M;
    return { ...loc.current, freezingFt: fl };
  };
  return { base: pick(fc.nowBase), summit: pick(fc.nowSummit) };
}

// NWS gridpoint lookups never change, so cache them in the browser.
async function loadNws(resort) {
  const cache = readStore(NWS_POINTS_KEY, {});
  const key = `${resort.lat},${resort.lon}`;
  let point = cache[key];
  if (!point) {
    const p = await getJSON(`https://api.weather.gov/points/${resort.lat},${resort.lon}`, {
      headers: { Accept: 'application/geo+json' },
    });
    point = { forecast: p.properties.forecast, office: p.properties.gridId };
    cache[key] = point;
    writeStore(NWS_POINTS_KEY, cache);
  }
  const f = await getJSON(point.forecast, { headers: { Accept: 'application/geo+json' } });
  return { office: point.office, periods: f.properties.periods.slice(0, 4) };
}

// ---------- rendering ----------

function renderReport(rep) {
  if (!rep || (!rep.ok && !rep.stale)) {
    return `<p class="warn">No resort report available${rep?.error ? ` (${esc(rep.error)})` : ''}.</p>`;
  }
  const depth = rep.depth.base ?? rep.depth.mid ?? rep.depth.summit;
  const depthLabel = rep.depth.mid != null && rep.depth.base == null ? 'Mid depth'
    : rep.depth.summit != null && rep.depth.base == null ? 'Summit depth'
    : 'Base depth';
  const week = rep.recent?.length ? sum(rep.recent.slice(-7).map((d) => d.in ?? 0)) : null;
  const frac = (o) => (o.open == null ? '–' : `${o.open}<small>/${o.total ?? '?'}</small>`);
  return `
    ${rep.stale ? `<p class="warn">Couldn't refresh this report; showing the last one we got.</p>` : ''}
    <div>
      <p class="section-label">Resort report</p>
      <dl class="stats">
        <div class="stat big"><dt>New 24h</dt><dd>${fmtIn(rep.newSnow.h24)}</dd></div>
        <div class="stat"><dt>48h / 72h</dt><dd>${fmtInRound(rep.newSnow.h48)} <small>/ ${fmtInRound(rep.newSnow.h72)}</small></dd></div>
        <div class="stat"><dt>Last 7 days</dt><dd>${fmtInRound(week)}</dd></div>
        <div class="stat"><dt>${depthLabel}</dt><dd>${fmtInRound(depth)}${rep.depth.summit != null && rep.depth.base != null ? ` <small>/ ${fmtInRound(rep.depth.summit)} top</small>` : ''}</dd></div>
        <div class="stat"><dt>Lifts open</dt><dd>${frac(rep.lifts)}</dd></div>
        <div class="stat"><dt>Runs open</dt><dd>${frac(rep.runs)}</dd></div>
      </dl>
    </div>`;
}

function renderNow(now) {
  if (!now.base && !now.summit) return '';
  const s = now.summit ?? now.base;
  const parts = [
    `Base <b>${fmtDeg(now.base?.temperature_2m)}</b>`,
    `Summit <b>${fmtDeg(now.summit?.temperature_2m)}</b>`,
    `Wind <b>${Math.round(s.wind_speed_10m)} mph</b> <span class="muted">gusts ${Math.round(s.wind_gusts_10m)}</span>`,
    s.freezingFt != null ? `Freezing level <b>${(Math.round(s.freezingFt / 100) * 100).toLocaleString()} ft</b>` : '',
    WEATHER[s.weather_code] ?? '',
  ].filter(Boolean);
  return `<div><p class="section-label">Right now</p><p class="now">${parts.map((p) => `<span>${p}</span>`).join('')}</p></div>`;
}

function renderForecast(sumry, scaleMax, resort) {
  const { perDay, total, agreement, models, days, source } = sumry;
  const pct = (v) => `${Math.min(100, (v / scaleMax) * 100)}%`;
  const bars = perDay
    .map((d, i) => {
      const amt = d.best >= 0.5 ? `<span class="amt">${Math.round(d.best)}"</span>` : `<span class="amt zero">${d.best > 0.05 ? '<1"' : '0'}</span>`;
      return `
        <div class="day" title="${esc(d.date)}: ${d.min.toFixed(1)}–${d.max.toFixed(1)}&quot; across models">
          ${amt}
          <div class="plot">
            ${d.max > d.min ? `<div class="range" style="bottom:${pct(d.min)};height:calc(${pct(d.max)} - ${pct(d.min)})"></div>` : ''}
            <div class="bar" style="height:${pct(d.best)}"></div>
          </div>
          <span class="dname">${dayName(d.date, i)}</span>
          <span class="temps"><span class="hi">${fmtDeg(d.hi)}</span><span class="lo">${fmtDeg(d.lo)}</span></span>
        </div>`;
    })
    .join('');

  const head = days.map((d, i) => `<th>${dayName(d, i).slice(0, 3)}</th>`).join('');
  const rows = models
    .map((m) => {
      const cells = m.snow.map((v) => (v == null ? '<td class="na">–</td>' : `<td>${v < 0.05 ? '0' : v.toFixed(1)}</td>`)).join('');
      return `<tr${m.id === 'ncep_nbm_conus' ? ' class="primary"' : ''}><td>${m.label}</td>${cells}<td class="total">${m.total == null ? '<span class="muted">48h only</span>' : `${m.total.toFixed(1)}"`}</td></tr>`;
    })
    .join('');

  const range = total.max - total.min >= 1 ? `<span class="muted"> (models range ${Math.round(total.min)}–${Math.round(total.max)}")</span>` : '';
  return `
    <div>
      <div class="fc-head">
        <p class="section-label" style="margin:0">Next 7 days at the summit (${resort.summitFt.toLocaleString()} ft)</p>
        <span class="agree ${agreement.cls}">${agreement.text}</span>
      </div>
      <p class="fc-total" style="margin:4px 0 0"><b>${Math.round(total.best)}"</b> forecast${range}</p>
      <p class="fc-source muted">Bars: ${esc(source)} · whiskers: all models</p>
      <div class="bars">${bars}</div>
    </div>
    <details>
      <summary>Compare forecast models (inches of snow per day)</summary>
      <div class="table-scroll"><table class="models"><thead><tr><th>Model</th>${head}<th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
    </details>`;
}

function renderNws(nws) {
  if (!nws) return '';
  const periods = nws.periods.map((p) => `<p><b>${esc(p.name)}</b>${esc(p.detailedForecast)}</p>`).join('');
  return `
    <details class="nws">
      <summary>National Weather Service forecast</summary>
      ${periods}
      <p><a href="https://forecast.weather.gov/product.php?site=NWS&issuedby=${encodeURIComponent(nws.office)}&product=AFD" target="_blank" rel="noopener">Forecaster's discussion (${esc(nws.office)}) ↗</a></p>
    </details>`;
}

function renderCard(resort, ctx) {
  const rep = ctx.reports?.resorts?.[resort.id];
  const fc = ctx.forecasts?.[resort.id];
  let status = '';
  if (rep?.reportedAt) {
    status = rep.open
      ? '<span class="badge open">Open</span>'
      : `<span class="badge closed">${rep.openingDate && new Date(rep.openingDate) > new Date() ? `Opens ${new Date(`${rep.openingDate}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'Closed'}</span>`;
  }
  const forecastHtml = fc
    ? renderNow(currentConditions(fc)) + renderForecast(ctx.summaries[resort.id], ctx.scaleMax, resort)
    : `<p class="warn">${ctx.forecastError ? `Forecast unavailable (${esc(ctx.forecastError)}).` : 'Loading forecast…'}</p>`;
  const links = [
    [rep?.sourceUrl, 'OnTheSnow'],
    [`https://opensnow.com/location/${resort.opensnow}`, 'OpenSnow'],
    [resort.website, 'Resort report'],
    [`https://forecast.weather.gov/MapClick.php?lat=${resort.lat}&lon=${resort.lon}`, 'NWS'],
  ].filter(([u]) => u);

  return `
    <article class="card" id="card-${esc(resort.id)}">
      <div class="card-head">
        <div>
          <h2><a href="${esc(resort.website)}" target="_blank" rel="noopener" title="Open ${esc(resort.name)}'s own snow report">${esc(resort.name)}</a><span class="state">${esc(resort.state)}</span></h2>
          <p class="meta">${rep?.reportedAt ? `Reported ${ago(rep.reportedAt)}` : 'No report yet'}</p>
        </div>
        ${status}
      </div>
      ${renderReport(rep)}
      ${forecastHtml}
      <div class="nws-slot">${renderNws(ctx.nws[resort.id])}</div>
      <nav class="links">${links.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t} ↗</a>`).join('')}</nav>
    </article>`;
}

// ---------- app ----------

const ctx = { resorts: [], reports: null, forecasts: null, summaries: {}, scaleMax: 6, nws: {}, forecastError: null };
const prefs = { hidden: [], sort: 'snow', ...readStore(PREFS_KEY, {}) };

const visible = () => ctx.resorts.filter((r) => !prefs.hidden.includes(r.id));

function render() {
  const list = visible();
  if (prefs.sort === 'snow' && ctx.forecasts) {
    list.sort((a, b) => (ctx.summaries[b.id]?.total.best ?? 0) - (ctx.summaries[a.id]?.total.best ?? 0));
  }
  $('#cards').innerHTML = list.length
    ? list.map((r) => renderCard(r, ctx)).join('')
    : '<p class="empty">Pick at least one resort above.</p>';

  $('#picker').innerHTML = ctx.resorts
    .map((r) => `<button class="chip" data-id="${esc(r.id)}" aria-pressed="${!prefs.hidden.includes(r.id)}">${esc(r.name)}</button>`)
    .join('');

  const gen = ctx.reports?.generatedAt;
  $('#updated').textContent = gen ? `Resort reports checked ${ago(gen)} · forecasts live` : 'Resort reports not available yet · forecasts live';
}

function savePrefs() {
  writeStore(PREFS_KEY, prefs);
}

$('#picker').addEventListener('click', (e) => {
  const id = e.target.closest('.chip')?.dataset.id;
  if (!id) return;
  prefs.hidden = prefs.hidden.includes(id) ? prefs.hidden.filter((x) => x !== id) : [...prefs.hidden, id];
  savePrefs();
  render();
});

$('#sort').value = prefs.sort;
$('#sort').addEventListener('change', (e) => {
  prefs.sort = e.target.value;
  savePrefs();
  render();
});

async function main() {
  ctx.resorts = await getJSON('resorts.json');
  render();

  // Resort reports (static file) and forecasts (live) load in parallel.
  const reportsP = getJSON(`reports.json?t=${Date.now()}`)
    .then((r) => (ctx.reports = r))
    .catch(() => (ctx.reports = null));

  // Forecasts for all configured resorts (cheap: two requests total), so
  // toggling a resort back on doesn't need another fetch.
  const forecastsP = loadForecasts(ctx.resorts)
    .then((f) => {
      ctx.forecasts = f;
      for (const r of ctx.resorts) ctx.summaries[r.id] = summarize(f[r.id]);
      // Shared bar scale across cards so heights are comparable between resorts.
      const peak = Math.max(...Object.values(ctx.summaries).flatMap((s) => s.perDay.map((d) => d.max)));
      ctx.scaleMax = Math.max(6, peak);
    })
    .catch((err) => (ctx.forecastError = err.message));

  await Promise.all([reportsP, forecastsP]);
  render();

  // NWS is slower and optional; fill each card in as it arrives.
  for (const r of ctx.resorts) {
    loadNws(r)
      .then((n) => {
        ctx.nws[r.id] = n;
        const slot = document.querySelector(`#card-${CSS.escape(r.id)} .nws-slot`);
        if (slot) slot.innerHTML = renderNws(n);
      })
      .catch(() => {});
  }
}

main().catch((err) => {
  $('#cards').innerHTML = `<p class="empty">Couldn't load resorts.json (${esc(err.message)}).</p>`;
});
