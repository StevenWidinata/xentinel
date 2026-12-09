import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Flicker Field: a grid of two-digit numbers to add up while some of them blink on and
  off. A flickering number never changes; it is only showing part of the time, each on
  its own rhythm, so it has to be caught while it is up. The rest stay steady.

  Pure and seeded like the other games, so every phone in a room deals the same grid,
  and every phone can tell, from the time since the round began, which numbers are up.
  Depth sets how big the numbers run and how hard the flicker is: how much of each
  beat a number shows for, and how quick the beat is. Even the quickest beat flashes
  well under three times a second.
*/

/** Numbers along each side of the grid */
export const GRID_CHOICES = [3, 4, 5] as const
export type GridSize = (typeof GRID_CHOICES)[number]
export const DEFAULT_GRID: GridSize = 4

/** How much of the grid flickers */
export const FLICKER_CHOICES = ['quarter', 'half', 'all'] as const
export type Flicker = (typeof FLICKER_CHOICES)[number]
export const DEFAULT_FLICKER: Flicker = 'half'
export const FLICKER_SHARE: Record<Flicker, number> = { quarter: 0.25, half: 0.5, all: 1 }

/** Seconds on the clock each round */
export const TIME_CHOICES = [30, 45, 60, 90] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 60

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

/** The numbers a grid is dealt from, by depth, inclusive */
export const RANGE: Record<Depth, [number, number]> = { shallow: [10, 49], mid: [10, 99], deep: [10, 99] }

/**
 * How a flickering number blinks, by depth: the share of each beat it shows for, and how
 * long a beat lasts, in milliseconds, inclusive. Each number gets its own beat in that
 * range and starts at its own point in it, so they never blink together
 */
export const BLINK: Record<Depth, { on: number; beat: [number, number] }> = {
  shallow: { on: 0.6, beat: [1800, 2600] },
  mid: { on: 0.45, beat: [1300, 1900] },
  deep: { on: 0.3, beat: [900, 1400] },
}

/* ---------- Options ---------- */

export interface FieldOptions {
  size: GridSize
  flicker: Flicker
  time: Time
}

export const DEFAULT_OPTIONS: FieldOptions = { size: DEFAULT_GRID, flicker: DEFAULT_FLICKER, time: DEFAULT_TIME }

const numberChoice = <T extends number>(raw: string | null | undefined, list: readonly T[], fallback: T): T => {
  const n = Number(raw)
  return raw != null && raw !== '' && (list as readonly number[]).includes(n) ? (n as T) : fallback
}

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readFieldOptions(raw: Partial<Record<string, string | null>> | undefined): FieldOptions {
  const f = raw?.flicker
  return {
    size: numberChoice(raw?.size, GRID_CHOICES, DEFAULT_GRID),
    flicker: f && (FLICKER_CHOICES as readonly string[]).includes(f) ? (f as Flicker) : DEFAULT_FLICKER,
    time: numberChoice(raw?.time, TIME_CHOICES, DEFAULT_TIME),
  }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeFieldOptions = (o: FieldOptions): Record<string, string> => ({
  size: String(o.size),
  flicker: o.flicker,
  time: String(o.time),
})

/* ---------- Dealing a grid ---------- */

/** How one flickering number blinks: the length of its beat, and how far into the beat it starts */
export interface Blink {
  beat: number
  offset: number
}

export interface Field {
  size: GridSize
  /** In reading order, row by row */
  numbers: number[]
  /** By cell, for the cells that flicker; steady cells have none */
  blinks: Record<number, Blink>
  total: number
}

/** How many cells flicker in a grid: never none, and all of them only when that is the choice */
export const flickerCount = (size: GridSize, flicker: Flicker) => Math.max(1, Math.round(size * size * FLICKER_SHARE[flicker]))

/** Deals a grid from a seed: the same seed, depth and choices give the same grid on every phone */
export function makeField(depth: Depth, seed: number, o: FieldOptions = DEFAULT_OPTIONS): Field {
  const r = rng(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
  const cells = o.size * o.size
  const [lo, hi] = RANGE[depth]
  const numbers = Array.from({ length: cells }, () => int(lo, hi))

  // Which cells flicker: a shuffle of every cell, taking the first few
  const order = Array.from({ length: cells }, (_, i) => i)
  for (let i = cells - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const { beat } = BLINK[depth]
  const blinks: Record<number, Blink> = {}
  for (const cell of order.slice(0, flickerCount(o.size, o.flicker)).sort((a, b) => a - b)) {
    const length = int(beat[0], beat[1])
    blinks[cell] = { beat: length, offset: int(0, length - 1) }
  }
  return { size: o.size, numbers, blinks, total: numbers.reduce((a, b) => a + b, 0) }
}

/** Whether a cell's number is showing, this many milliseconds into the round. Steady cells always are */
export function showing(field: Pick<Field, 'blinks'>, depth: Depth, cell: number, ms: number): boolean {
  const b = field.blinks[cell]
  if (!b) return true
  const at = (((ms + b.offset) % b.beat) + b.beat) % b.beat
  return at < b.beat * BLINK[depth].on
}

/* ---------- Scoring ---------- */

/** How far off a total can be and still score 7, then 5: 2% and 5% of the total, never less than 1 */
export function bands(total: number): { near: number; far: number } {
  return { near: Math.max(1, Math.floor(total * 0.02)), far: Math.max(1, Math.floor(total * 0.05)) }
}

/** Points by distance from the total: exact 10, within 2% gets 7, within 5% gets 5 */
export function pointsFor(value: number | null, total: number): number {
  if (value === null) return 0
  const off = Math.abs(value - total)
  const { near, far } = bands(total)
  if (off === 0) return 10
  if (off <= near) return 7
  if (off <= far) return 5
  return 0
}

/** The most an exact total in a room can add for speed */
export const ROOM_BONUS = 3

/**
 * Points in a room: the same by distance, and an exact total adds up to 3 more the
 * sooner it lands, so the quickest exact answer scores a little more than a slow one
 */
export function roomPoints(value: number | null, total: number, msTaken: number, roundMs: number): number {
  const base = pointsFor(value, total)
  if (base !== 10) return base
  const share = Math.max(0, Math.min(1, 1 - msTaken / roundMs))
  return base + Math.round(ROOM_BONUS * share)
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
