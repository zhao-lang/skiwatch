// Preloaded (node --import) into the scraper scripts so they run offline and
// without waiting. MOCK_ROUTES is a JSON list of [urlPart, response, ...]:
// each call to a matching URL takes the next response, repeating the last.
// A response is { status, body } or { error }. Requested URLs are appended to
// the MOCK_LOG file.
import fs from 'node:fs';

const routes = JSON.parse(process.env.MOCK_ROUTES);
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...args) => realSetTimeout(fn, 0, ...args);

globalThis.fetch = async (url) => {
  fs.appendFileSync(process.env.MOCK_LOG, `${url}\n`);
  const route = routes.find(([part]) => String(url).includes(part));
  if (!route) throw new Error(`Unmocked fetch: ${url}`);
  const r = route.length > 2 ? route.splice(1, 1)[0] : route[1];
  if (r.error) throw new Error(r.error);
  return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? null), { status: r.status ?? 200 });
};
