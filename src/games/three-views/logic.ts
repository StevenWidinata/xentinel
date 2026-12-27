import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'

/*
  Three Views: a shape of stacked blocks is shown only as three flat views. The top view is
  its footprint, the squares with any blocks. The front view is the tallest stack in each
  column, as seen from the front. The side view is the tallest stack in each row, as seen
  from the right, so the back row is on its left and the front row on its right.

  The player stacks blocks on an empty grid, tapping a square to add a block until it
  reaches the top and then empties again. Any build whose three views equal the targets is
  right, even if it is not the very shape that was dealt: the views are all there is to go
  on. A build goes in by itself the moment it matches all three.

  Shapes are stacks standing on the floor, so a shape is a height for every square, read
  row by row from the back. Pure and seeded like the other games, so every phone in a room
  deals the same shape.
*/

/** A height for every square, row by row; row 0 is at the back, the last row nearest the front view */
export type Heights = number[]

/* ---------- Depth ---------- */

interface Level {
  /** The grid is size by size */
  size: number
  /** The tallest stack a square can hold */
  maxH: number
  /** How many squares the footprint covers, at least and at most */
  cells: [number, number]
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { size: 3, maxH: 2, cells: [4, 6] },
  mid: { size: 4, maxH: 3, cells: [6, 10] },
  deep: { size: 5, maxH: 4, cells: [9, 15] },
}
export const MAX_SIZE = 5
export const MAX_H = 4

/* ---------- Scoring ---------- */

/** A right build */
export const BUILD_POINTS = 5
/** Each view that matches when the clock runs out on an unfinished build */
export const VIEW_POINTS = 1
/** Up to this much more, the sooner the build is right */
export const SPEED_BONUS = 3

/* ---------- Options ---------- */

/** Seconds to build */
export const TIME_CHOICES = [30, 60, 90, 120] as const
export type Time = (typeof TIME_CHOICES)[number]
/** Deeper shapes take more blocks: about 8, 17 and 30 */
export const DEFAULT_TIME: Record<Depth, Time> = { shallow: 60, mid: 90, deep: 120 }

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

export interface ViewsOptions {
  time: Time
}

/** Reads choices from a URL or a room. Anything unreadable falls back to the depth's own clock */
export function readViewsOptions(raw: Partial<Record<string, string | null>> | undefined, depth: Depth = 'mid'): ViewsOptions {
  const time = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(time) ? (time as Time) : DEFAULT_TIME[depth] }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeViewsOptions = (o: ViewsOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Views ---------- */

export interface Views {
  /** Per square, row by row: whether anything stands there */
  top: boolean[]
  /** Per column, left to right: the tallest stack in it */
  front: number[]
  /** Per row, back to front (left to right as seen from the right): the tallest stack in it */
  side: number[]
}

export function viewsOf(size: number, heights: Heights): Views {
  const top = heights.map((h) => h > 0)
  const front = Array.from({ length: size }, (_, c) => Math.max(0, ...Array.from({ length: size }, (_, r) => heights[r * size + c])))
  const side = Array.from({ length: size }, (_, r) => Math.max(0, ...heights.slice(r * size, r * size + size)))
  return { top, front, side }
}

const same = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i])

export interface Match {
  top: boolean
  front: boolean
  side: boolean
  /** All three: the build is right */
  all: boolean
}

/** Which of a build's views equal the targets */
export function match(target: Views, build: Views): Match {
  const top = same(target.top, build.top)
  const front = same(target.front, build.front)
  const side = same(target.side, build.side)
  return { top, front, side, all: top && front && side }
}

/* ---------- Dealing ---------- */

export interface Shape {
  size: number
  maxH: number
  heights: Heights
  views: Views
}

const sides = (c: number, size: number) => {
  const r = Math.floor(c / size)
  const k = c % size
  return [r > 0 ? c - size : -1, k < size - 1 ? c + 1 : -1, r < size - 1 ? c + size : -1, k > 0 ? c - 1 : -1].filter((x) => x >= 0)
}

/**
 * Deals a shape from a seed: the same seed and depth give the same shape on every phone.
 * The footprint is one piece (each square beside another), and the stacks are of at least
 * two heights with at least one reaching the top, so no view is flat
 */
export function makeShape(depth: Depth, seed: number): Shape {
  const d = dice(seed)
  const { size, maxH, cells } = LEVELS[depth]
  for (;;) {
    const want = d.int(cells[0], cells[1])
    const foot = [d.int(0, size * size - 1)]
    while (foot.length < want) {
      const options = [...new Set(foot.flatMap((c) => sides(c, size)))].filter((c) => !foot.includes(c))
      foot.push(d.pick(options))
    }
    const heights: Heights = Array(size * size).fill(0)
    for (const c of foot) heights[c] = d.int(1, maxH)
    const tall = heights.filter((h) => h > 0)
    if (!tall.includes(maxH) || new Set(tall).size < 2) continue
    return { size, maxH, heights, views: viewsOf(size, heights) }
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Building ---------- */

export const emptyBuild = (shape: Pick<Shape, 'size'>): Heights => Array(shape.size * shape.size).fill(0)

/** A tap adds a block to the square; a full stack empties again */
export function tap(build: Heights, cell: number, maxH: number): Heights {
  return build.map((h, i) => (i === cell ? (h >= maxH ? 0 : h + 1) : h))
}

/** Whether a build is right: its three views equal the shape's */
export const isRight = (shape: Shape, build: Heights) => match(shape.views, viewsOf(shape.size, build)).all

/** Points for a build with this many matching views that took ms of a limitMs clock: all three score 5, and up to 3 more the sooner it came; fewer score 1 each */
export function buildPoints(views: number, ms: number, limitMs: number) {
  if (views < 3) return views * VIEW_POINTS
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return BUILD_POINTS + Math.round(SPEED_BONUS * share)
}

/** Whether a build from a room could be real: a whole number from 0 to the top for every square */
export function validBuild(shape: Pick<Shape, 'size' | 'maxH'>, build: readonly number[]): boolean {
  return build.length === shape.size * shape.size && build.every((h) => Number.isInteger(h) && h >= 0 && h <= shape.maxH)
}

/** How many blocks a build uses */
export const blocks = (heights: Heights) => heights.reduce((a, h) => a + h, 0)
