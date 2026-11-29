# Xentinel design direction

- **Product.** A hub of party brain games (numeric, memory, logic and spatial) for one player, a shared device, or a room full of phones.
- **Character.** Competitive, quick, a little cheeky.
- **World.** The Antarctic ice edge. Above the waterline is pale sky and ice; below is the ocean, getting darker the deeper you scroll.
- **Moments.** The home iceberg (only a third shows above water, and the games live below) and Pip himself.
- **Signature.** Depth. Scrolling is diving, and difficulty reads as depth: Shallow, Mid, Deep.

## Colour

| Token | Hex | Use |
|---|---|---|
| Signal red | `#d42b34` | Primary actions, the buzzer, Pip's scarf, the current nav item. Kept rare |
| Ocean | `#0b3d66` | Mid water |
| Deep | `#072645` | Page background and panels (Deep theme) |
| Abyss | `#04162a` | Bottom of the page |
| Ice | `#f2f8fc` / `#cfe5f3` / `#9ccbe8` | Icebergs, floes, light theme surfaces |
| Sky | `#b9d8ee` to `#e6f1f8` | Above the waterline on the home page |

There are two themes: **Deep** (default, dark water) and **Ice** (daylight shallows). Both are in `src/styles/tokens.css`.

## Type

- Bricolage Grotesque Variable, 600, slightly condensed (`wdth 90`) for headlines
- Figtree Variable for everything else, with tabular numbers on by default

## Rules

- Sentence case everywhere, no uppercase tracked labels, no exclamation marks.
- One accent: red. Blues come from the world (water and ice), not from the chrome.
- Motion either answers the player or belongs to the sea: waves, light shafts, marine snow, a passing shoal. All of it stops with reduced motion or with Settings → Ambient ocean turned off.
- Tapping open water releases bubbles. Clicking Pip makes him hop and wave.
- The game library is never a uniform card grid.
