import type { Dice } from '../buzz-rush/tools'

/*
  The board of Floe Gambit: 4 floes wide and 7 long, a side's home row at each end. Each
  side has a leader and three penguins that move their own way:

  - the leader steps one floe in any direction;
  - the glider slides one or two floes straight, but not past another penguin;
  - the skater slides one or two floes diagonally, but not past another penguin;
  - the hopper jumps two floes one way and one to the side, over anything.

  Moving onto a rival takes it off the board. A side wins by taking the rival's leader, or
  by bringing its own leader to the rival's home row.

  Floes count along each row from side 0's home. Moves are earned by answering, so there
  are no turns: the same side may move several times running.
*/

export const COLS = 4
export const ROWS = 7

export type Side = 0 | 1
export const rivalOf = (s: Side): Side => (s === 0 ? 1 : 0)

export const RANKS = ['leader', 'glider', 'skater', 'hopper'] as const
export type Rank = (typeof RANKS)[number]
export interface Piece {
  side: Side
  rank: Rank
}
/** What stands on each floe */
export type Position = readonly (Piece | null)[]
export interface Move {
  from: number
  to: number
}

const HOME: readonly Rank[] = ['glider', 'leader', 'hopper', 'skater']

/** Both sides at home, each seeing the same line-up from its own end */
export function startPosition(): Position {
  const board: (Piece | null)[] = Array(COLS * ROWS).fill(null)
  HOME.forEach((rank, c) => {
    board[c] = { side: 0, rank }
    board[board.length - 1 - c] = { side: 1, rank }
  })
  return board
}

type Step = readonly [number, number]
const STRAIGHT: readonly Step[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
]
const DIAGONAL: readonly Step[] = [
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
]
const HOPS: readonly Step[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
]
/** Which way each rank goes, and how many floes along it */
export const WAYS: Record<Rank, { steps: readonly Step[]; reach: number }> = {
  leader: { steps: [...STRAIGHT, ...DIAGONAL], reach: 1 },
  glider: { steps: STRAIGHT, reach: 2 },
  skater: { steps: DIAGONAL, reach: 2 },
  hopper: { steps: HOPS, reach: 1 },
}

/** Every floe a penguin can move to */
export function reaches(p: Position, from: number): number[] {
  const piece = p[from]
  if (!piece) return []
  const { steps, reach } = WAYS[piece.rank]
  const out: number[] = []
  for (const [dc, dr] of steps) {
    let c = from % COLS
    let r = Math.floor(from / COLS)
    for (let i = 0; i < reach; i++) {
      c += dc
      r += dr
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) break
      const to = r * COLS + c
      const there = p[to]
      if (there?.side !== piece.side) out.push(to)
      if (there) break
    }
  }
  return out
}

export const movesOf = (p: Position, side: Side): Move[] => p.flatMap((x, from) => (x?.side === side ? reaches(p, from).map((to) => ({ from, to })) : []))
export const canMove = (p: Position, side: Side, m: Move) => p[m.from]?.side === side && reaches(p, m.from).includes(m.to)

/** The board after a move. The move must be one that can be made */
export function moved(p: Position, m: Move): Position {
  const out = [...p]
  out[m.to] = p[m.from]
  out[m.from] = null
  return out
}

export type Win = { side: Side; how: 'taken' | 'edge' }

/** Who has won, if anyone */
export function winOf(p: Position): Win | null {
  const at = [-1, -1]
  p.forEach((x, i) => {
    if (x?.rank === 'leader') at[x.side] = i
  })
  if (at[1] < 0) return { side: 0, how: 'taken' }
  if (at[0] < 0) return { side: 1, how: 'taken' }
  if (at[0] >= COLS * (ROWS - 1)) return { side: 0, how: 'edge' }
  if (at[1] < COLS) return { side: 1, how: 'edge' }
  return null
}

export const countOf = (p: Position, side: Side) => p.filter((x) => x?.side === side).length

/** Who is ahead when the questions run out: more penguins left, or nobody */
export function aheadOf(p: Position): Side | null {
  const d = countOf(p, 0) - countOf(p, 1)
  return d > 0 ? 0 : d < 0 ? 1 : null
}

/* ---------- A move for the computer ---------- */

const WORTH: Record<Rank, number> = { leader: 0, glider: 5, hopper: 5, skater: 3 }
const WIN = 1000

/** How good a board is for a side */
function valueOf(p: Position, side: Side): number {
  let v = 0
  for (let i = 0; i < p.length; i++) {
    const x = p[i]
    if (!x) continue
    const r = Math.floor(i / COLS)
    const along = x.side === 0 ? r : ROWS - 1 - r
    // A leader's way to the far row counts more the closer it gets
    const worth = WORTH[x.rank] + (x.rank === 'leader' ? along * along * 0.12 : along * 0.15)
    v += x.side === side ? worth : -worth
  }
  return v
}

/**
 * How good a board is when either side may be the next to move. `odds` is how likely this
 * side is to earn it: each step weighs its best move against the rival's
 */
function outlook(p: Position, side: Side, odds: number, ahead: number): number {
  const w = winOf(p)
  // Sooner is better, for a win and for putting off a loss
  if (w) return (w.side === side ? 1 : -1) * (WIN + ahead)
  if (ahead === 0) return valueOf(p, side)
  let best = -Infinity
  for (const m of movesOf(p, side)) best = Math.max(best, outlook(moved(p, m), side, odds, ahead - 1))
  let worst = Infinity
  for (const m of movesOf(p, rivalOf(side))) worst = Math.min(worst, outlook(moved(p, m), side, odds, ahead - 1))
  const still = valueOf(p, side)
  return odds * (best === -Infinity ? still : best) + (1 - odds) * (worst === Infinity ? still : worst)
}

/** The best move looking `ahead` earned moves past it, picked at random among the near equals. Null when none can be made */
export function bestMove(p: Position, side: Side, ahead: number, d: Dice, odds = 0.5): Move | null {
  const rated = movesOf(p, side).map((m) => ({ m, v: outlook(moved(p, m), side, odds, ahead) }))
  if (!rated.length) return null
  const top = Math.max(...rated.map((x) => x.v))
  return d.pick(rated.filter((x) => x.v >= top - 0.05)).m
}
