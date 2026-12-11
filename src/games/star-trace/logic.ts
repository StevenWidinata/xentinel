import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Star Trace: a night sky of constellations. One after another, each lights its stars in
  an order, every light in a colour. Then each player picks one constellation and taps
  its stars in the order they lit. Every star right before the first mistake scores a
  point, and a whole constellation scores 5 more, so a big one is worth the risk.

  The sky is dealt from a seed, so every phone in a room sees the same one.
*/

/** The colours a star can light in; each also has its own mark, so colour is never the only cue */
export const COLOURS = ['red', 'gold', 'green', 'blue', 'violet', 'white'] as const
export type Colour = (typeof COLOURS)[number]

/** The sky is drawn on a 100 by 60 field */
export const SKY_W = 100
export const SKY_H = 60
/** Stars in one constellation never sit closer than this, so each stays easy to tap */
export const MIN_GAP = 9

export interface Star {
  x: number
  y: number
}

/** One light in a constellation's order: which of its stars, in which colour */
export interface Light {
  star: number
  colour: Colour
}

export interface Constellation {
  stars: Star[]
  /** The lines drawn between its stars: a tree that joins them all, unrelated to the order they light */
  lines: [number, number][]
  order: Light[]
}

export interface Sky {
  constellations: Constellation[]
  /** Every light in the order it plays, with when it starts after the sky appears */
  timeline: { c: number; i: number; at: number }[]
  /** How long each light stays up */
  stepMs: number
  /** When the last light is done and picking can start */
  doneAt: number
}

interface Level {
  /** How many lights each constellation shows, one constellation per entry */
  lengths: number[]
  /** How many stars each has; fewer stars than lights means some light more than once */
  stars: number[]
  stepMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { lengths: [3, 4, 5], stars: [3, 4, 5], stepMs: 900 },
  mid: { lengths: [4, 6, 7], stars: [4, 6, 7], stepMs: 750 },
  deep: { lengths: [5, 7, 9, 11], stars: [5, 6, 7, 8], stepMs: 600 },
}

/** A moment before the first light, and a breath between constellations */
export const LEAD_MS = 900
export const GAP_STEPS = 1.5

export const POINTS_PER_STAR = 1
/** For tapping a whole constellation right */
export const WHOLE_BONUS = 5
/** In a room, a whole constellation finished quickly earns up to this much more */
export const SPEED_BONUS = 3

/** Seconds to pick a constellation and tap it out */
export const TIME_CHOICES = [15, 20, 30] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 20

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

export interface TraceOptions {
  time: Time
}

export const DEFAULT_OPTIONS: TraceOptions = { time: DEFAULT_TIME }

export function readTraceOptions(raw: Partial<Record<string, string | null>> | undefined): TraceOptions {
  const n = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME }
}

export const writeTraceOptions = (o: TraceOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Dealing the sky ---------- */

const dist = (a: Star, b: Star) => Math.hypot(a.x - b.x, a.y - b.y)

/** n stars inside a box, none closer than MIN_GAP to another */
function scatter(d: Dice, n: number, x0: number, x1: number): Star[] {
  for (;;) {
    const stars: Star[] = []
    for (let tries = 0; stars.length < n && tries < 400; tries++) {
      const s = { x: Math.round((x0 + d.next() * (x1 - x0)) * 10) / 10, y: Math.round((7 + d.next() * (SKY_H - 14)) * 10) / 10 }
      if (stars.every((o) => dist(o, s) >= MIN_GAP)) stars.push(s)
    }
    if (stars.length === n) return stars
  }
}

/** The shortest set of lines that joins every star: the shape a constellation is drawn with */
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

/**
 * The order a constellation lights in: every star once, in a shuffled order, then (when
 * there are more lights than stars) more stars, never the same one twice running. Each
 * light's colour differs from the one before
 */
function lightUp(d: Dice, stars: number, length: number): Light[] {
  const seq = d.shuffle(Array.from({ length: stars }, (_, i) => i)).slice(0, length)
  while (seq.length < length) {
    const s = d.int(0, stars - 1)
    if (s !== seq[seq.length - 1]) seq.push(s)
  }
  const out: Light[] = []
  for (const star of seq) {
    let colour: Colour
    do colour = d.pick(COLOURS)
    while (colour === out[out.length - 1]?.colour)
    out.push({ star, colour })
  }
  return out
}

export function makeSky(depth: Depth, seed: number): Sky {
  const d = dice(seed)
  const { lengths, stars, stepMs } = LEVELS[depth]
  const n = lengths.length
  const band = SKY_W / n
  // Each constellation keeps to its own band of the sky, so none overlap; the bands are shuffled so size never says where
  const sizes = d.shuffle(lengths.map((len, i) => ({ len, stars: stars[i] })))
  const constellations = sizes.map(({ len, stars: count }, c) => {
    const s = scatter(d, count, c * band + 5, (c + 1) * band - 5)
    return { stars: s, lines: joinUp(s), order: lightUp(d, count, len) }
  })
  const timeline: Sky['timeline'] = []
  let at = LEAD_MS
  constellations.forEach((con, c) => {
    con.order.forEach((_, i) => {
      timeline.push({ c, i, at })
      at += stepMs
    })
    if (c < n - 1) at += stepMs * GAP_STEPS
  })
  return { constellations, timeline, stepMs, doneAt: at }
}

/** Lights stay up most of a step, so two in a row still read as two */
const ON_SHARE = 0.8

/** Which light is up, and whose turn it is, this far into the sky */
export function skyAt(sky: Sky, ms: number) {
  let playing: number | null = null
  let lit: { c: number; i: number } | null = null
  for (const e of sky.timeline) {
    if (e.at > ms) break
    playing = e.c
    if (ms < e.at + sky.stepMs * ON_SHARE) lit = { c: e.c, i: e.i }
  }
  return { playing, lit }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Checking and scoring ---------- */

export interface Trace {
  /** Stars tapped right, in order, before the first mistake */
  right: number
  /** The whole order, tapped right */
  whole: boolean
  /** A tap went wrong: the round is over for this player */
  slipped: boolean
}

/** How a run of taps on a constellation's stars measures up against the order it lit in */
export function trace(order: readonly Light[], taps: readonly number[]): Trace {
  let right = 0
  while (right < taps.length && right < order.length && taps[right] === order[right].star) right++
  return { right, whole: right === order.length, slipped: taps.length > right }
}

/** Points for a run: one per star right before the first slip, and 5 more for the whole thing */
export const pointsFor = (t: Trace) => t.right * POINTS_PER_STAR + (t.whole ? WHOLE_BONUS : 0)

/** In a room a whole constellation also earns up to 3 more, the sooner it was done */
export function roomPoints(t: Trace, ms: number, limitMs: number) {
  if (!t.whole) return pointsFor(t)
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return pointsFor(t) + Math.round(SPEED_BONUS * share)
}

/**
 * Whether a run of taps could have come from this sky: a real pick (or none, with no taps),
 * every tap one of its stars, and nothing tapped after a slip or past the whole order.
 * The host checks every trace from a room with this before it counts
 */
export function validRun(sky: Sky, picked: number | null, taps: readonly number[]) {
  if (picked === null) return taps.length === 0
  const con = sky.constellations[picked]
  if (!Number.isInteger(picked) || !con) return false
  if (!taps.every((s) => Number.isInteger(s) && s >= 0 && s < con.stars.length)) return false
  const t = trace(con.order, taps)
  // A slip is one tap past the right ones; after the whole order there is nothing left to tap
  return taps.length === t.right + (t.slipped && !t.whole ? 1 : 0)
}

/** The most a constellation can score: what picking it is worth */
export const worth = (con: Constellation) => con.order.length * POINTS_PER_STAR + WHOLE_BONUS
