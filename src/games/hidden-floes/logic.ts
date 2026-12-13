import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Hidden Floes: floes of ice, each a little shape of 2 to 4 cells, flash onto a square
  grid (8, 10 or 12 cells a side, by depth), then sink. The player rebuilds them from memory by tapping cells. An exact cell
  scores 2; a cell right beside a real one that was missed scores 1 (each real cell can
  only be claimed once); any other wrong cell costs 1, so filling everything never pays.
  A perfect grid scores 5 more. A round never goes below nothing.

  Pure and seeded like the other games, so every phone in a room deals the same field.
  Depth sets the grid, how many floes there are, how big, and how long they show.
*/

/** The largest grid, a side; smaller depths use smaller grids */
export const SIZE = 12
export const CELLS = SIZE * SIZE

/** A cell as one number, row by row: row * the grid's side + column */
export type Cell = number

export const rowOf = (c: Cell, size = SIZE) => Math.floor(c / size)
export const colOf = (c: Cell, size = SIZE) => c % size
export const isCell = (c: unknown, size = SIZE): c is Cell => Number.isInteger(c) && (c as number) >= 0 && (c as number) < size * size

/** The cells sharing an edge with this one, inside the grid */
export function sides(c: Cell, size = SIZE): Cell[] {
  const SIZE = size
  const r = rowOf(c, size)
  const k = colOf(c, size)
  const out: Cell[] = []
  if (r > 0) out.push(c - SIZE)
  if (k < SIZE - 1) out.push(c + 1)
  if (r < SIZE - 1) out.push(c + SIZE)
  if (k > 0) out.push(c - 1)
  return out
}

/** The cells around this one, corners too, inside the grid */
export function around(c: Cell, size = SIZE): Cell[] {
  const SIZE = size
  const r = rowOf(c, size)
  const k = colOf(c, size)
  const out: Cell[] = []
  for (let dr = -1; dr <= 1; dr++)
    for (let dk = -1; dk <= 1; dk++) {
      if (!dr && !dk) continue
      const rr = r + dr
      const kk = k + dk
      if (rr >= 0 && rr < SIZE && kk >= 0 && kk < SIZE) out.push(rr * SIZE + kk)
    }
  return out
}

/* ---------- Depth ---------- */

interface Level {
  /** The grid's side, in cells */
  grid: number
  /** One entry per floe: how many cells it has */
  sizes: number[]
  /** How long the floes show before they sink */
  lookMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { grid: 8, sizes: [2, 3], lookMs: 8000 },
  mid: { grid: 10, sizes: [2, 3, 3], lookMs: 6000 },
  deep: { grid: 12, sizes: [3, 3, 4, 4], lookMs: 5000 },
}

/* ---------- Scoring ---------- */

export const EXACT_POINTS = 2
export const NEAR_POINTS = 1
export const WRONG_COST = 1
/** For a grid rebuilt exactly, nothing missing and nothing extra */
export const PERFECT_BONUS = 5
/** In a room, a perfect grid finished quickly earns up to this much more */
export const SPEED_BONUS = 3

/* ---------- Options ---------- */

/** Seconds to rebuild once the floes sink */
export const TIME_CHOICES = [20, 30, 45] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 30

export const ROUND_CHOICES = [5, 8, 10] as const
export const DEFAULT_ROUNDS = 10

export interface FloeOptions {
  time: Time
}

export const DEFAULT_OPTIONS: FloeOptions = { time: DEFAULT_TIME }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readFloeOptions(raw: Partial<Record<string, string | null>> | undefined): FloeOptions {
  const n = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeFloeOptions = (o: FloeOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Dealing ---------- */

export interface Field {
  /** The grid's side, in cells */
  size: number
  /** Each floe's cells, in reading order */
  floes: Cell[][]
  /** Every floe cell, in reading order */
  cells: Cell[]
  lookMs: number
}

/**
 * Grows one floe from a free cell: each step adds a free cell beside the shape so far.
 * Free means not on another floe and not touching one, corners included, so every floe
 * reads as its own shape. Null when this start is boxed in
 */
function grow(d: Dice, size: number, grid: number, blocked: Set<Cell>): Cell[] | null {
  const free = (c: Cell) => !blocked.has(c)
  const starts = Array.from({ length: grid * grid }, (_, i) => i).filter(free)
  if (!starts.length) return null
  const shape = [d.pick(starts)]
  while (shape.length < size) {
    const options = [...new Set(shape.flatMap((c) => sides(c, grid)))].filter((c) => free(c) && !shape.includes(c))
    if (!options.length) return null
    shape.push(d.pick(options))
  }
  return shape.sort((a, b) => a - b)
}

/** Deals a field from a seed: the same seed and depth give the same floes on every phone */
export function makeField(depth: Depth, seed: number): Field {
  const d = dice(seed)
  const { grid, sizes, lookMs } = LEVELS[depth]
  for (;;) {
    const blocked = new Set<Cell>()
    const floes: Cell[][] = []
    for (const size of d.shuffle(sizes)) {
      let shape: Cell[] | null = null
      for (let tries = 0; !shape && tries < 30; tries++) shape = grow(d, size, grid, blocked)
      if (!shape) break
      floes.push(shape)
      for (const c of shape) {
        blocked.add(c)
        for (const a of around(c, grid)) blocked.add(a)
      }
    }
    if (floes.length === sizes.length) return { size: grid, floes, cells: floes.flat().sort((a, b) => a - b), lookMs }
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Checking a rebuild ---------- */

export interface Check {
  /** Filled cells that are floe cells */
  exact: Cell[]
  /** Filled cells one step off a floe cell that was missed: [where it went, the cell it stood for] */
  near: [Cell, Cell][]
  /** Filled cells that count against */
  wrong: Cell[]
  /** Floe cells left empty */
  missed: Cell[]
  perfect: boolean
  points: number
}

/**
 * Marks a rebuild against the field. Near misses are matched as generously as they can be:
 * each wrong cell may stand for one missed floe cell beside it, each missed cell for one
 * wrong cell, and the most pairs win (found by augmenting paths, in reading order, so the
 * same rebuild always marks the same way)
 */
export function check(field: Field, filled: readonly Cell[]): Check {
  const real = new Set(field.cells)
  const mine = new Set(filled)
  const exact = [...mine].filter((c) => real.has(c)).sort((a, b) => a - b)
  const missed = field.cells.filter((c) => !mine.has(c))
  const missedSet = new Set(missed)
  const off = [...mine].filter((c) => !real.has(c)).sort((a, b) => a - b)

  const claim = new Map<Cell, Cell>() // missed floe cell -> the wrong cell standing for it
  const tryFill = (w: Cell, seen: Set<Cell>): boolean => {
    for (const m of sides(w, field.size)) {
      if (!missedSet.has(m) || seen.has(m)) continue
      seen.add(m)
      const holder = claim.get(m)
      if (holder === undefined || tryFill(holder, seen)) {
        claim.set(m, w)
        return true
      }
    }
    return false
  }
  for (const w of off) tryFill(w, new Set())

  const near: [Cell, Cell][] = [...claim.entries()].map(([m, w]) => [w, m] as [Cell, Cell]).sort((a, b) => a[0] - b[0])
  const standing = new Set(near.map(([w]) => w))
  const wrong = off.filter((c) => !standing.has(c))
  const perfect = missed.length === 0 && off.length === 0
  const raw = exact.length * EXACT_POINTS + near.length * NEAR_POINTS - wrong.length * WRONG_COST
  const points = Math.max(0, raw) + (perfect ? PERFECT_BONUS : 0)
  return { exact, near, wrong, missed, perfect, points }
}

/** The most a field can score */
export const best = (field: Field) => field.cells.length * EXACT_POINTS + PERFECT_BONUS

/** In a room a perfect grid also earns up to 3 more, the sooner it was done */
export function roomPoints(c: Check, ms: number, limitMs: number) {
  if (!c.perfect) return c.points
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return c.points + Math.round(SPEED_BONUS * share)
}

/** Whether a rebuild from a room could be real: distinct cells, all on the grid */
export function validFilled(filled: readonly unknown[], size = SIZE): filled is Cell[] {
  return filled.length <= size * size && filled.every((c) => isCell(c, size)) && new Set(filled).size === filled.length
}
