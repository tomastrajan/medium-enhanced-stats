# Medium Enhanced Stats 
by [@tomastrajan](https://twitter.com/tomastrajan)

Enhancements for your Medium stats page! Get insight into summary of your total article views, reads, fans...

Get it at [Chrome Web Store](https://chrome.google.com/webstore/detail/medium-enhanced-stats/jnomnfoenpdinfkpaaigokicgcfkomjo)

![Medium Enhanced Stats](https://raw.githubusercontent.com/tomastrajan/medium-enhanced-stats/master/assets/screen3.png)

## Traffic dashboard

Open the popup and click **Open traffic dashboard** (or open `dashboard/build/index.html`) to see per-article traffic over time:

- **Stories** — every article ranked by views (switchable to reads), with a sparkline; expand a story to see its daily chart and a day-by-day table with views, reads, and member split.
- **By day** — a calendar heatmap of all stories, with per-day views/reads details in each cell's tooltip.
- Filter by date range, hide inactive stories, and compare summary totals (views, reads, active stories).

Data is stored locally in your browser's IndexedDB under `medium-enhanced-stats`; nothing is sent anywhere else.

The extension syncs automatically every 6 hours while Chrome is open (automatic syncs are throttled after a recent successful run). Use **Sync now** in the dashboard to refresh immediately. The first sync for each story fetches its full daily history; later syncs only fetch a short recent window.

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
