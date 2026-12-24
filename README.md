# Skiwatch

A small static page with snow reports and forecasts for the ski resorts I care about.

- **Resort reports** (new snow, base depth, lifts and runs open) come from OnTheSnow, which relays each resort's own report. A GitHub Action scrapes them hourly into `reports.json`.
- **Forecasts** are fetched live in the browser on every page load: Open-Meteo (ECMWF, GFS, ICON, NBM and HRRR models at each resort's base and summit elevation) and the National Weather Service.
- The headline forecast uses **NBM** (the NWS National Blend of Models, which is bias-corrected and usually the most accurate), averaged with **HRRR** for the first two days. The other models show the uncertainty range.
- Links on each card go to OnTheSnow, OpenSnow, the resort's own report page and the NWS.

There's no server and no build step: everything is hosted on GitHub Pages.

## Run it locally

```sh
node scraper/run.mjs        # writes reports.json
npx serve .                 # or any static file server, then open the URL it prints
```

Opening `index.html` straight from disk won't work, because browsers block `fetch()` from `file://` pages.

## Run the tests

```sh
node --test --experimental-test-coverage --test-coverage-include='scraper/**' 'test/*.test.mjs'
```

This needs Node 22 or later and nothing else. The tests cover the scripts in `scraper/` and never touch the network; `app.js` has no tests yet. The **Unit tests** workflow runs them on every push and puts the results and coverage table on the run's summary page.

## Publish on GitHub Pages

1. Push this folder to a **public** GitHub repo, on the `main` branch.
2. In the repo, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Go to the **Actions** tab, open **Scrape snow reports and deploy**, and click **Run workflow** (only needed the first time; pushes to `main` also deploy).

The site appears at `https://<your-username>.github.io/<repo-name>/`. It then refreshes every hour. To get fresher reports sooner, click **Run workflow** again.

GitHub turns off scheduled workflows in public repos after 60 days without repository activity. If the reports stop updating (say, after summer), re-enable the workflow from the Actions tab.

## Add or change resorts

Edit `resorts.json`. Each entry needs:

| Field | Meaning |
| --- | --- |
| `id` | Short unique name |
| `name`, `state` | Shown on the card |
| `lat`, `lon` | Location used for forecasts |
| `baseFt`, `summitFt` | Elevations used for base and summit forecasts |
| `onthesnow` | The part of the OnTheSnow URL between `onthesnow.com/` and `/skireport`, e.g. `utah/snowbird` |
| `opensnow` | The OpenSnow slug, e.g. `snowbird` for `opensnow.com/location/snowbird` |
| `website` | The resort's own snow report page |

On the page, tap a resort's name at the top to show or hide it. That choice is saved in your browser.

## Reading a resort's site directly

`scraper/adapters/onthesnow.mjs` is the only scraper right now. To read a resort's own site instead, add a file next to it that exports `sourceUrl(resort)` and `parse(html, resort)` (returning the same fields), register it in `ADAPTERS` in `scraper/run.mjs`, and set `"source": "<adapter name>"` on that resort in `resorts.json`.

## Forecast history

A second workflow, **Log daily forecasts**, runs every morning at 15:37 UTC (GitHub may start it hours late). It saves every model's 7-day snowfall forecast (at base and summit) and each resort's reported daily snowfall to `history/YYYY-MM-DD.json`, named by the forecast's first local day, and commits it. That's about 5 KB a day.

After a few weeks of storms, this history can show which models are most accurate at each resort, how that changes with lead time, and whether models consistently under- or over-forecast a resort. The page could then weight models by their actual track record. Keep in mind that resorts measure at one spot, often mid-mountain, so the comparison is approximate.

## Note on OnTheSnow's terms

OnTheSnow's terms limit the site to "strictly personal use" and prohibit reproducing its content for other purposes. This dashboard is for personal use, but a GitHub Pages site is publicly reachable, so keep it unadvertised. Each card credits and links back to OnTheSnow.
