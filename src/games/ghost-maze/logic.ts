import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'

/*
  Ghost Maze: a maze whose walls can't be seen. The player sees only the start, the exit and
  the squares they have walked, and moves one square at a time. A move into a wall is a bump:
  the player stays put and the wall lights up for a moment, then fades, so the way through is
  learned only by remembering the bumps.

  Reaching the exit scores 10, less 1 for every bump, never below 2. A clock that runs out
  first scores nothing. In rooms every phone walks the same maze on its own, ranked by
  reaching the exit, then fewest bumps, then time.

  Pure and seeded like the other games, so every phone in a room deals the same maze. A walk
  is kept as the moves made, one letter each, so the host can replay it and check it.
*/

/* ---------- Grid ---------- */

export type Dir = 'N' | 'E' | 'S' | 'W'
export const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W']

/** One bit per side of a square; a set bit is an opening */
const BIT: Record<Dir, number> = { N: 1, E: 2, S: 4, W: 8 }
const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' }

export interface Maze {
  /** The grid is size by size, squares numbered row by row from the top left */
  size: number
  /** Per square, its open sides as bits: N 1, E 2, S 4, W 8 */
  open: number[]
  start: number
  exit: number
}

/** The square one step away in a direction, or -1 off the grid */
export function step(size: number, cell: number, dir: Dir): number {
  const r = Math.floor(cell / size)
  const c = cell % size
  if (dir === 'N') return r > 0 ? cell - size : -1
  if (dir === 'S') return r < size - 1 ? cell + size : -1
  if (dir === 'E') return c < size - 1 ? cell + 1 : -1
  return c > 0 ? cell - 1 : -1
}

/** Whether a square's side is open; the outer edge never is */
export const isOpen = (maze: Pick<Maze, 'open'>, cell: number, dir: Dir) => (maze.open[cell] & BIT[dir]) !== 0

/* ---------- Depth ---------- */

interface Level {
  size: number
  /** Extra openings knocked through after the maze is carved, so there is more than one way */
  loops: number
  /** How many steps the shortest way from start to exit takes, at least and at most */
  route: [number, number]
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { size: 5, loops: 3, route: [6, 10] },
  mid: { size: 6, loops: 2, route: [9, 14] },
  deep: { size: 7, loops: 1, route: [13, 20] },
}

/* ---------- Scoring ---------- */

/** Reaching the exit with no bumps */
export const EXIT_POINTS = 10
/** Reaching the exit never scores less than this, however many bumps */
export const MIN_POINTS = 2

/**
 * How many bumps cost a point. A bigger maze can't be learnt without more of them: even a
 * player who never forgets a wall bumps about 3, 6 and 10 times
 */
export const BUMPS_PER_POINT: Record<Depth, number> = { shallow: 1, mid: 2, deep: 3 }

/** Points for a walk: 10 less a point per 1, 2 or 3 bumps by depth, at least 2, when it reached the exit; else nothing */
export const mazePoints = (depth: Depth, reached: boolean, bumps: number) =>
  reached ? Math.max(MIN_POINTS, EXIT_POINTS - Math.floor(bumps / BUMPS_PER_POINT[depth])) : 0

/* ---------- Options ---------- */

/** Seconds to find the way out */
export const TIME_CHOICES = [45, 60, 90] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 60

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

export interface MazeOptions {
  time: Time
}

export const DEFAULT_OPTIONS: MazeOptions = { time: DEFAULT_TIME }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readMazeOptions(raw: Partial<Record<string, string | null>> | undefined): MazeOptions {
  const time = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(time) ? (time as Time) : DEFAULT_TIME }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeMazeOptions = (o: MazeOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Routes ---------- */

/** Steps from a square to every square, walking only through openings */
export function distances(maze: Pick<Maze, 'size' | 'open'>, from: number): number[] {
  const dist = Array(maze.size * maze.size).fill(-1)
  dist[from] = 0
  const queue = [from]
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]
    for (const dir of DIRS) {
      if (!isOpen(maze, cell, dir)) continue
      const next = step(maze.size, cell, dir)
      if (dist[next] < 0) {
        dist[next] = dist[cell] + 1
        queue.push(next)
      }
    }
  }
  return dist
}

/** One shortest way between two squares, both ends included */
export function route(maze: Pick<Maze, 'size' | 'open'>, from: number, to: number): number[] {
  const dist = distances(maze, to)
  const way = [from]
  let cell = from
  while (cell !== to) {
    // Of the open sides, the first that brings the exit a step closer
    const dir = DIRS.find((d) => isOpen(maze, cell, d) && dist[step(maze.size, cell, d)] === dist[cell] - 1)!
    cell = step(maze.size, cell, dir)
    way.push(cell)
  }
  return way
}

/* ---------- Dealing ---------- */

const onEdge = (size: number, cell: number) => {
  const r = Math.floor(cell / size)
  const c = cell % size
  return r === 0 || c === 0 || r === size - 1 || c === size - 1
}

/**
 * Deals a maze from a seed: the same seed and depth give the same maze on every phone. It is
 * carved by a random walk that backs up from dead ends, so every square can be reached, then
 * a few extra openings make loops. The start is a corner; the exit is a square on the edge
 * whose shortest way from the start fits the depth
 */
export function makeMaze(depth: Depth, seed: number): Maze {
  const d = dice(seed)
  const { size, loops, route: [lo, hi] } = LEVELS[depth]
  const n = size * size
  for (;;) {
    const open: number[] = Array(n).fill(0)
    const corners = [0, size - 1, n - size, n - 1]
    const start = d.pick(corners)

    // Carve: from the start, step into an unvisited neighbour; at a dead end, back up
    const seen = new Set([start])
    const stack = [start]
    while (stack.length) {
      const cell = stack[stack.length - 1]
      const fresh = DIRS.filter((dir) => {
        const next = step(size, cell, dir)
        return next >= 0 && !seen.has(next)
      })
      if (!fresh.length) {
        stack.pop()
        continue
      }
      const dir = d.pick(fresh)
      const next = step(size, cell, dir)
      open[cell] |= BIT[dir]
      open[next] |= BIT[OPPOSITE[dir]]
      seen.add(next)
      stack.push(next)
    }

    // Loops: knock through walls between two squares inside the grid
    let made = 0
    for (let tries = 0; made < loops && tries < 200; tries++) {
      const cell = d.int(0, n - 1)
      const dir = d.pick(DIRS)
      const next = step(size, cell, dir)
      if (next < 0 || open[cell] & BIT[dir]) continue
      open[cell] |= BIT[dir]
      open[next] |= BIT[OPPOSITE[dir]]
      made++
    }

    const dist = distances({ size, open }, start)
    const exits = Array.from({ length: n }, (_, c) => c).filter((c) => onEdge(size, c) && dist[c] >= lo && dist[c] <= hi)
    if (!exits.length) continue
    return { size, open, start, exit: d.pick(exits) }
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Walking ---------- */

export interface Move {
  /** Where the player is after the move */
  at: number
  /** The move ran into a wall, so the player stayed put */
  bump: boolean
}

/** One move: a step through an opening, or a bump against a wall (the outer edge included) */
export function move(maze: Maze, at: number, dir: Dir): Move {
  return isOpen(maze, at, dir) ? { at: step(maze.size, at, dir), bump: false } : { at, bump: true }
}

export interface Walk {
  at: number
  bumps: number
  /** Moves that went somewhere */
  steps: number
  reached: boolean
  /** Every square stood on, in order, the start first; a square walked twice is listed twice */
  trail: number[]
  /** Every wall bumped, as the square bumped from and the side, in order */
  hits: { cell: number; dir: Dir }[]
}

/** Replays a walk from the start. Moves after the exit is reached are ignored */
export function walk(maze: Maze, moves: string): Walk {
  let at = maze.start
  let bumps = 0
  const trail = [at]
  const hits: Walk['hits'] = []
  for (const ch of moves) {
    if (at === maze.exit) break
    const dir = ch as Dir
    const m = move(maze, at, dir)
    if (m.bump) {
      bumps++
      hits.push({ cell: at, dir })
    } else {
      at = m.at
      trail.push(at)
    }
  }
  return { at, bumps, steps: trail.length - 1, reached: at === maze.exit, trail, hits }
}

/** The most moves a walk sent from a room may hold */
export const MAX_MOVES = 600

/** Whether moves sent from a room could be real: only N, E, S and W, not too many, none after the exit */
export function validMoves(maze: Maze, moves: unknown): moves is string {
  if (typeof moves !== 'string' || moves.length > MAX_MOVES || !/^[NESW]*$/.test(moves)) return false
  const w = walk(maze, moves)
  return !w.reached || w.steps + w.bumps === moves.length
}

/* ---------- Ranking ---------- */

export interface Result {
  reached: boolean
  bumps: number
  ms: number
}

/** Orders walks for a room: out of the maze first, then fewest bumps, then quickest */
export function compareWalks(a: Result, b: Result): number {
  if (a.reached !== b.reached) return a.reached ? -1 : 1
  if (a.bumps !== b.bumps) return a.bumps - b.bumps
  return a.ms - b.ms
}
