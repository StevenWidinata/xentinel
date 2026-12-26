# Xentinel

Numeric, memory, logic and spatial brain battles inspired by the Indonesian TV show Clash of Champions, hosted by Pip the penguin. Play alone, or have everyone join from their own phone.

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
  components/   AppShell, OceanBackground, HeroScene (WebGL hero), Pip, PipHost (Pip hosting
                the home page), SpeechBubble, Iceberg, Logo, GamePreview, GameMeta
  components/ui Switch, slider, choice and dialog controls shared by every page
  data/         games.ts, all 22 games with rules in English and Indonesian
  games/        every game's board (index.ts lists them; part.ts makes each board download only when it is played). iceberg-sum/: logic.ts (pure, seeded dealing and scoring),
                Board.tsx (the sea, answer field, clock), LocalRound.tsx (solo),
                RoomRound.tsx + room.ts (rooms)
  rooms/        protocol.ts (zod-checked messages), transport.ts (Supabase Realtime, or
                BroadcastChannel in dev), useRoom.ts (lobby, host rules, host hand-over)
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
python tests/e2e/flows_rooms.py http://localhost:4179   # real Supabase if .env.local has keys, else build with VITE_ROOMS_LOCAL=1
python tests/e2e/flows_keyboard.py http://localhost:4179
python tests/e2e/flows_reliability.py http://localhost:4179   # lost hosts, hidden tabs, missing files, unreadable settings
python tests/e2e/flows_iceberg.py http://localhost:4179   # solo, one device and a two-phone room
python tests/e2e/flows_sum_lattice.py http://localhost:4179   # solo, one device, a two-phone room and a phone
python tests/e2e/a11y.py http://localhost:4179 node_modules/axe-core/axe.min.js
python tests/e2e/vitals.py http://localhost:4179
```

`a11y.py` runs axe-core (WCAG 2.2 AA) on every page and state in both themes. `vitals.py` records lab LCP, CLS and transfer size on a throttled phone profile; it is a lab sample, not field data.

## Hosting

Live at **https://xentinel-ten.vercel.app**, on Vercel, connected to this GitHub repo:

- Every push to `main` builds and goes live on its own. Pushes to other branches get a preview URL.
- `vercel.json` holds the setup: the Vite build, `index.html` for every path that is not a file (so deep links like `/games/spin-floe` work), the security headers a meta tag cannot carry (`frame-ancestors`, `nosniff`, referrer, permissions, HSTS), and caching (`assets/*` for a year since file names are hashed, everything else revalidated on each visit).
- The Content-Security-Policy itself is written into `index.html` at build time (only this site's files, plus the inline theme and preload scripts by hash).
- `public/og.jpg` is the link preview image, a 1200×630 shot of the home hero. Its URL in `index.html` points at the live domain, so update both if the domain changes.
- No database: settings and best scores stay in the player's browser.
- Online rooms use Supabase Realtime (broadcast and presence only, no tables, no login) through the `xentinel` project in Singapore. Vercel holds `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for every environment; both are public by design. For local dev, copy `.env.example` to `.env.local` and fill them in. Without them, rooms stay switched off and the rest of the site works as before.
