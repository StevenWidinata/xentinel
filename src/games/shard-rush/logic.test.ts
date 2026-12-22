import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  DEFAULT_OPTIONS,
  LEVELS,
  MAX_ALIKE,
  SHARDS,
  TURNS,
  covers,
  emptyPlaces,
  fits,
  framePoints,
  heightOf,
  isFull,
  isRoundChoice,
  kindOf,
  makeDeal,
  ownersOf,
  put,
  readShardOptions,
  tidy,
  turned,
  validFrame,
  widthOf,
  writeShardOptions,
  type Deal,
  type Place,
  type Shape,
  type Square,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 5) >>> 0)

/** A shape drawn in rows, '#' for a square */
const draw = (...rows: string[]): Shape => tidy(rows.flatMap((row, r) => [...row].flatMap((ch, c): Square[] => (ch === '#' ? [[r, c]] : []))))

const L = draw('#.', '#.', '##')
const J = draw('.#', '.#', '##')

describe('turning a shard', () => {
  it('turns clockwise, a quarter at a time', () => {
    expect(turned(L, 0)).toEqual(L)
    expect(turned(L, 1)).toEqual(draw('###', '#..'))
    expect(turned(L, 2)).toEqual(draw('##', '.#', '.#'))
    expect(turned(L, 3)).toEqual(draw('..#', '###'))
  })
  it('knows a shape however it is turned, but not its mirror image', () => {
    for (const t of TURNS) expect(kindOf(turned(L, t))).toBe(kindOf(L))
    expect(kindOf(J)).not.toBe(kindOf(L))
  })
  it('measures a shape', () => {
    expect([heightOf(L), widthOf(L)]).toEqual([3, 2])
    expect([heightOf(turned(L, 1)), widthOf(turned(L, 1))]).toEqual([2, 3])
  })
})

/*
  A hand-made 3 by 4 frame broken into six dominoes:
    A A B B
    C C D D
    E E F F
*/
const domino = draw('##')
const bars: Deal = {
  rows: 3,
  cols: 4,
  shards: Array(SHARDS).fill(domino),
  solution: [0, 1, 2, 3, 4, 5].map((i): Place => ({ turn: 0, r: Math.floor(i / 2), c: (i % 2) * 2 })),
}

describe('placing shards', () => {
  it('covers the squares under it, or none if it would stick out', () => {
    expect(covers(bars, 0, { turn: 0, r: 1, c: 2 })).toEqual([6, 7])
    expect(covers(bars, 0, { turn: 1, r: 1, c: 3 })).toEqual([7, 11])
    expect(covers(bars, 0, { turn: 0, r: 0, c: 3 })).toBeNull()
    expect(covers(bars, 0, { turn: 1, r: 2, c: 0 })).toBeNull()
    expect(covers(bars, 0, { turn: 0, r: -1, c: 0 })).toBeNull()
  })
  it('lies on free squares only', () => {
    const one = put(bars, emptyPlaces(), 0, { turn: 0, r: 0, c: 0 })
    expect(ownersOf(bars, one).slice(0, 4)).toEqual([0, 0, -1, -1])
    expect(fits(bars, one, 1, { turn: 0, r: 0, c: 1 })).toBe(false)
    expect(put(bars, one, 1, { turn: 0, r: 0, c: 1 })).toBe(one)
    expect(fits(bars, one, 1, { turn: 0, r: 0, c: 2 })).toBe(true)
  })
  it('slides over its own old place, and comes back out', () => {
    const one = put(bars, emptyPlaces(), 0, { turn: 0, r: 0, c: 0 })
    const slid = put(bars, one, 0, { turn: 0, r: 0, c: 1 })
    expect(ownersOf(bars, slid).slice(0, 4)).toEqual([-1, 0, 0, -1])
    expect(put(bars, slid, 0, null)).toEqual(emptyPlaces())
  })
  it('is full only when every square is covered', () => {
    expect(isFull(bars, bars.solution)).toBe(true)
    expect(isFull(bars, put(bars, bars.solution, 3, null))).toBe(false)
  })
})

describe('checking a frame from a room', () => {
  it('takes any real way to fill it, not only the dealt one', () => {
    expect(validFrame(bars, bars.solution)).toBe(true)
    // Two of the bars standing up side by side, in place of two lying down
    const other: Place[] = [...bars.solution]
    other[0] = { turn: 1, r: 0, c: 0 }
    other[2] = { turn: 1, r: 0, c: 1 }
    expect(validFrame(bars, other)).toBe(true)
  })
  it('refuses missing, overlapping, outside or broken places', () => {
    const swap = (i: number, p: Place | null) => bars.solution.map((x, k) => (k === i ? p : x))
    expect(validFrame(bars, swap(5, null))).toBe(false)
    expect(validFrame(bars, swap(5, { turn: 0, r: 0, c: 0 }))).toBe(false)
    expect(validFrame(bars, swap(5, { turn: 0, r: 2, c: 3 }))).toBe(false)
    expect(validFrame(bars, swap(5, { turn: 4 as 0, r: 2, c: 2 }))).toBe(false)
    expect(validFrame(bars, swap(5, { turn: 0, r: 2, c: 1.5 }))).toBe(false)
    expect(validFrame(bars, bars.solution.slice(1))).toBe(false)
  })
})

describe('dealing', () => {
  it('is the same for the same seed and depth, on every phone, and differs between seeds', () => {
    for (const depth of DEPTHS) {
      const deals = SEEDS.slice(0, 40).map((s) => JSON.stringify(makeDeal(depth, s)))
      expect(SEEDS.slice(0, 40).map((s) => JSON.stringify(makeDeal(depth, s)))).toEqual(deals)
      expect(new Set(deals).size).toBeGreaterThan(35)
    }
  })

  it('gives six joined shards that fit the depth and fill the frame by turning alone', () => {
    const problems: string[] = []
    for (const depth of DEPTHS) {
      const { rows, cols, size: [lo, hi] } = LEVELS[depth]
      for (const s of SEEDS) {
        const deal = makeDeal(depth, s)
        const where = `${depth} ${s}`
        if (deal.rows !== rows || deal.cols !== cols || deal.shards.length !== SHARDS) problems.push(`${where}: frame`)
        if (!validFrame(deal, deal.solution) || !isFull(deal, deal.solution)) problems.push(`${where}: solution`)
        if (deal.solution.filter((p) => p.turn > 0).length < 2) problems.push(`${where}: no turning needed`)
        const kinds = deal.shards.map(kindOf)
        if (kinds.some((k) => kinds.filter((x) => x === k).length > MAX_ALIKE)) problems.push(`${where}: too many alike`)
        for (const shard of deal.shards) {
          if (shard.length < lo || shard.length > hi) problems.push(`${where}: ${shard.length} squares`)
          if (JSON.stringify(tidy(shard)) !== JSON.stringify(shard)) problems.push(`${where}: untidy`)
          // Joined: walking square to square from the first reaches them all
          const left = new Set(shard.map(String))
          const walk = [shard[0]]
          left.delete(String(shard[0]))
          while (walk.length) {
            const [r, c] = walk.pop()!
            for (const n of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as Square[]) if (left.delete(String(n))) walk.push(n)
          }
          if (left.size) problems.push(`${where}: a shard in pieces`)
        }
      }
    }
    expect(problems).toEqual([])
  })
})

describe('scoring', () => {
  it('gives a full frame 5, and up to 3 more the sooner it came', () => {
    expect(framePoints(true, 0, 90000)).toBe(8)
    expect(framePoints(true, 45000, 90000)).toBe(7)
    expect(framePoints(true, 90000, 90000)).toBe(5)
    expect(framePoints(true, 95000, 90000)).toBe(5)
  })
  it('gives an open frame nothing', () => {
    expect(framePoints(false, 0, 90000)).toBe(0)
  })
})

describe('options', () => {
  it('reads the time, falling back to the default, and writes it back the same', () => {
    expect(readShardOptions({ time: '120' })).toEqual({ time: 120 })
    expect(readShardOptions({ time: '75' })).toEqual(DEFAULT_OPTIONS)
    expect(readShardOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(readShardOptions(writeShardOptions({ time: 60 }))).toEqual({ time: 60 })
  })
  it('knows the round choices', () => {
    expect([3, 5, 8].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(4)).toBe(false)
  })
})
