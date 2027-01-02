# Android app (installable web app)

The Brickfield Cup installs on an Android phone or tablet as an app, straight from the live site. Chrome turns the site into a real installed app (a "WebAPK"): its own icon in the app drawer and home screen, full screen with no address bar, its own entry in Android's app settings. There is no separate Android code base to keep up: every deploy of `public/` updates the app too.

## Installing it on a phone
1. Open the site in **Chrome** on the phone (`https://brickfield-cup.pages.dev`).
2. Tap **Install the app on this phone** under the PIN pad, or use Chrome's menu (⋮) → **Install app** / **Add to Home screen**.
3. Confirm **Install**. The Coach icon appears in the app drawer and on the home screen.
4. A parent sets the phone up once (sign in on it, **Settings → Devices → Set up this device**); then the kid signs in with their PIN. The sign-in lasts like it does in Chrome.

Long-press the icon for two shortcuts: **Play** and **Parent dashboard**.

## How it works
| File | What it does |
| --- | --- |
| `public/manifest.webmanifest` | Name, colours, start page (`/`), icons, shortcuts. Chrome reads it to offer installing. |
| `public/sw.js` | Service worker. Online, everything comes from the network as before (a deploy shows up straight away). The cache is only a fallback: last-seen pages, code and art when offline, and `offline.html` for a page never opened. `/api/*` is never cached; offline play keeps its own data (see offline-play.md). |
| `public/js/pwa.js` | Loaded on every page: registers the service worker and shows the install button on the two login pages when Chrome offers installing. |
| `public/icons/` | App icons made from the Coach mascot (`coach.webp`): 192, 512, a maskable 512 for Android's round/squircle icons, an Apple touch icon and the favicon. |
| `public/_headers` | `sw.js` and the manifest are served with `Cache-Control: no-cache` so updates reach phones quickly. |

Tests: `node test/pwa.test.mjs` (part of `npm test`) checks the manifest, icon sizes, page tags and the service worker's caching rules.

When you change `sw.js` in a way that should drop old cached files, bump `VERSION` at its top.

## Offline
Once the kid home has opened online, the app keeps working with no internet: see [offline-play.md](offline-play.md).

## A Play Store listing later (optional)
Not needed for installing on the family's own devices. If a Play Store listing is ever wanted, the usual route is a Trusted Web Activity built from this manifest (for example with PWABuilder or Bubblewrap). That needs: a Google Play developer account, an Android signing key kept safe, and a `public/.well-known/assetlinks.json` with that key's fingerprint so the app opens without an address bar.
