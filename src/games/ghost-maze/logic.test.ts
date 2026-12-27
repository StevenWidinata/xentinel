import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  DEFAULT_OPTIONS,
  DIRS,
  EXIT_POINTS,
  LEVELS,
  MAX_MOVES,
  MIN_POINTS,
  compareWalks,
  distances,
  isOpen,
  isRoundChoice,
  makeMaze,
  mazePoints,
  move,
  readMazeOptions,
  route,
  step,
  validMoves,
  walk,
  writeMazeOptions,
  type Dir,
  type Maze,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 5) >>> 0)

/*
  A hand-made 3 by 3 maze, squares numbered
    0 1 2
    3 4 5
    6 7 8
  with openings 0-1, 1-2, 2-5, 5-4, 4-3, 3-6, 6-7, 7-8: one long snake from 0 to 8.
*/
const N = 1
const E = 2
const S = 4
const W = 8
const snake: Maze = {
  size: 3,
  open: [E, W | E, W | S, E | S, W | E, N | W, N | E, W | E, W],
  start: 0,
  exit: 8,
}

const DELTA: Record<Dir, [number, number]> = { N: [-1, 0], E: [0, 1], S: [1, 0], W: [0, -1] }

describe('the grid', () => {
  it('steps to the square beside, or off the grid at an edge', () => {
    expect(step(3, 4, 'N')).toBe(1)
    expect(step(3, 4, 'E')).toBe(5)
    expect(step(3, 4, 'S')).toBe(7)
    expect(step(3, 4, 'W')).toBe(3)
    expect(step(3, 0, 'N')).toBe(-1)
    expect(step(3, 0, 'W')).toBe(-1)
    expect(step(3, 8, 'E')).toBe(-1)
    expect(step(3, 8, 'S')).toBe(-1)
    // Off the right edge never wraps onto the next row
    expect(step(3, 2, 'E')).toBe(-1)
  })

  it('finds the steps to every square and one shortest way', () => {
    expect(distances(snake, 0)).toEqual([0, 1, 2, 5, 4, 3, 6, 7, 8])
    expect(route(snake, 0, 8)).toEqual([0, 1, 2, 5, 4, 3, 6, 7, 8])
    expect(route(snake, 4, 4)).toEqual([4])
  })
})

describe('walking', () => {
  it('steps through an opening and bumps a wall without moving', () => {
    expect(move(snake, 0, 'E')).toEqual({ at: 1, bump: false })
    expect(move(snake, 0, 'S')).toEqual({ at: 0, bump: true })
    // The outer edge is a wall too
    expect(move(snake, 0, 'N')).toEqual({ at: 0, bump: true })
    expect(move(snake, 0, 'W')).toEqual({ at: 0, bump: true })
  })

  it('replays a walk: where it ended, its bumps, its trail and the walls it hit', () => {
    const w = walk(snake, 'ESEEN')
    // E to 1, S bumps, E to 2, E bumps the edge, N bumps the edge
    expect(w).toEqual({
      at: 2,
      bumps: 3,
      steps: 2,
      reached: false,
      trail: [0, 1, 2],
      hits: [
        { cell: 1, dir: 'S' },
        { cell: 2, dir: 'E' },
        { cell: 2, dir: 'N' },
      ],
    })
  })

  it('counts every bump, the same wall again included', () => {
    expect(walk(snake, 'SSS').bumps).toBe(3)
  })

  it('reaches the exit and ignores anything after it', () => {
    const w = walk(snake, 'EESWWSEE')
    expect(w.reached).toBe(true)
    expect(w.bumps).toBe(0)
    expect(w.steps).toBe(8)
    expect(walk(snake, 'EESWWSEEWWW')).toEqual(w)
  })

  it('lists a square twice when it is walked twice', () => {
    expect(walk(snake, 'EW').trail).toEqual([0, 1, 0])
  })
})

describe('checking moves from a room', () => {
  it('takes real walks, finished or not', () => {
    expect(validMoves(snake, '')).toBe(true)
    expect(validMoves(snake, 'ESEEN')).toBe(true)
    expect(validMoves(snake, 'EESWWSEE')).toBe(true)
  })

  it('refuses other letters, other types, too many moves and moves after the exit', () => {
    expect(validMoves(snake, 'EX')).toBe(false)
    expect(validMoves(snake, 'e')).toBe(false)
    expect(validMoves(snake, 42)).toBe(false)
    expect(validMoves(snake, ['E'])).toBe(false)
    expect(validMoves(snake, 'S'.repeat(MAX_MOVES + 1))).toBe(false)
    expect(validMoves(snake, 'S'.repeat(MAX_MOVES))).toBe(true)
    expect(validMoves(snake, 'EESWWSEEW')).toBe(false)
  })
})

describe('scoring', () => {
  it('gives 10 less a point a bump for reaching the exit, never below 2', () => {
    expect(mazePoints('shallow', true, 0)).toBe(EXIT_POINTS)
    expect(mazePoints('shallow', true, 3)).toBe(7)
    expect(mazePoints('shallow', true, 8)).toBe(MIN_POINTS)
    expect(mazePoints('shallow', true, 40)).toBe(MIN_POINTS)
  })
  it('forgives more bumps in a bigger maze', () => {
    expect([0, 1, 2, 3, 6].map((b) => mazePoints('mid', true, b))).toEqual([10, 10, 9, 9, 7])
    expect([0, 2, 3, 10].map((b) => mazePoints('deep', true, b))).toEqual([10, 10, 9, 7])
    expect(mazePoints('deep', true, 200)).toBe(MIN_POINTS)
  })

  it('gives nothing when the clock ran out first, however few the bumps', () => {
    expect(mazePoints('deep', false, 0)).toBe(0)
  })

  it('ranks out of the maze first, then fewest bumps, then quickest', () => {
    const walks = [
      { name: 'stuck', reached: false, bumps: 0, ms: 1000 },
      { name: 'slow', reached: true, bumps: 2, ms: 50000 },
      { name: 'bumpy', reached: true, bumps: 5, ms: 9000 },
      { name: 'quick', reached: true, bumps: 2, ms: 20000 },
      { name: 'lost', reached: false, bumps: 9, ms: 1000 },
    ]
    expect([...walks].sort(compareWalks).map((w) => w.name)).toEqual(['quick', 'slow', 'bumpy', 'stuck', 'lost'])
  })
})

describe('dealing a maze', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 30)) expect(makeMaze(depth, s)).toEqual(makeMaze(depth, s))
  })

  it('differs from seed to seed', () => {
    const mazes = new Set(SEEDS.slice(0, 50).map((s) => JSON.stringify(makeMaze('mid', s))))
    expect(mazes.size).toBeGreaterThan(45)
  })

  it('fits the depth, keeps its walls consistent, and lets every square be reached', () => {
    const problems: string[] = []
    for (const depth of DEPTHS) {
      const { size, loops, route: [lo, hi] } = LEVELS[depth]
      for (const s of SEEDS) {
        const m = makeMaze(depth, s)
        const where = `${depth} ${s}`
        if (m.size !== size || m.open.length !== size * size) problems.push(`${where}: grid`)

        // An opening on one side is an opening on the other, and never through the outer edge
        for (let cell = 0; cell < size * size; cell++) {
          for (const dir of DIRS) {
            const next = step(size, cell, dir)
            if (next < 0) {
              if (isOpen(m, cell, dir)) problems.push(`${where}: open edge at ${cell}${dir}`)
              continue
            }
            const back = DIRS.find((d) => DELTA[d][0] === -DELTA[dir][0] && DELTA[d][1] === -DELTA[dir][1])!
            if (isOpen(m, cell, dir) !== isOpen(m, next, back)) problems.push(`${where}: one-sided wall at ${cell}${dir}`)
          }
        }

        // A carved maze has one opening fewer than its squares; each loop adds one
        const openings = m.open.reduce((a, bits) => a + DIRS.filter((d) => bits & { N, E, S, W }[d]).length, 0) / 2
        if (openings !== size * size - 1 + loops) problems.push(`${where}: ${openings} openings`)

        const dist = distances(m, m.start)
        if (dist.some((x) => x < 0)) problems.push(`${where}: a square can't be reached`)

        const corners = [0, size - 1, size * size - size, size * size - 1]
        if (!corners.includes(m.start)) problems.push(`${where}: start ${m.start} not a corner`)
        const r = Math.floor(m.exit / size)
        const c = m.exit % size
        if (!(r === 0 || c === 0 || r === size - 1 || c === size - 1)) problems.push(`${where}: exit ${m.exit} not on the edge`)
        if (dist[m.exit] < lo || dist[m.exit] > hi) problems.push(`${where}: route ${dist[m.exit]}`)
        if (route(m, m.start, m.exit).length !== dist[m.exit] + 1) problems.push(`${where}: route length`)
      }
    }
    expect(problems).toEqual([])
  })

  it('can be walked out of along its route with no bumps', () => {
    const problems: string[] = []
    for (const depth of DEPTHS) {
      for (const s of SEEDS.slice(0, 100)) {
        const m = makeMaze(depth, s)
        const way = route(m, m.start, m.exit)
        const moves = way
          .slice(1)
          .map((cell, i) => DIRS.find((d) => step(m.size, way[i], d) === cell)!)
          .join('')
        const w = walk(m, moves)
        if (!w.reached || w.bumps !== 0 || !validMoves(m, moves)) problems.push(`${depth} ${s}`)
      }
    }
    expect(problems).toEqual([])
  })
})

describe('options', () => {
  it('reads the time, falling back to the default', () => {
    expect(readMazeOptions({ time: '90' })).toEqual({ time: 90 })
    expect(readMazeOptions({ time: '75' })).toEqual(DEFAULT_OPTIONS)
    expect(readMazeOptions({ time: null })).toEqual(DEFAULT_OPTIONS)
    expect(readMazeOptions(undefined)).toEqual(DEFAULT_OPTIONS)
  })

  it('writes the choices back as strings that read the same', () => {
    expect(readMazeOptions(writeMazeOptions({ time: 45 }))).toEqual({ time: 45 })
  })

  it('knows the round choices', () => {
    expect(isRoundChoice(5)).toBe(true)
    expect(isRoundChoice(4)).toBe(false)
  })
})
