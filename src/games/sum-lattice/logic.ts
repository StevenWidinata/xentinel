import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Sum Lattice: a 3 × 3 grid, the digits 1 to 9 each once, and a total on the edge of
  every row and column. Any grid that uses each digit once, keeps the digits placed for
  you and hits all six totals counts, whether or not it is the grid the puzzle was made from.

  Pure and seeded like the other games, so every phone in a room deals the same puzzle.
  A puzzle is made by shuffling 1 to 9 into the grid and reading off its totals, so it can
  always be solved, and that grid is kept to show at the reveal. The depth sets how many
  digits are placed for you; at deep, with none placed, deals that leave a lot of grids
  that work are passed over, so there are fewer ways in.
*/

export const SIZE = 3
export const CELLS = SIZE * SIZE
export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

/** A grid in reading order, row by row; 0 is an empty cell */
export type Grid = number[]

/** Seconds on the clock each round */
export const TIME_CHOICES = [60, 90, 120, 180] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 90

/** Time a player who buzzed on a shared device has to fill the grid in */
export const FILL_MS = 45000

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

/** How many digits are placed for you, by depth */
export const GIVENS: Record<Depth, number> = { shallow: 3, mid: 1, deep: 0 }

/** At deep, the most grids a puzzle may leave that work; looser deals are passed over */
export const DEEP_WAYS = 6

/* ---------- Options ---------- */

export interface LatticeOptions {
  time: Time
}

export const DEFAULT_OPTIONS: LatticeOptions = { time: DEFAULT_TIME }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readLatticeOptions(raw: Partial<Record<string, string | null>> | undefined): LatticeOptions {
  const v = raw?.time
  const n = Number(v)
  const time = v != null && v !== '' && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME
  return { time }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeLatticeOptions = (o: LatticeOptions): Record<string, string> => ({ time: String(o.time) })

/* ---------- Reading a grid ---------- */

export const rowOf = (cell: number) => Math.floor(cell / SIZE)
export const colOf = (cell: number) => cell % SIZE
export const rowCells = (r: number) => Array.from({ length: SIZE }, (_, c) => r * SIZE + c)
export const colCells = (c: number) => Array.from({ length: SIZE }, (_, r) => r * SIZE + c)

/** The totals of a full grid: rows top to bottom, then columns left to right */
export function totalsOf(grid: readonly number[]): { rows: number[]; cols: number[] } {
  const sum = (cells: number[]) => cells.reduce((s, i) => s + grid[i], 0)
  return {
    rows: Array.from({ length: SIZE }, (_, r) => sum(rowCells(r))),
    cols: Array.from({ length: SIZE }, (_, c) => sum(colCells(c))),
  }
}

/* ---------- Dealing a puzzle ---------- */

export interface Puzzle {
  rows: number[]
  cols: number[]
  /** The digits placed for you, by cell; cells not listed start empty */
  givens: Record<number, number>
  /** The grid the totals were read from: one way to solve it */
  solution: Grid
}

/** Cells that share no row or column: three placed digits, one in every row and column */
const SPREADS = [
  [0, 4, 8],
  [0, 5, 7],
  [1, 3, 8],
  [1, 5, 6],
  [2, 3, 7],
  [2, 4, 6],
] as const

/** How many deals deep tries for a puzzle with few ways in; the tests make sure one turns up */
const DEALS = 60

/** Deals a puzzle from a seed */
export function makePuzzle(depth: Depth, seed: number): Puzzle {
  const next = rng(seed)
  let puzzle = deal(next, GIVENS[depth])
  if (depth === 'deep') {
    for (let i = 1; i < DEALS && countWays(puzzle, DEEP_WAYS + 1) > DEEP_WAYS; i++) puzzle = deal(next, 0)
  }
  return puzzle
}

function deal(next: () => number, givens: number): Puzzle {
  const solution: Grid = [...DIGITS]
  for (let i = solution.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[solution[i], solution[j]] = [solution[j], solution[i]]
  }
  const { rows, cols } = totalsOf(solution)
  let cells: number[] = []
  if (givens >= SIZE) cells = [...SPREADS[Math.floor(next() * SPREADS.length)]]
  else if (givens > 0) {
    const pool = Array.from({ length: CELLS }, (_, i) => i)
    for (let i = 0; i < givens; i++) cells.push(pool.splice(Math.floor(next() * pool.length), 1)[0])
  }
  const placed: Record<number, number> = {}
  for (const c of cells.sort((a, b) => a - b)) placed[c] = solution[c]
  return { rows, cols, givens: placed, solution }
}

/** The grid a puzzle starts on: its placed digits, every other cell empty */
export const startGrid = (p: Pick<Puzzle, 'givens'>): Grid => Array.from({ length: CELLS }, (_, i) => p.givens[i] ?? 0)

/**
 * Every full grid that solves a puzzle, up to a limit. The top two rows are tried as
 * unused digits that hit their totals and keep the placed ones; the columns then leave
 * the bottom row no choice, so it only has to be checked
 */
export function solveAll(p: Pick<Puzzle, 'rows' | 'cols' | 'givens'>, limit = Infinity): Grid[] {
  const out: Grid[] = []
  const g: Grid = Array(CELLS).fill(0)
  const given = Array.from({ length: CELLS }, (_, i) => p.givens[i] ?? 0)
  const fits = (cell: number, d: number) => given[cell] === 0 || given[cell] === d
  const bit = (d: number) => 1 << d

  // Each ordered row of three unused digits that hits the total and keeps the placed ones
  const rowsFor = (r: number, used: number, each: (used: number) => boolean) => {
    const a = r * SIZE
    for (let x = 1; x <= 9; x++) {
      if (used & bit(x) || !fits(a, x)) continue
      for (let y = 1; y <= 9; y++) {
        if (y === x || used & bit(y) || !fits(a + 1, y)) continue
        const z = p.rows[r] - x - y
        if (z < 1 || z > 9 || z === x || z === y || used & bit(z) || !fits(a + 2, z)) continue
        g[a] = x
        g[a + 1] = y
        g[a + 2] = z
        if (!each(used | bit(x) | bit(y) | bit(z))) return
      }
    }
  }

  rowsFor(0, 0, (u0) => {
    rowsFor(1, u0, (u1) => {
      let used = u1
      for (let c = 0; c < SIZE; c++) {
        const d = p.cols[c] - g[c] - g[SIZE + c]
        const cell = 2 * SIZE + c
        if (d < 1 || d > 9 || used & bit(d) || !fits(cell, d)) return true
        used |= bit(d)
        g[cell] = d
      }
      // The columns set the bottom row; it still has to hit its own total
      if (g[6] + g[7] + g[8] === p.rows[2]) out.push([...g])
      return out.length < limit
    })
    return out.length < limit
  })
  return out
}

/** How many grids solve a puzzle, counting no further than the limit */
export const countWays = (p: Pick<Puzzle, 'rows' | 'cols' | 'givens'>, limit = Infinity) => solveAll(p, limit).length

/* ---------- Checking a grid ---------- */

/**
 * Where a row or column stands: still has an empty cell, already past its total with
 * cells to go, full and on its total, or full and off it
 */
export type LineState = 'open' | 'over' | 'ok' | 'off'

export interface Check {
  rows: LineState[]
  cols: LineState[]
  /** Cells whose digit shows up more than once */
  repeats: number[]
  full: boolean
  solved: boolean
}

function lineState(grid: readonly number[], cells: number[], total: number): LineState {
  const sum = cells.reduce((s, i) => s + grid[i], 0)
  if (cells.some((i) => grid[i] === 0)) return sum >= total ? 'over' : 'open'
  return sum === total ? 'ok' : 'off'
}

/** Reads a grid against its puzzle: every line's state, repeated digits, and whether it is solved */
export function checkGrid(p: Pick<Puzzle, 'rows' | 'cols' | 'givens'>, grid: readonly number[]): Check {
  const rows = p.rows.map((t, r) => lineState(grid, rowCells(r), t))
  const cols = p.cols.map((t, c) => lineState(grid, colCells(c), t))
  const where = new Map<number, number[]>()
  grid.forEach((d, i) => d && where.set(d, [...(where.get(d) ?? []), i]))
  const repeats = [...where.values()]
    .filter((cells) => cells.length > 1)
    .flat()
    .sort((a, b) => a - b)
  const full = grid.every((d) => d > 0)
  return { rows, cols, repeats, full, solved: isSolved(p, grid) }
}

/**
 * Whether a grid solves the puzzle: nine cells of whole digits 1 to 9, each once, the
 * placed digits where they were placed and every total hit. How a room checks an answer
 */
export function isSolved(p: Pick<Puzzle, 'rows' | 'cols' | 'givens'>, grid: readonly number[]): boolean {
  if (grid.length !== CELLS || !grid.every((d) => Number.isInteger(d) && d >= 1 && d <= 9)) return false
  if (new Set(grid).size !== CELLS) return false
  if (Object.entries(p.givens).some(([c, d]) => grid[Number(c)] !== d)) return false
  const { rows, cols } = totalsOf(grid)
  return rows.every((t, i) => t === p.rows[i]) && cols.every((t, i) => t === p.cols[i])
}

/** The digits not yet in the grid, low to high */
export const digitsLeft = (grid: readonly number[]) => DIGITS.filter((d) => !grid.includes(d))

/** Puts a digit in a cell, or clears it with 0; placed cells don't change. A digit already elsewhere moves here */
export function place(p: Pick<Puzzle, 'givens'>, grid: readonly number[], cell: number, digit: number): Grid {
  if (p.givens[cell] !== undefined || cell < 0 || cell >= CELLS) return [...grid]
  const out = grid.map((d, i) => (digit !== 0 && d === digit && p.givens[i] === undefined ? 0 : d))
  // A digit placed for you stays where it is: putting it in another cell does nothing
  if (digit !== 0 && out.includes(digit)) return [...grid]
  out[cell] = digit
  return out
}

/* ---------- Scoring ---------- */

/** A solved grid scores 10 */
export const SOLVED_POINTS = 10

/** The most a solved grid in a room can add for speed */
export const ROOM_BONUS = 5

export const pointsFor = (solved: boolean) => (solved ? SOLVED_POINTS : 0)

/**
 * Points in a room: everyone who solves it scores, and a grid adds up to 5 more the
 * sooner it lands, so a quick solve beats a slow one
 */
export function roomPoints(solved: boolean, msTaken: number, roundMs: number): number {
  if (!solved) return 0
  const share = Math.max(0, Math.min(1, 1 - msTaken / roundMs))
  return SOLVED_POINTS + Math.round(ROOM_BONUS * share)
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
