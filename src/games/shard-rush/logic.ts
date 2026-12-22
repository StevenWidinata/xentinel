import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'

/*
  Shard Rush: a frame of squares was broken into six shards, each a group of joined squares.
  The player turns the shards by quarter turns and slides them back until the frame is full.
  Shards are never mirrored, neither by the player nor by the deal, so turning is always
  enough. Any way of filling the frame is right, not only the way it broke.

  A full frame scores 5 and up to 3 more the sooner it comes; a frame still open when the
  clock runs out scores nothing. In a room the first full frame ends the round.

  Pure and seeded like the other games, so every phone in a room deals the same shards,
  turned the same way.
*/

export const SHARDS = 6

/** A square of a shape, as its row and column from the shape's own top left */
export type Square = readonly [r: number, c: number]
/** A shape's squares, row by row, pushed against its top and left */
export type Shape = readonly Square[]

/** Quarter turns clockwise from how a shard was dealt */
export type Turn = 0 | 1 | 2 | 3
export const TURNS: readonly Turn[] = [0, 1, 2, 3]

/** Where a shard lies: its turn, and the frame square under its shape's top-left corner */
export interface Place {
  turn: Turn
  r: number
  c: number
}
/** One entry per shard; null is still beside the frame */
export type Places = readonly (Place | null)[]

/* ---------- Depth ---------- */

interface Level {
  rows: number
  cols: number
  /** Squares in a shard, at least and at most */
  size: [number, number]
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { rows: 4, cols: 4, size: [2, 4] },
  mid: { rows: 5, cols: 5, size: [3, 5] },
  deep: { rows: 6, cols: 5, size: [4, 6] },
}
/** At most this many shards of a deal are the same shape, however turned */
export const MAX_ALIKE = 2

/* ---------- Scoring ---------- */

/** A full frame */
export const FRAME_POINTS = 5
/** Up to this much more, the sooner it is full */
export const SPEED_BONUS = 3

/** Points for a full frame that took ms of a limitMs clock */
export function framePoints(full: boolean, ms: number, limitMs: number) {
  if (!full) return 0
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return FRAME_POINTS + Math.round(SPEED_BONUS * share)
}

/* ---------- Options ---------- */

/** Seconds to fill the frame */
export const TIME_CHOICES = [60, 90, 120] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 90

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

export interface ShardOptions {
  time: Time
}

export const DEFAULT_OPTIONS: ShardOptions = { time: DEFAULT_TIME }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readShardOptions(raw: Partial<Record<string, string | null>> | undefined): ShardOptions {
  const time = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(time) ? (time as Time) : DEFAULT_TIME }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeShardOptions = (o: ShardOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Shapes ---------- */

/** Pushes squares against the top and left, and puts them in reading order */
export function tidy(squares: Shape): Shape {
  const top = Math.min(...squares.map(([r]) => r))
  const left = Math.min(...squares.map(([, c]) => c))
  return squares.map(([r, c]): Square => [r - top, c - left]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

export const heightOf = (shape: Shape) => Math.max(...shape.map(([r]) => r)) + 1
export const widthOf = (shape: Shape) => Math.max(...shape.map(([, c]) => c)) + 1

/** A shape after some quarter turns clockwise */
export function turned(shape: Shape, turn: Turn): Shape {
  let s = shape
  for (let i = 0; i < turn; i++) s = s.map(([r, c]): Square => [c, -r])
  return tidy(s)
}

const id = (shape: Shape) => shape.map((s) => s.join()).join(' ')

/** The same text for a shape however it is turned; a mirror image has its own */
export const kindOf = (shape: Shape) => TURNS.map((t) => id(turned(shape, t))).sort()[0]

/* ---------- Dealing ---------- */

export interface Deal {
  rows: number
  cols: number
  /** The six shards, each turned as it lies beside the frame */
  shards: Shape[]
  /** One way to fill the frame: how it broke */
  solution: Place[]
}

/** Breaks the frame into joined groups: six squares grow, the smallest first, until none is left */
function breakFrame(d: ReturnType<typeof dice>, { rows, cols, size: [lo, hi] }: Level): number[][] | null {
  const owner: number[] = Array(rows * cols).fill(-1)
  const groups = d.distinct(SHARDS, 0, rows * cols - 1).map((cell) => [cell])
  groups.forEach(([cell], g) => {
    owner[cell] = g
  })
  const free = (cell: number) => {
    const r = Math.floor(cell / cols)
    const c = cell % cols
    return [r > 0 ? cell - cols : -1, r < rows - 1 ? cell + cols : -1, c > 0 ? cell - 1 : -1, c < cols - 1 ? cell + 1 : -1].filter((x) => x >= 0 && owner[x] < 0)
  }
  for (let left = rows * cols - SHARDS; left > 0; left--) {
    const open = groups.map((g, i) => ({ i, n: g.length, to: [...new Set(g.flatMap(free))] })).filter((g) => g.to.length && g.n < hi)
    if (!open.length) return null
    // Mostly the smallest grows, sometimes any, so shards differ in size
    const least = Math.min(...open.map((g) => g.n))
    const grow = d.pick(d.chance(0.7) ? open.filter((g) => g.n === least) : open)
    const cell = d.pick(grow.to)
    owner[cell] = grow.i
    groups[grow.i].push(cell)
  }
  return groups.every((g) => g.length >= lo) ? groups : null
}

/**
 * Deals six shards from a seed: the same seed and depth give the same shards on every phone.
 * No more than two are alike, and at least two need turning, so sliding alone is not enough
 */
export function makeDeal(depth: Depth, seed: number): Deal {
  const d = dice(seed)
  const level = LEVELS[depth]
  const { rows, cols } = level
  for (;;) {
    const groups = breakFrame(d, level)
    if (!groups) continue
    const alike = new Map<string, number>()
    const shards: Shape[] = []
    const solution: Place[] = []
    for (const g of groups) {
      const squares = g.map((cell): Square => [Math.floor(cell / cols), cell % cols])
      const home = tidy(squares)
      const kind = kindOf(home)
      alike.set(kind, (alike.get(kind) ?? 0) + 1)
      const shard = turned(home, d.pick(TURNS))
      shards.push(shard)
      solution.push({
        // The fewest turns that bring it back; a straight or square shard may need none
        turn: TURNS.find((t) => id(turned(shard, t)) === id(home))!,
        r: Math.min(...squares.map(([r]) => r)),
        c: Math.min(...squares.map(([, c]) => c)),
      })
    }
    if (Math.max(...alike.values()) > MAX_ALIKE || solution.filter((p) => p.turn > 0).length < 2) continue
    return { rows, cols, shards, solution }
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Placing ---------- */

export const emptyPlaces = (): Places => Array(SHARDS).fill(null)

/** The frame squares a shard would cover, numbered row by row, or null if any falls outside */
export function covers(deal: Deal, shard: number, place: Place): number[] | null {
  const cells: number[] = []
  for (const [r, c] of turned(deal.shards[shard], place.turn)) {
    const y = place.r + r
    const x = place.c + c
    if (y < 0 || y >= deal.rows || x < 0 || x >= deal.cols) return null
    cells.push(y * deal.cols + x)
  }
  return cells
}

/** Which shard covers each frame square, or -1 */
export function ownersOf(deal: Deal, places: Places): number[] {
  const owner: number[] = Array(deal.rows * deal.cols).fill(-1)
  places.forEach((p, i) => {
    if (p) for (const cell of covers(deal, i, p) ?? []) owner[cell] = i
  })
  return owner
}

/** Whether a shard can lie there: inside the frame, on no other shard. Its own old place doesn't count */
export function fits(deal: Deal, places: Places, shard: number, place: Place): boolean {
  const cells = covers(deal, shard, place)
  if (!cells) return false
  const owner = ownersOf(deal, places)
  return cells.every((cell) => owner[cell] < 0 || owner[cell] === shard)
}

/** Moves a shard into the frame, or with null back beside it. A place it can't take changes nothing */
export function put(deal: Deal, places: Places, shard: number, place: Place | null): Places {
  if (place && !fits(deal, places, shard, place)) return places
  return places.map((p, i) => (i === shard ? place : p))
}

/** Whether every square of the frame is covered */
export const isFull = (deal: Deal, places: Places) => ownersOf(deal, places).every((o) => o >= 0)

/** Whether places sent from a room fill the frame for real: all six shards inside, none on another */
export function validFrame(deal: Deal, places: Places): boolean {
  if (places.length !== SHARDS) return false
  const seen = new Set<number>()
  for (let i = 0; i < SHARDS; i++) {
    const p = places[i]
    if (!p || !TURNS.includes(p.turn) || !Number.isInteger(p.r) || !Number.isInteger(p.c)) return false
    const cells = covers(deal, i, p)
    if (!cells || cells.some((cell) => seen.has(cell))) return false
    cells.forEach((cell) => seen.add(cell))
  }
  return seen.size === deal.rows * deal.cols
}
