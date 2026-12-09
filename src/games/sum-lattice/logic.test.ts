import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  CELLS,
  DEEP_WAYS,
  DEFAULT_OPTIONS,
  GIVENS,
  ROOM_BONUS,
  SOLVED_POINTS,
  checkGrid,
  colOf,
  countWays,
  digitsLeft,
  isSolved,
  makePuzzle,
  place,
  pointsFor,
  readLatticeOptions,
  roomPoints,
  rowOf,
  solveAll,
  startGrid,
  totalsOf,
  writeLatticeOptions,
  type Puzzle,
} from './logic'

/** Every order of 1 to 9: all 362 880 grids */
function orders(): number[][] {
  const out: number[][] = []
  const a = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  const go = (k: number) => {
    if (k === a.length) return void out.push([...a])
    for (let i = k; i < a.length; i++) {
      ;[a[k], a[i]] = [a[i], a[k]]
      go(k + 1)
      ;[a[k], a[i]] = [a[i], a[k]]
    }
  }
  go(0)
  return out
}

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const seeds = (n: number) => Array.from({ length: n }, (_, i) => (0x5a11 + Math.imul(i, 0x9e3779b9)) >>> 0)

/* Every row and column on 15, with 8 placed bottom right. The magic square
     2 7 6
     9 5 1
     4 3 8
   solves it, and so does its mirror, but with no diagonals to hit there are more */
const MAGIC: Puzzle = {
  rows: [15, 15, 15],
  cols: [15, 15, 15],
  givens: { 8: 8 },
  solution: [2, 7, 6, 9, 5, 1, 4, 3, 8],
}

describe('options', () => {
  it('falls back to the defaults for anything unreadable', () => {
    expect(readLatticeOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(readLatticeOptions({ time: '61' })).toEqual(DEFAULT_OPTIONS)
    expect(readLatticeOptions({ time: '' })).toEqual(DEFAULT_OPTIONS)
    expect(readLatticeOptions({ time: null })).toEqual(DEFAULT_OPTIONS)
  })

  it('reads back what it writes', () => {
    for (const time of [60, 90, 120, 180] as const) {
      expect(writeLatticeOptions({ time })).toEqual({ time: String(time) })
      expect(readLatticeOptions(writeLatticeOptions({ time }))).toEqual({ time })
    }
  })
})

describe('makePuzzle', () => {
  it('deals the same puzzle from the same seed', () => {
    for (const depth of DEPTHS) expect(makePuzzle(depth, 1234)).toEqual(makePuzzle(depth, 1234))
  })

  it('deals different puzzles from different seeds', () => {
    const seen = new Set(seeds(50).map((s) => makePuzzle('mid', s).solution.join('')))
    expect(seen.size).toBeGreaterThan(45)
  })

  it('reads its totals from a grid of 1 to 9, each once', () => {
    for (const depth of DEPTHS)
      for (const seed of seeds(100)) {
        const p = makePuzzle(depth, seed)
        expect([...p.solution].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
        expect(totalsOf(p.solution)).toEqual({ rows: p.rows, cols: p.cols })
        expect(p.rows.reduce((a, b) => a + b)).toBe(45)
        expect(p.cols.reduce((a, b) => a + b)).toBe(45)
        expect(isSolved(p, p.solution)).toBe(true)
      }
  })

  it('places as many digits as the depth says, taken from its own grid', () => {
    for (const depth of DEPTHS)
      for (const seed of seeds(100)) {
        const p = makePuzzle(depth, seed)
        const cells = Object.keys(p.givens).map(Number)
        expect(cells).toHaveLength(GIVENS[depth])
        for (const c of cells) expect(p.givens[c]).toBe(p.solution[c])
      }
  })

  it('spreads three placed digits over every row and column', () => {
    for (const seed of seeds(100)) {
      const cells = Object.keys(makePuzzle('shallow', seed).givens).map(Number)
      expect(new Set(cells.map(rowOf)).size).toBe(3)
      expect(new Set(cells.map(colOf)).size).toBe(3)
    }
  })

  it('leaves few ways in at deep', () => {
    for (const seed of seeds(200)) expect(countWays(makePuzzle('deep', seed))).toBeLessThanOrEqual(DEEP_WAYS)
  })
})

describe('solveAll', () => {
  it('finds every way in, and only grids that work', () => {
    const ways = solveAll(MAGIC)
    expect(ways).toContainEqual(MAGIC.solution)
    expect(ways).toContainEqual([2, 9, 4, 7, 5, 3, 6, 1, 8])
    for (const g of ways) expect(isSolved(MAGIC, g)).toBe(true)
    expect(new Set(ways.map((g) => g.join(''))).size).toBe(ways.length)
  })

  // Every order of 1 to 9 is a heavy run: it can pass 5 seconds while other test files share the machine
  it('finds the same grids as trying every order of 1 to 9', () => {
    // Every order, filed under its totals, so each puzzle only checks the orders that hit them
    const byTotals = new Map<string, number[][]>()
    for (const g of orders()) {
      const { rows, cols } = totalsOf(g)
      const key = [...rows, ...cols].join()
      byTotals.set(key, [...(byTotals.get(key) ?? []), g])
    }
    const brute = (p: Pick<Puzzle, 'rows' | 'cols' | 'givens'>) =>
      (byTotals.get([...p.rows, ...p.cols].join()) ?? [])
        .filter((g) => isSolved(p, g))
        .map((g) => g.join(''))
        .sort()
    const puzzles = [MAGIC, { ...MAGIC, givens: {} }, ...DEPTHS.flatMap((d) => seeds(3).map((s) => makePuzzle(d, s)))]
    for (const p of puzzles) expect(solveAll(p).map((g) => g.join('')).sort()).toEqual(brute(p))
    // 72 grids keep every row and column on 15, and 8 of them have 8 bottom right
    expect(countWays({ ...MAGIC, givens: {} })).toBe(72)
    expect(countWays(MAGIC)).toBe(8)
  }, 30000)

  it('stops counting at the limit', () => {
    expect(countWays({ ...MAGIC, givens: {} }, 3)).toBe(3)
  })

  it('always finds the grid a puzzle was made from', () => {
    for (const depth of DEPTHS)
      for (const seed of seeds(60)) {
        const p = makePuzzle(depth, seed)
        expect(solveAll(p)).toContainEqual(p.solution)
      }
  })
})

describe('checkGrid', () => {
  it('starts on the placed digits with every line open', () => {
    const g = startGrid(MAGIC)
    expect(g).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 8])
    const c = checkGrid(MAGIC, g)
    expect(c.rows).toEqual(['open', 'open', 'open'])
    expect(c.cols).toEqual(['open', 'open', 'open'])
    expect(c).toMatchObject({ repeats: [], full: false, solved: false })
  })

  it('marks a line past its total before it is full', () => {
    // 9 + 7 is already past 15 with a cell to go
    const c = checkGrid(MAGIC, [9, 7, 0, 0, 0, 0, 0, 0, 8])
    expect(c.rows[0]).toBe('over')
    expect(c.cols[0]).toBe('open')
  })

  it('marks full lines on or off their totals', () => {
    const c = checkGrid(MAGIC, [2, 7, 6, 9, 5, 3, 0, 0, 8])
    expect(c.rows).toEqual(['ok', 'off', 'open'])
  })

  it('finds repeated digits', () => {
    expect(checkGrid(MAGIC, [5, 0, 0, 0, 5, 0, 0, 0, 8]).repeats).toEqual([0, 4])
  })

  it('counts any grid that works, not only the one the puzzle came from', () => {
    const other = [2, 9, 4, 7, 5, 3, 6, 1, 8]
    expect(other).not.toEqual(MAGIC.solution)
    expect(checkGrid(MAGIC, other)).toMatchObject({ full: true, solved: true, repeats: [] })
  })
})

describe('isSolved', () => {
  it('turns down a grid that moves a placed digit', () => {
    // A magic square that works on its totals, but with 2 where 8 was placed
    expect(isSolved(MAGIC, [8, 1, 6, 3, 5, 7, 4, 9, 2])).toBe(false)
    expect(isSolved({ ...MAGIC, givens: {} }, [8, 1, 6, 3, 5, 7, 4, 9, 2])).toBe(true)
  })

  it('turns down grids that are short, repeat a digit or hold anything but 1 to 9', () => {
    const p = { ...MAGIC, givens: {} }
    expect(isSolved(p, [2, 7, 6, 9, 5, 1, 4, 3])).toBe(false)
    expect(isSolved(p, [5, 5, 5, 5, 5, 5, 5, 5, 5])).toBe(false)
    expect(isSolved(p, [2, 7, 6, 9, 5, 1, 4, 3, 8.5])).toBe(false)
    expect(isSolved(p, [2, 7, 6, 9, 5, 1, 4, 3, 0])).toBe(false)
    // Every digit once but off the totals
    expect(isSolved(p, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe(false)
  })
})

describe('place', () => {
  it('puts a digit in and clears it with 0', () => {
    const g = place(MAGIC, startGrid(MAGIC), 0, 2)
    expect(g[0]).toBe(2)
    expect(place(MAGIC, g, 0, 0)[0]).toBe(0)
  })

  it('moves a digit already in another cell', () => {
    const g = place(MAGIC, place(MAGIC, startGrid(MAGIC), 0, 2), 4, 2)
    expect(g[0]).toBe(0)
    expect(g[4]).toBe(2)
  })

  it('never changes or copies a placed digit', () => {
    const g = startGrid(MAGIC)
    expect(place(MAGIC, g, 8, 3)).toEqual(g)
    expect(place(MAGIC, g, 0, 8)).toEqual(g)
    expect(place(MAGIC, g, CELLS, 3)).toEqual(g)
  })

  it('lists the digits still to place', () => {
    expect(digitsLeft(startGrid(MAGIC))).toEqual([1, 2, 3, 4, 5, 6, 7, 9])
    expect(digitsLeft(MAGIC.solution)).toEqual([])
  })
})

describe('scoring', () => {
  it('scores a solved grid and nothing else', () => {
    expect(pointsFor(true)).toBe(SOLVED_POINTS)
    expect(pointsFor(false)).toBe(0)
  })

  it('adds up to the speed bonus in a room, less the slower it lands', () => {
    expect(roomPoints(true, 0, 90000)).toBe(SOLVED_POINTS + ROOM_BONUS)
    expect(roomPoints(true, 45000, 90000)).toBe(SOLVED_POINTS + Math.round(ROOM_BONUS / 2))
    expect(roomPoints(true, 90000, 90000)).toBe(SOLVED_POINTS)
    expect(roomPoints(true, 120000, 90000)).toBe(SOLVED_POINTS)
    expect(roomPoints(false, 0, 90000)).toBe(0)
    expect(roomPoints(true, 10000, 90000)).toBeGreaterThan(roomPoints(true, 60000, 90000))
  })
})
