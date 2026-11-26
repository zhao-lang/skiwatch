// OnTheSnow relays each resort's own snow report in one consistent format.
// Their pages are built with Next.js, which embeds the page data as a
// "flight" payload in self.__next_f.push([1, "..."]) script calls.
// We decode that payload instead of reading the HTML, which is far less
// likely to break when they restyle the page.

const CM_PER_IN = 2.54;
const inches = (cm) => (cm == null ? null : Math.round((cm / CM_PER_IN) * 10) / 10);

export const sourceUrl = (resort) => `https://www.onthesnow.com/${resort.onthesnow}/skireport`;

function decodeFlight(html) {
  let payload = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    payload += JSON.parse(m[1]);
  }
  const rows = {};
  for (const line of payload.split('\n')) {
    const m = line.match(/^([0-9a-f]+):(.*)$/);
    if (!m) continue;
    try {
      rows[m[1]] = JSON.parse(m[2]);
    } catch {
      // Non-JSON rows (component references, text chunks) are not needed.
    }
  }
  return rows;
}

// Values like "$2a" point at another row in the payload.
function resolver(rows) {
  const resolve = (v, depth = 0) => {
    if (depth > 8) return v;
    if (typeof v === 'string' && /^\$[0-9a-f]+$/.test(v)) return resolve(rows[v.slice(1)], depth + 1);
    if (Array.isArray(v)) return v.map((x) => resolve(x, depth + 1));
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, depth + 1)]));
    }
    return v;
  };
  return resolve;
}

export function parse(html, resort) {
  const rows = decodeFlight(html);
  const slug = resort.onthesnow.split('/').pop();
  const reports = Object.values(rows).filter(
    (r) => r && typeof r === 'object' && !Array.isArray(r) && 'snowconeUuid' in r && 'snow' in r,
  );
  const r = reports.find((x) => x.slug === slug) ?? reports[0];
  if (!r) throw new Error('No snow report found in OnTheSnow page data (page layout may have changed)');

  const resolve = resolver(rows);
  const snow = resolve(r.snow) ?? {};
  const lifts = resolve(r.lifts) ?? {};
  const runs = resolve(r.runs) ?? {};
  const status = resolve(r.status) ?? {};
  const recent = resolve(r.recent) ?? [];

  return {
    reportedAt: r.updatedAt ?? null,
    // openFlag: 1 = open, 2 = closed / not yet open (as observed on their pages)
    open: status.openFlag === 1,
    openingDate: status.openingDate ?? null,
    closingDate: status.closingDate ?? null,
    depth: { base: inches(snow.base), mid: inches(snow.middle), summit: inches(snow.summit) },
    newSnow: { h24: inches(snow.last24), h48: inches(snow.last48), h72: inches(snow.last72) },
    recent: recent.map((d) => ({ date: d.date, in: inches(d.snow) })),
    lifts: { open: lifts.open ?? null, total: lifts.total ?? null },
    runs: { open: runs.open ?? null, total: runs.total ?? null },
  };
}
