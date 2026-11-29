# Xentinel

Numeric, memory, logic and spatial brain battles inspired by the Indonesian TV show Clash of Champions, hosted by Pip the penguin. Play alone, pass one device around, or have everyone join from their own phone.

Fan-made and free. Xentinel is not affiliated with Ruangguru. Every game has its own name and rules written for the web.

## Run it

```sh
npm install
npm run dev
```

`npm run build` type-checks and builds to `dist/`. `npm run lint` runs oxlint.

## Stack

- Vite + React 19 + TypeScript
- React Router (data mode) for pages
- Zustand with `persist` for settings, saved to `localStorage` (no database yet)
- Motion is plain CSS and the View Transitions API (page changes), all off with reduced motion
- Bricolage Grotesque (display) and Figtree (interface), self-hosted via Fontsource
- English and Bahasa Indonesia, picked from the browser on first visit and switchable in the top bar

## Layout

```
src/
  components/   AppShell, OceanBackground, Pip, Iceberg, Logo, GamePreview, GameMeta
  components/ui Switch, slider, choice and dialog controls shared by every page
  data/         games.ts, all 22 games with rules in English and Indonesian
  lib/          gameMeta.ts (icons, player ranges, copy), sound.ts (synthesised cues, vibration)
  routes/       Home, Library (dive and list views), GameDetail, Play (setup, countdown, HUD,
                pause, results, how to play), Rooms (open, join, lobby), Settings, Pending (404)
  store/        settings.ts (every preference), scores.ts (best score per game and depth)
  hooks/        usePreferences: theme, language, text size, motion onto <html>
  i18n/         en.ts, id.ts and useT()
  styles/       tokens.css, the design tokens
```

See [DESIGN.md](DESIGN.md) for the design direction.

## Tests

Browser checks live in `tests/e2e` as Playwright for Python scripts (`pip install playwright && python -m playwright install chromium`). Run them against a dev or preview server:

```sh
npm run build && npx vite preview --port 4179
python tests/e2e/flows_shell.py http://localhost:4179
python tests/e2e/flows_library.py http://localhost:4179
python tests/e2e/flows_play_settings_rooms.py http://localhost:4179
python tests/e2e/flows_keyboard.py http://localhost:4179
python tests/e2e/a11y.py http://localhost:4179 node_modules/axe-core/axe.min.js
python tests/e2e/vitals.py http://localhost:4179
```

`a11y.py` runs axe-core (WCAG 2.2 AA) on every page and state in both themes. `vitals.py` records lab LCP, CLS and transfer size on a throttled phone profile; it is a lab sample, not field data.

## Hosting notes

The build is a static single-page app:

- Serve `index.html` for every path that is not a file, so deep links like `/games/spin-floe` work.
- A Content-Security-Policy is already in `index.html` as a meta tag (only this site's files, plus the inline theme and preload scripts by hash). Add these as HTTP headers on the host, since a meta tag cannot carry them:
  - `Content-Security-Policy: frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- Cache `assets/*` for a year (file names are hashed) and `index.html` for no time at all.
