import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  CELLS,
  DEFAULT_OPTIONS,
  LEVELS,
  PERFECT_BONUS,
  SIZE,
  around,
  best,
  check,
  colOf,
  isRoundChoice,
  makeField,
  readFloeOptions,
  roomPoints,
  rowOf,
  sides,
  validFilled,
  writeFloeOptions,
  type Field,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 7) >>> 0)

/** A hand-made field: floes given as [row, column] cells */
const fieldOf = (...floes: [number, number][][]): Field => {
  const fs = floes.map((f) => f.map(([r, k]) => r * SIZE + k).sort((a, b) => a - b))
  return { size: SIZE, floes: fs, cells: fs.flat().sort((a, b) => a - b), lookMs: 4000 }
}
const at = (r: number, k: number) => r * SIZE + k

describe('the grid', () => {
  it('finds the cells beside one, and around it, without leaving the grid', () => {
    expect(sides(at(0, 0)).sort((a, b) => a - b)).toEqual([at(0, 1), at(1, 0)])
    expect(sides(at(5, 5))).toHaveLength(4)
    expect(around(at(0, 0))).toHaveLength(3)
    expect(around(at(11, 5))).toHaveLength(5)
    expect(around(at(5, 5))).toHaveLength(8)
    expect([rowOf(at(3, 7)), colOf(at(3, 7))]).toEqual([3, 7])
  })

  it('works on a smaller grid too', () => {
    // On an 8 by 8 grid, cell 7 is the top right corner and 63 the bottom right
    expect(sides(7, 8).sort((a, b) => a - b)).toEqual([6, 15])
    expect(around(63, 8).sort((a, b) => a - b)).toEqual([54, 55, 62])
    expect([rowOf(20, 8), colOf(20, 8)]).toEqual([2, 4])
  })
})

describe('dealing a field', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 20)) expect(makeField(depth, s)).toEqual(makeField(depth, s))
  })

  it('has the depth’s floes, each its size, and shows them for the depth’s time', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const f = makeField(depth, s)
        expect(f.floes.map((x) => x.length).sort()).toEqual([...LEVELS[depth].sizes].sort())
        expect(f.cells).toHaveLength(LEVELS[depth].sizes.reduce((a, b) => a + b, 0))
        expect(f.lookMs).toBe(LEVELS[depth].lookMs)
        expect(f.size).toBe(LEVELS[depth].grid)
      }
  })

  it('is kinder the shallower it goes: a smaller grid, fewer and smaller floes, a longer look', () => {
    expect(DEPTHS.map((d) => LEVELS[d].grid)).toEqual([8, 10, 12])
    expect(DEPTHS.map((d) => LEVELS[d].lookMs)).toEqual([8000, 6000, 5000])
    expect(DEPTHS.map((d) => LEVELS[d].sizes.length)).toEqual([2, 3, 4])
    expect(Math.max(...DEPTHS.flatMap((d) => LEVELS[d].sizes))).toBeLessThanOrEqual(4)
    expect(LEVELS.deep.grid).toBe(SIZE)
  })

  it('makes every floe one joined shape, on the grid', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS)
        for (const floe of makeField(depth, s).floes) {
          const g = LEVELS[depth].grid
          expect(floe.every((c) => c >= 0 && c < g * g)).toBe(true)
          const reached = new Set([floe[0]])
          for (let k = 0; k < floe.length; k++) for (const c of floe) if (reached.has(c)) for (const n of sides(c, g)) if (floe.includes(n)) reached.add(n)
          expect(reached.size).toBe(floe.length)
        }
  })

  it('never lets two floes overlap or touch, even corner to corner', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const { floes, size } = makeField(depth, s)
        // Each cell's floe; a cell on or beside another floe is a clash. One expect per field keeps this quick
        const owner = new Map<number, number>()
        floes.forEach((f, i) => f.forEach((c) => owner.set(c, i)))
        const clashes = floes.flatMap((f, i) => f.flatMap((c) => [c, ...around(c, size)].filter((n) => owner.has(n) && owner.get(n) !== i)))
        expect(clashes, `${depth} seed ${s}`).toEqual([])
      }
  })

  it('deals shapes of many kinds and spreads them over the grid', () => {
    const shapes = new Set<string>()
    const rows = new Set<number>()
    for (const s of SEEDS.slice(0, 100))
      for (const floe of makeField('deep', s).floes) {
        const r0 = Math.min(...floe.map(rowOf))
        const k0 = Math.min(...floe.map(colOf))
        shapes.add(floe.map((c) => `${rowOf(c) - r0},${colOf(c) - k0}`).join(' '))
        floe.forEach((c) => rows.add(rowOf(c)))
      }
    expect(shapes.size).toBeGreaterThan(20)
    expect(rows.size).toBe(SIZE)
  })
})

describe('checking a rebuild', () => {
  // An L of three and a domino, far apart
  const f = fieldOf(
    [
      [2, 2],
      [3, 2],
      [3, 3],
    ],
    [
      [8, 8],
      [8, 9],
    ],
  )

  it('scores 2 a cell and 5 more for a perfect grid', () => {
    const c = check(f, f.cells)
    expect(c.perfect).toBe(true)
    expect(c.points).toBe(5 * 2 + PERFECT_BONUS)
    expect(best(f)).toBe(c.points)
  })

  it('gives 1 for a cell one step off a missed floe cell, and marks which cell it stood for', () => {
    // The domino put one row low
    const c = check(f, [at(2, 2), at(3, 2), at(3, 3), at(9, 8), at(9, 9)])
    expect(c.exact).toHaveLength(3)
    expect(c.near).toEqual([
      [at(9, 8), at(8, 8)],
      [at(9, 9), at(8, 9)],
    ])
    expect(c.wrong).toEqual([])
    expect(c.perfect).toBe(false)
    expect(c.points).toBe(3 * 2 + 2)
  })

  it('lets each missed cell be stood for once, so a crowd of guesses around one cell does not pay', () => {
    const lone = fieldOf([
      [5, 5],
      [5, 6],
    ])
    const c = check(lone, [at(4, 5), at(6, 5), at(5, 4), at(4, 6)])
    expect(c.near).toHaveLength(2)
    expect(c.wrong).toHaveLength(2)
    expect(c.points).toBe(2 - 2)
  })

  it('matches near misses as generously as it can', () => {
    // (4,4) could stand for (4,5) or (5,4); (4,6) only for (4,5). First come, first served
    // would give (4,5) to (4,4) and leave (4,6) wrong; the matching moves (4,4) on to (5,4)
    const two = fieldOf([[4, 5]], [[5, 4]])
    const c = check(two, [at(4, 4), at(4, 6)])
    expect(c.near).toEqual([
      [at(4, 4), at(5, 4)],
      [at(4, 6), at(4, 5)],
    ])
    expect(c.wrong).toEqual([])
  })

  it('does not count a filled floe cell as a near miss for its neighbour', () => {
    const c = check(f, [at(2, 2)])
    expect(c.exact).toEqual([at(2, 2)])
    expect(c.near).toEqual([])
    expect(c.missed).toHaveLength(4)
  })

  it('costs 1 for every other wrong cell, but never takes a round below nothing', () => {
    const c = check(f, [at(0, 11), at(11, 0), at(6, 6)])
    expect(c.wrong).toHaveLength(3)
    expect(c.points).toBe(0)
    const everything = check(f, Array.from({ length: CELLS }, (_, i) => i))
    expect(everything.points).toBe(0)
    expect(everything.perfect).toBe(false)
  })

  it('scores an empty grid 0, every floe cell missed', () => {
    const c = check(f, [])
    expect(c.points).toBe(0)
    expect(c.missed).toEqual(f.cells)
  })

  it('marks the same rebuild the same way every time, whatever order it came in', () => {
    const taps = [at(9, 9), at(3, 2), at(9, 8), at(0, 0), at(2, 2)]
    expect(check(f, taps)).toEqual(check(f, [...taps].reverse()))
  })

  it('adds up to 3 in a room for a perfect grid done quickly, and nothing otherwise', () => {
    const perfect = check(f, f.cells)
    expect(roomPoints(perfect, 0, 30000)).toBe(perfect.points + 3)
    expect(roomPoints(perfect, 15000, 30000)).toBe(perfect.points + 2)
    expect(roomPoints(perfect, 30000, 30000)).toBe(perfect.points)
    const part = check(f, [at(2, 2)])
    expect(roomPoints(part, 0, 30000)).toBe(part.points)
  })

  it('checks a rebuild from a room: distinct cells, all on the grid', () => {
    expect(validFilled([0, 5, 143])).toBe(true)
    expect(validFilled([])).toBe(true)
    expect(validFilled([144])).toBe(false)
    expect(validFilled([-1])).toBe(false)
    expect(validFilled([3, 3])).toBe(false)
    expect(validFilled([1.5])).toBe(false)
    expect(validFilled(['4'])).toBe(false)
    // A grid of 8 a side ends at cell 63
    expect(validFilled([63], 8)).toBe(true)
    expect(validFilled([64], 8)).toBe(false)
  })
})

describe('options', () => {
  it('defaults to 30 seconds to rebuild', () => {
    expect(DEFAULT_OPTIONS).toEqual({ time: 30 })
    expect(readFloeOptions(undefined)).toEqual(DEFAULT_OPTIONS)
  })
  it('reads its own choices back and drops anything else', () => {
    expect(readFloeOptions(writeFloeOptions({ time: 45 }))).toEqual({ time: 45 })
    expect(readFloeOptions({ time: '25' })).toEqual(DEFAULT_OPTIONS)
  })
  it('offers 5, 8 or 10 rounds', () => {
    expect([5, 8, 10].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(3)).toBe(false)
  })
})
