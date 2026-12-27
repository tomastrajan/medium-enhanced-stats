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

## Firefox and Safari

The root `manifest.json` targets Chrome by default (unpacked from the project root, as above) and requires Chrome 121+ (earlier Chrome versions refuse an MV3 manifest that contains `background.scripts`). Builds for Firefox and Safari are generated into `dist/`, and both need the dashboard build first:

```bash
pnpm build:dashboard
```

`dist/` and `safari/` are generated output and are ignored by git.

### Firefox

Requires **Firefox 142+** (MV3 host permissions are granted at install from Firefox 127; `data_collection_permissions` needs Firefox 140 on desktop / 142 on Android, so the minimum is set to 142 to keep the manifest clean across both). Firefox runs the background script as an event page using `background.scripts` with ES modules (`"type": "module"`), not a service worker.

1. Build the Firefox package:
   ```bash
   pnpm build:firefox
   ```
   This writes `dist/firefox/` with a Firefox-specific manifest: `background.scripts` (no `service_worker`), gecko ID `medium-enhanced-stats@tomastrajan.github.io`, `strict_min_version: "142.0"`, and `data_collection_permissions: { "required": ["none"] }` (the extension collects no data).
2. Load it temporarily:
   - Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `dist/firefox/manifest.json`, or
   - Run `pnpm dlx web-ext run --source-dir dist/firefox`.
3. Lint and package:
   ```bash
   pnpm dlx web-ext lint --source-dir dist/firefox
   pnpm dlx web-ext build --source-dir dist/firefox --artifacts-dir dist
   ```
   `web-ext build` produces a zip in `dist/`. Publish it through [addons.mozilla.org](https://addons.mozilla.org) (AMO) to have it signed and listed; self-distributed unsigned builds require Firefox Developer Edition or Nightly with signature checks disabled.
4. Sign into [medium.com](https://medium.com) in Firefox and click the extension icon. The gecko ID is permanent once the extension is published on AMO, so don't change it afterwards. Host permissions are granted at install and can be reviewed or revoked in `about:addons`; if revoked, the popup shows its normal "not logged in" error. All data is stored in Firefox's own IndexedDB (`medium-enhanced-stats`) and is separate from Chrome.

### Safari

Requires macOS with Xcode and **Safari 16.4+ / macOS 13+** (MV3 extensions with module background pages).

1. Create a clean staging folder:
   ```bash
   pnpm build:safari
   ```
   This writes `dist/safari-extension/` containing the root `manifest.json`, `src/`, and `dashboard/build/` only.
2. Convert it to an Xcode project with Apple's converter:
   ```bash
   xcrun safari-web-extension-converter --macos-only --copy-resources \
     --app-name "Medium Enhanced Stats" \
     --bundle-identifier com.tomastrajan.Medium-Enhanced-Stats \
     --project-location safari dist/safari-extension
   ```
   Add `--no-open --no-prompt` for non-interactive runs. Omit `--macos-only` (or use `--ios-only`) to target iOS Safari instead.

   > **Bundle identifier caveat:** the converter derives the app bundle ID from the app name (`com.tomastrajan.Medium-Enhanced-Stats`) and gives the extension `<bundle-identifier>.Extension`. If the two don't share the exact same prefix — including letter case — Xcode's `ValidateEmbeddedBinary` build step fails with "Embedded binary's bundle identifier is not prefixed with the parent app's bundle identifier". Keep `--bundle-identifier` exactly as above, or change the app bundle ID and the extension ID together.
3. Open `safari/Medium Enhanced Stats/Medium Enhanced Stats.xcodeproj`. In **Signing & Capabilities**, select your Apple Developer team for both the app and the extension target; bundle identifiers must be unique to your team (if you change them, edit both together and keep the extension ID prefixed with the app ID). Run the macOS app scheme once to install and register the extension. (The converter and an unsigned `xcodebuild ... CODE_SIGNING_ALLOWED=NO` build are verified to work; actually signing requires an Apple Developer account.)
4. In Safari, open **Settings → Extensions**, enable **Medium Enhanced Stats**, and grant access for `medium.com` (Safari does not prompt for host permissions at install; per-site access is granted in Safari settings). Then sign into [medium.com](https://medium.com) in Safari and click the extension icon.
5. Distribution: App Store or notarized distribution requires an Apple Developer Program membership (signing certificates, provisioning profiles, and an App Store Connect record). Unsigned local-development builds only run from Xcode.

## Traffic dashboard

Open the popup and click **Open traffic dashboard** to see per-article traffic over time:

- **Stories** — every article ranked by views (switchable to reads), with a sparkline; expand a story to see its daily chart, a day-by-day table with views, reads, and member split, and a views-by-hour-of-day chart in your local time zone.
- **By day** — a calendar heatmap of the top stories by views, with per-day views/reads details in each cell's tooltip.
- Filter by date range, hide inactive stories, and compare summary totals (views, reads, active stories).

Data is stored locally in your browser's IndexedDB under `medium-enhanced-stats`; it is not sent to any third party.

The extension syncs automatically every 6 hours while Chrome is open (automatic syncs are throttled after a recent successful run). Use **Sync now** in the dashboard to refresh immediately. The first sync for each story fetches its full daily history and full hourly view history; later syncs normally fetch short recent windows (a 2-day overlap for daily stats, a 2-hour overlap for hourly stats).

Daily data includes views, reads, and the member/non-member split. Hourly per-story data comes from Medium's `Post.hourlyStats` GraphQL field and provides **views only** — Medium does not expose per-hour reads, so the hour-of-day chart shows views while reads remain daily-only. Hourly views are an independent series and are not added to the daily totals.

### Development

```bash
pnpm install                          # root test dependency (fake-indexeddb)
node --test tests/*.test.js           # extension/data-layer tests
pnpm --dir dashboard install          # dashboard dependencies
pnpm --dir dashboard test             # dashboard unit tests
pnpm build:dashboard                  # build CSP-safe dashboard into dashboard/build/
pnpm build:firefox                    # Firefox build in dist/firefox/
pnpm build:safari                     # Safari staging folder in dist/safari-extension/
```

After building the dashboard, reload the unpacked extension in `chrome://extensions` so it picks up the new files.

### Resetting local data

If the dashboard reports a viewer mismatch (the logged-in Medium account differs from the stored data), click **Replace local data with @…** and confirm.

To reset everything manually, open Chrome DevTools → **Application** → **IndexedDB** → `medium-enhanced-stats` and delete the database.
