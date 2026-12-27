import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  BUILD_POINTS,
  DEFAULT_TIME,
  LEVELS,
  SPEED_BONUS,
  blocks,
  buildPoints,
  emptyBuild,
  isRight,
  isRoundChoice,
  makeShape,
  match,
  readViewsOptions,
  tap,
  validBuild,
  viewsOf,
  writeViewsOptions,
  type Heights,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 5) >>> 0)

/** A hand-made build from rows written back to front: '0120' is one row */
const grid = (...rows: string[]): Heights => rows.flatMap((r) => [...r].map(Number))

describe('the three views', () => {
  // Back row first; the front view looks at it from below this page, the side view from the right
  const h = grid('020', '130', '001')

  it('takes the footprint from the top', () => {
    expect(viewsOf(3, h).top).toEqual([false, true, false, true, true, false, false, false, true])
  })
  it('takes the tallest stack in each column from the front', () => {
    expect(viewsOf(3, h).front).toEqual([1, 3, 1])
  })
  it('takes the tallest stack in each row from the right, back row on the left', () => {
    expect(viewsOf(3, h).side).toEqual([2, 3, 1])
  })
  it('sees an empty grid as empty from every side', () => {
    expect(viewsOf(3, grid('000', '000', '000'))).toEqual({ top: Array(9).fill(false), front: [0, 0, 0], side: [0, 0, 0] })
  })
})

describe('checking a build', () => {
  const target = viewsOf(3, grid('020', '130', '001'))

  it('marks each view that matches, and all three only when every one does', () => {
    expect(match(target, viewsOf(3, grid('020', '130', '001')))).toEqual({ top: true, front: true, side: true, all: true })
    // Right footprint, one stack too short: the front and side see it, the top does not
    expect(match(target, viewsOf(3, grid('020', '120', '001')))).toEqual({ top: true, front: false, side: false, all: false })
    // An extra square: the top sees it
    expect(match(target, viewsOf(3, grid('020', '130', '011'))).top).toBe(false)
  })

  it('takes any build with the same three views, not only the dealt one', () => {
    // Two 2s on one diagonal or on the other look the same from every side
    const a = grid('21', '12')
    const b = grid('22', '11')
    const c = grid('12', '21')
    expect(viewsOf(2, a)).toEqual(viewsOf(2, c))
    expect(a).not.toEqual(c)
    expect(match(viewsOf(2, a), viewsOf(2, c)).all).toBe(true)
    expect(match(viewsOf(2, a), viewsOf(2, b)).all).toBe(false)
    const shape = { size: 2, maxH: 2, heights: a, views: viewsOf(2, a) }
    expect(isRight(shape, c)).toBe(true)
  })
})

describe('dealing a shape', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 30)) expect(makeShape(depth, s)).toEqual(makeShape(depth, s))
  })

  it('fits the depth: its grid, its top height, its footprint size', () => {
    for (const depth of DEPTHS) {
      const { size, maxH, cells } = LEVELS[depth]
      for (const s of SEEDS) {
        const sh = makeShape(depth, s)
        expect([sh.size, sh.maxH, sh.heights.length]).toEqual([size, maxH, size * size])
        const foot = sh.heights.filter((x) => x > 0).length
        expect(foot).toBeGreaterThanOrEqual(cells[0])
        expect(foot).toBeLessThanOrEqual(cells[1])
        expect(sh.heights.every((x) => Number.isInteger(x) && x >= 0 && x <= maxH)).toBe(true)
      }
    }
  })

  it('stands as one piece, reaches the top, and has stacks of more than one height', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const { size, maxH, heights } = makeShape(depth, s)
        const foot = heights.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0)
        // Every footprint square is reached from the first one, side by side
        const seen = new Set([foot[0]])
        const todo = [foot[0]]
        while (todo.length) {
          const c = todo.pop()!
          for (const n of [c - size, c + size, c % size ? c - 1 : -1, c % size < size - 1 ? c + 1 : -1])
            if (n >= 0 && n < size * size && heights[n] > 0 && !seen.has(n)) {
              seen.add(n)
              todo.push(n)
            }
        }
        expect(seen.size).toBe(foot.length)
        expect(Math.max(...heights)).toBe(maxH)
        expect(new Set(foot.map((i) => heights[i])).size).toBeGreaterThanOrEqual(2)
      }
  })

  it('carries its own views, which its own heights match', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS.slice(0, 50)) {
        const sh = makeShape(depth, s)
        expect(sh.views).toEqual(viewsOf(sh.size, sh.heights))
        expect(isRight(sh, sh.heights)).toBe(true)
        expect(isRight(sh, emptyBuild(sh))).toBe(false)
      }
  })

  it('deals many different shapes', () => {
    for (const depth of DEPTHS) expect(new Set(SEEDS.slice(0, 100).map((s) => makeShape(depth, s).heights.join(''))).size).toBeGreaterThan(90)
  })
})

describe('building', () => {
  it('adds a block with each tap, and empties a full stack', () => {
    let b = emptyBuild({ size: 3 })
    b = tap(b, 4, 2)
    expect(b[4]).toBe(1)
    b = tap(b, 4, 2)
    expect(b[4]).toBe(2)
    b = tap(b, 4, 2)
    expect(b[4]).toBe(0)
    expect(b.filter((x) => x !== 0)).toEqual([])
  })
  it('leaves the other squares alone', () => {
    const b = tap(grid('120', '000', '003'), 0, 3)
    expect(b).toEqual(grid('220', '000', '003'))
  })
  it('counts the blocks used', () => {
    expect(blocks(grid('120', '000', '003'))).toBe(6)
  })
})

describe('scoring', () => {
  it('gives a right build 5, and up to 3 more the sooner it came', () => {
    expect(buildPoints(3, 0, 60000)).toBe(BUILD_POINTS + SPEED_BONUS)
    expect(buildPoints(3, 30000, 60000)).toBe(BUILD_POINTS + 2)
    expect(buildPoints(3, 59000, 60000)).toBe(BUILD_POINTS)
    expect(buildPoints(3, 90000, 60000)).toBe(BUILD_POINTS)
  })
  it('gives an unfinished build 1 for each view that matches, however quick', () => {
    expect([0, 1, 2].map((v) => buildPoints(v, 0, 60000))).toEqual([0, 1, 2])
    expect(buildPoints(2, 60000, 60000)).toBe(2)
  })
})

describe('room checks', () => {
  const shape = makeShape('mid', 9)
  it('takes a build of whole heights from 0 to the top, one per square', () => {
    expect(validBuild(shape, shape.heights)).toBe(true)
    expect(validBuild(shape, emptyBuild(shape))).toBe(true)
  })
  it('throws out a build of the wrong size, too tall, below the floor, or not whole', () => {
    expect(validBuild(shape, shape.heights.slice(1))).toBe(false)
    expect(validBuild(shape, shape.heights.map((h, i) => (i === 0 ? shape.maxH + 1 : h)))).toBe(false)
    expect(validBuild(shape, shape.heights.map((h, i) => (i === 0 ? -1 : h)))).toBe(false)
    expect(validBuild(shape, shape.heights.map((h, i) => (i === 0 ? 1.5 : h)))).toBe(false)
  })
})

describe('options', () => {
  it('reads the clock, and falls back to the depth’s own on anything else', () => {
    expect(readViewsOptions({ time: '30' })).toEqual({ time: 30 })
    expect(readViewsOptions({ time: '90' })).toEqual({ time: 90 })
    expect(DEFAULT_TIME).toEqual({ shallow: 60, mid: 90, deep: 120 })
    for (const depth of ['shallow', 'mid', 'deep'] as const) {
      expect(readViewsOptions({ time: '45' }, depth)).toEqual({ time: DEFAULT_TIME[depth] })
      expect(readViewsOptions(undefined, depth)).toEqual({ time: DEFAULT_TIME[depth] })
      expect(readViewsOptions({ time: '30' }, depth)).toEqual({ time: 30 })
    }
    expect(writeViewsOptions({ time: 30 })).toEqual({ time: '30' })
  })
  it('offers 3, 5 or 8 rounds', () => {
    expect([3, 5, 8].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(10)).toBe(false)
  })
})
