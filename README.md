# Skiwatch

A small static page with snow reports and forecasts for the ski resorts I care about.

- **Resort reports** (new snow, base depth, lifts and runs open) come from OnTheSnow, which relays each resort's own report. A GitHub Action scrapes them hourly into `reports.json`.
- **Forecasts** are fetched live in the browser on every page load: Open-Meteo (ECMWF, GFS, ICON, NBM and HRRR models at each resort's base and summit elevation) and the National Weather Service.
- Links on each card go to OnTheSnow, OpenSnow, the resort's own report page and the NWS.

There's no server and no build step: everything is hosted on GitHub Pages.

## Run it locally

```sh
node scraper/run.mjs        # writes reports.json
npx serve .                 # or any static file server, then open the URL it prints
```

Opening `index.html` straight from disk won't work, because browsers block `fetch()` from `file://` pages.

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

## Note on OnTheSnow's terms

OnTheSnow's terms limit the site to "strictly personal use" and prohibit reproducing its content for other purposes. This dashboard is for personal use, but a GitHub Pages site is publicly reachable, so keep it unadvertised. Each card credits and links back to OnTheSnow.
