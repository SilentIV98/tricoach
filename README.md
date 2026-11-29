# TriCoach

A 16-week swim, bike, run and strength plan that installs on an Android phone
from Chrome (no Play Store), in English and German, with light and dark mode.

This repository holds only the app's code, no personal data. It is served by
GitHub Pages: **Settings → Pages → Deploy from a branch → main / (root)**.

Personal data and the Garmin sync live in a separate **private** repository
(`tricoach-data`); see its README for setup.

Files:

- `plan.js` builds the plan (pure functions; `node plan.test.mjs` runs the tests)
- `app.js` the screens, `store.js` saving to the phone and to the data repository
- `i18n.js` English and German text
- `sw.js` offline support, `manifest.webmanifest` home-screen install
