import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Star Trace: one night sky, every star in its own colour with its own mark. A chain of
  stars lights up, one after another; tap it back in the same order. Get it right and
  the chain grows by one star and plays a little faster. A wrong star (or waiting too
  long) costs a life and the same chain plays again. The run ends when the lives are
  gone or the chain reaches the top of the sky. Your score is the longest chain you
  held, with 5 more for reaching the top.

  The sky and its chain are dealt from a seed, so every phone in a room plays the same one.
*/

/** The colours a star can have; each also has its own mark, so colour is never the only cue */
export const COLOURS = ['red', 'gold', 'green', 'blue', 'violet', 'white'] as const
export type Colour = (typeof COLOURS)[number]

/** The sky is drawn on a 100 by 60 field */
export const SKY_W = 100
export const SKY_H = 60
/** Stars never sit closer than this, so each stays easy to tap */
export const MIN_GAP = 15

export interface Star {
  x: number
  y: number
}

interface Level {
  /** Stars in the sky */
  stars: number
  /** The first chain's length, and the longest the chain grows to */
  start: number
  top: number
  /** How long each light takes in the first chain, and the quickest it ever gets */
  stepMs: number
  fastestMs: number
  /** How long you can wait before a tap counts as a miss */
  idleMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { stars: 6, start: 2, top: 8, stepMs: 850, fastestMs: 600, idleMs: 6000 },
  mid: { stars: 8, start: 3, top: 10, stepMs: 750, fastestMs: 500, idleMs: 5000 },
  deep: { stars: 10, start: 3, top: 12, stepMs: 650, fastestMs: 420, idleMs: 4000 },
}

/** A moment before the chain starts to play */
export const LEAD_MS = 700
/** Each star the chain grows makes every light this much quicker */
export const SPEED_UP_MS = 35
/** Lights stay up most of a step, so the same star twice in a row still reads as two */
const ON_SHARE = 0.75

/** For reaching the top of the sky */
export const WHOLE_BONUS = 5

/** Lives: how many misses end a run */
export const LIVES_CHOICES = [3, 5] as const
export type Lives = (typeof LIVES_CHOICES)[number]
export const DEFAULT_LIVES: Lives = 3

/** Each round is one run, from the first chain to the end */
export const ROUND_CHOICES = [1, 3, 5] as const
export const DEFAULT_ROUNDS = 3

export interface TraceOptions {
  lives: Lives
}

export const DEFAULT_OPTIONS: TraceOptions = { lives: DEFAULT_LIVES }

export function readTraceOptions(raw: Partial<Record<string, string | null>> | undefined): TraceOptions {
  const n = Number(raw?.lives)
  return { lives: raw?.lives && (LIVES_CHOICES as readonly number[]).includes(n) ? (n as Lives) : DEFAULT_LIVES }
}

export const writeTraceOptions = (o: TraceOptions): Record<string, string> => ({ lives: String(o.lives) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Dealing the sky ---------- */

export interface Sky {
  stars: Star[]
  /** Each star's colour, by star */
  colours: Colour[]
  /** Faint lines joining the stars into one constellation, for the look of it */
  lines: [number, number][]
  /** The whole chain, as long as the sky's top; a turn plays the first so many of it */
  chain: number[]
}

const dist = (a: Star, b: Star) => Math.hypot(a.x - b.x, a.y - b.y)

/** n stars across the sky, none closer than MIN_GAP to another */
function scatter(d: Dice, n: number): Star[] {
  for (;;) {
    const stars: Star[] = []
    for (let tries = 0; stars.length < n && tries < 600; tries++) {
      const s = { x: Math.round((7 + d.next() * (SKY_W - 14)) * 10) / 10, y: Math.round((8 + d.next() * (SKY_H - 16)) * 10) / 10 }
      if (stars.every((o) => dist(o, s) >= MIN_GAP)) stars.push(s)
    }
    if (stars.length === n) return stars
  }
}

/** The shortest set of lines that joins every star */
export function joinUp(stars: Star[]): [number, number][] {
  const inTree = new Set([0])
  const lines: [number, number][] = []
  while (inTree.size < stars.length) {
    let best: [number, number] | null = null
    for (const a of inTree)
      for (let b = 0; b < stars.length; b++) {
        if (inTree.has(b)) continue
        if (!best || dist(stars[a], stars[b]) < dist(stars[best[0]], stars[best[1]])) best = [a, b]
      }
    lines.push(best!)
    inTree.add(best![1])
  }
  return lines
}

export function makeSky(depth: Depth, seed: number): Sky {
  const d = dice(seed)
  const { stars: n, top } = LEVELS[depth]
  const stars = scatter(d, n)
  // Colours go round in a shuffled order, so neighbours in the list never match until they must
  const palette = d.shuffle([...COLOURS])
  const colours = stars.map((_, i) => palette[i % palette.length])
  // Any star may come next, but never the one just lit
  const chain: number[] = []
  while (chain.length < top) {
    const s = d.int(0, n - 1)
    if (s !== chain[chain.length - 1]) chain.push(s)
  }
  return { stars, colours, lines: joinUp(stars), chain }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Playing a chain ---------- */

/** How long each light takes in a chain this long: quicker as it grows, never past the depth's quickest */
export const stepFor = (depth: Depth, length: number) => {
  const l = LEVELS[depth]
  return Math.max(l.fastestMs, l.stepMs - (length - l.start) * SPEED_UP_MS)
}

/** How long a chain this long takes to play, from the start of the turn */
export const playMs = (depth: Depth, length: number) => LEAD_MS + length * stepFor(depth, length)

/** Which link of the chain is lit this far into its turn, or null between lights and once it is done */
export function litAt(depth: Depth, length: number, ms: number): number | null {
  const step = stepFor(depth, length)
  const t = ms - LEAD_MS
  if (t < 0) return null
  const i = Math.floor(t / step)
  if (i >= length) return null
  return t - i * step < step * ON_SHARE ? i : null
}

/* ---------- A run ---------- */

export interface Run {
  /** The chain to tap this turn */
  length: number
  /** Stars tapped right so far this turn */
  taps: number
  lives: number
  /** The longest chain tapped back whole */
  best: number
  over: boolean
}

export type Step = 'next' | 'cleared' | 'top' | 'missed' | 'out'

export const startRun = (depth: Depth, lives: number): Run => ({ length: LEVELS[depth].start, taps: 0, lives, best: 0, over: false })

/** A wrong star, or a wait too long: a life goes, and the same chain plays again from its start */
export function miss(run: Run): { run: Run; step: Step } {
  if (run.over) return { run, step: 'out' }
  const lives = run.lives - 1
  return lives <= 0 ? { run: { ...run, lives: 0, taps: 0, over: true }, step: 'out' } : { run: { ...run, lives, taps: 0 }, step: 'missed' }
}

/** A tap on a star: the next one in the chain, the last one (the chain grows), the top of the sky, or a miss */
export function tapStar(depth: Depth, sky: Sky, run: Run, star: number): { run: Run; step: Step } {
  if (run.over) return { run, step: 'out' }
  if (sky.chain[run.taps] !== star) return miss(run)
  const taps = run.taps + 1
  if (taps < run.length) return { run: { ...run, taps }, step: 'next' }
  if (run.length >= LEVELS[depth].top) return { run: { ...run, taps, best: run.length, over: true }, step: 'top' }
  return { run: { ...run, taps: 0, best: run.length, length: run.length + 1 }, step: 'cleared' }
}

/** What a run is worth: its longest chain, and 5 more for reaching the top */
export const runPoints = (depth: Depth, run: Pick<Run, 'best'>) => run.best + (run.best >= LEVELS[depth].top ? WHOLE_BONUS : 0)

/**
 * What clearing a chain this long adds as it happens, so the score grows with the run
 * and adds up to runPoints: the whole first chain, then one a star, and the bonus at the top
 */
export function clearPoints(depth: Depth, length: number): number {
  const l = LEVELS[depth]
  return (length === l.start ? length : 1) + (length >= l.top ? WHOLE_BONUS : 0)
}

/* ---------- Checking a run from a room ---------- */

/** A miss by waiting too long, in a run's list of events; every other event is the star tapped */
export const WAITED = -1

/**
 * Plays a run's events back against the sky: a run that could have happened gives where
 * it got to, anything else (a star that is not there, a tap after the end) gives null.
 * The host checks every run from a room with this before it counts
 */
export function replay(depth: Depth, sky: Sky, lives: number, events: readonly number[]): Run | null {
  let run = startRun(depth, lives)
  for (const e of events) {
    if (run.over || !Number.isInteger(e) || e < WAITED || e >= sky.stars.length) return null
    run = e === WAITED ? miss(run).run : tapStar(depth, sky, run, e).run
  }
  return run
}

/** The most events a run can have: every tap of every chain up to the top, and every miss */
export const maxEvents = (depth: Depth, lives: number) => {
  const { start, top } = LEVELS[depth]
  let n = lives
  for (let k = start; k <= top; k++) n += k
  // A miss can come one short of a whole chain, each life
  return n + lives * top
}
