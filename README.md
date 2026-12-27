# Medium Enhanced Stats 
by [@tomastrajan](https://twitter.com/tomastrajan)

Enhancements for your Medium stats page! Get insight into summary of your total article views, reads, fans...

Get it at [Chrome Web Store](https://chrome.google.com/webstore/detail/medium-enhanced-stats/jnomnfoenpdinfkpaaigokicgcfkomjo)

![Medium Enhanced Stats](https://raw.githubusercontent.com/tomastrajan/medium-enhanced-stats/master/assets/screen3.png)

## Loading the extension locally

You can load the extension unpacked from source instead of installing it from the Chrome Web Store. The steps are the same for a cloned repo or a downloaded ZIP:

1. Get the source:
   - Clone the repo (`git clone https://github.com/tomastrajan/medium-enhanced-stats.git`, or your fork), or
   - Download the ZIP from GitHub (**Code → Download ZIP**) and extract it.
2. In the project root (the folder containing `manifest.json`), install dependencies and build the dashboard page:
   ```bash
   pnpm install
   pnpm --dir dashboard install
   pnpm build:dashboard
   ```
   This requires [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io). `dashboard/build/` is generated locally and not committed, so this build step is required before loading the extension.
3. Open `chrome://extensions` in Chrome, enable **Developer mode** (top right), click **Load unpacked**, and select the project root folder (the one with `manifest.json`).
4. Make sure you are logged into [medium.com](https://medium.com) in the same browser profile, then click the extension icon in the toolbar.

After pulling new changes (or re-downloading the ZIP), rebuild the dashboard with `pnpm build:dashboard` if it changed, and click the reload icon on the extension card in `chrome://extensions`.

## Traffic dashboard

Open the popup and click **Open traffic dashboard** to see per-article traffic over time:

- **Stories** — every article ranked by views (switchable to reads), with a sparkline; expand a story to see its daily chart and a day-by-day table with views, reads, and member split.
- **By day** — a calendar heatmap of the top stories by views, with per-day views/reads details in each cell's tooltip.
- Filter by date range, hide inactive stories, and compare summary totals (views, reads, active stories).

Data is stored locally in your browser's IndexedDB under `medium-enhanced-stats`; it is not sent to any third party.

The extension syncs automatically every 6 hours while Chrome is open (automatic syncs are throttled after a recent successful run). Use **Sync now** in the dashboard to refresh immediately. The first sync for each story fetches its full daily history; later syncs normally fetch a short recent window.

### Development

```bash
pnpm install                          # root test dependency (fake-indexeddb)
node --test tests/*.test.js           # extension/data-layer tests
pnpm --dir dashboard install          # dashboard dependencies
pnpm --dir dashboard test             # dashboard unit tests
pnpm build:dashboard                  # build CSP-safe dashboard into dashboard/build/
```

After building the dashboard, reload the unpacked extension in `chrome://extensions` so it picks up the new files.

### Resetting local data

If the dashboard reports a viewer mismatch (the logged-in Medium account differs from the stored data), click **Replace local data with @…** and confirm.

To reset everything manually, open Chrome DevTools → **Application** → **IndexedDB** → `medium-enhanced-stats` and delete the database.
