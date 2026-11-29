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
- GSAP for the one entrance sequence; everything else is CSS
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
