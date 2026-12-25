# Xentinel design direction

- **Product.** A hub of party brain games (numeric, memory, logic and spatial) for one player, a shared device, or a room full of phones, hosted by Pip the penguin.
- **Character.** Competitive, quick, a little cheeky.
- **World.** The Antarctic ice edge at polar hour, when the sun sits on the horizon. Above the waterline is a cold ink sky with a thin band of low sun; below is glacier-teal water, getting darker the deeper you scroll.
- **Moments.** The home hero (sea surface in perspective, sun glitter, a sun-lit iceberg) and Pip, who hosts.
- **Signature.** Pip's speech bubble. Wherever Pip talks, it is in one of these. Depth still names difficulty: Shallow, Mid, Deep.

## Colour

| Token | Hex | Use |
|---|---|---|
| Signal red | `#d42b34` | Primary actions, the buzzer, Pip's scarf, the current nav item. Kept rare |
| Sky | `#0b2733` → `#2e6474` → `#a9d3d8` | Polar-hour sky on the home hero, top to horizon |
| Low sun | `#f5d79c` | The horizon band, the sun, the lit edge of the berg. World light only, never chrome |
| Glacier water | `#1c8796` / `#0f5e6d` / `#0a4251` | Just under the surface to mid water |
| Deep | `#05242e` / `#072a35` | Page background and panels (Deep theme) |
| Abyss | `#03171f` | Bottom of the page |
| Ice | `#fff4e4` (sun side) / `#f3fafa` / `#cfe9ec` / `#8fcbd4` (shade) | Icebergs, floes, game tiles, light theme surfaces |
| Ink | `#0a1d24` | Text on ice: tiles, Pip's bubble, the light theme |

There are two themes: **Deep** (default, dark water) and **Ice** (daylight shallows). Both are in `src/styles/tokens.css`. The home hero's sky is the same in both.

## Type

- Bricolage Grotesque Variable, 600, slightly condensed (`wdth 88–90`) for headlines
- Figtree Variable for everything else, with tabular numbers on by default

## Pip

- Pip hosts. On the home page he greets you (differently on a return visit), sets a warm-up sum in his bubble, reacts to the answer, comments on the buttons you point at, slips if you poke him five times, and remarks when you surface after a dive.
- On the game setup screen he stands on the game tile and reacts to the way to play and the depth.
- His eyes follow the pointer and his body leans toward it. Lines type in at reading speed; with reduced motion they appear at once.
- Lines are short, dry, sentence case, never an exclamation mark. Both languages.
- Screen readers hear what Pip says in reply to the player (answers, pokes) through a polite live region, never the idle chatter.

## Hero scene

- `HeroScene` is one fragment shader with no library: sky, sun, the sea surface in perspective with glitter, and the light patterns under the surface. About 600k pixels per frame at most, around 30 fps, paused off screen and in hidden tabs, one still frame with reduced motion or Ambient ocean off.
- The same scene exists in plain CSS underneath, shown until the first WebGL frame lands and kept when WebGL is unavailable.
- Depth comes from pointer parallax (far floes and the berg move in opposite directions), on fine pointers only.

## Iceberg Sum

- The board is the one rich thing on the game screen: the polar-hour sky, the low-sun band on the waterline, see-through water, and a sunlit floe that each number rides up through the surface before it sinks again. Taken-away numbers are set in red ink on the ice.
- The pace is steady within a match; depth sets it (Shallow 4–5 numbers of 1–9 at 1.2 s, Mid 5–7 of 1–20 with some subtractions at 0.9 s, Deep 7–10 of 10–99 at 0.65 s). Players pick the match length: 5, 8, 10 or 15 rounds.
- A right answer is worth 100, plus up to 50 for speed. Solo bests are kept per depth and match length.
- One device: buzz (key or tap your name), then type; a wrong answer locks you out for the round. Rooms: everyone types on their own phone; the host's phone scores.
- Pip hosts from beside the sea in his bubble; on a phone the panel under the sea says what he would.

## Echo Count

- Pip reads from a floe and each step sinks through the water as one more ring, so players see how far along he is without seeing a number. The ring being read is lit by the low sun; the rest are snow.
- Words show in his bubble on Shallow, and whenever he can't be heard: sound off, or no voice for the language. At the reveal every step is written over the rings with its total.
- The voice is the browser's own (`src/lib/voice.ts`), at the voice volume from Settings.
- Rooms: the first buzz stops him on every phone. A wrong answer costs nothing but locks that player out, and he reads on from the step he was cut off at. A repeat plays on one phone only. The scene's Pip is the only Pip.

## Vault Run

- A steel door frozen into a glacier, with one bolt on its rim for each lock. The bolt being worked on is lit by the low sun; an opened one is drawn in. The last one swings the door open onto the sea at sunset, and that is the only time the scene behind it shows.
- The dials sit in the middle of the door and the clues beside it, as plain lines. The panel says what every lock takes for granted (all digits differ, which digits are in play), so no clue has to.
- A wrong code rims the face in red and jams the lock for 10 seconds. The dials still turn meanwhile. Pausing hides the clues.
- On phones the face grows over the tick marks, so four dials stay big enough to tap.
- Rooms: two teams, North and South, race through the same vault; below four players everyone is one team. The names tell the teams apart, never a color. Each phone lists only the pieces its player holds and says how many the team has. Both teams' bolts show above the clues, so a team knows when it is behind.
- Teams belong to the room (`src/rooms/teams.ts`), so another game can race them by setting `teams` on its board.

## Floe Gambit

- Seven floes by four on dark open water, seen from above, your home on the left. The two home rows catch the low sun, because that is where a leader is headed.
- Your penguins are dark, the rival's pale. Each wears its moves as dots: how far and which way. The hopper's are rings, since it jumps, and only the leader has a crest. Tapping any penguin, a rival's too, lights the floes in reach.
- Red marks only where the picked penguin can go: a dot on open ice, a ring around one it would take.
- The question sits beside the board and stays plain. Right is marked only once the question is settled, so a wrong answer never hands the right one over.
- On phones the board and the question stack. If both do not fit, the one that matters now scrolls into view.
- Rooms: two players, each with their own home on the left and their own penguins dark. The rival's name stands where Pip's does. Someone who drops out has 15 seconds to come back, counted beside their name.

## The Long Swim

- One question at a time, large and plain, and always answered with a tap or a number key. The answers keep their place from one question to the next.
- Beside it, a stretch of dark water with a lane for each swimmer. A lane never changes place; how far along it you are is how many you have right. Red is only your scarf and the clock's last ten seconds.
- Whoever would leave if the checkpoint were now has their count on sand yellow. The question card says it in words when it is you, with the name to pass.
- A miss shows the right answer for as long as you wait.
- On phones the clock and the question come first and fit the first screen; the swimmers follow below.
- Rooms use that same order in one column. Past eight swimmers the lanes show the top, whoever is around you, and the bottom; the scoreboard lists everyone. Someone who leaves can stay and watch.

## Rules

- Sentence case everywhere, no uppercase tracked labels, no exclamation marks.
- One accent: red. Teal and ice come from the world (water and ice), not from the chrome.
- Motion either answers the player or belongs to the sea: waves, light shafts, marine snow, a passing shoal, the water surface. All of it stops with reduced motion or with Settings → Ambient ocean turned off.
- Tapping open water releases bubbles.
- The game library is never a uniform card grid.
