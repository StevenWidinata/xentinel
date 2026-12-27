import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  LEAST_MERGES,
  quickValues,
  BIG,
  BIG_CHOICES,
  COUNT_CHOICES,
  DEFAULT_OPTIONS,
  OPS,
  TARGET,
  answerValue,
  applyStep,
  canPlay,
  combine,
  describe as describeSteps,
  findRound,
  makeRound,
  mostBig,
  playable,
  pointsFor,
  readTideOptions,
  replay,
  roomPoints,
  startTiles,
  trim,
  writeTideOptions,
  type Op,
  type TideOptions,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SETS: Op[][] = Array.from({ length: 15 }, (_, m) => OPS.filter((_, i) => (m + 1) & (1 << i)))

/** Every set of choices, at every depth, that the setup screen lets through */
const allowed: [Depth, TideOptions][] = []
for (const depth of DEPTHS)
  for (const count of COUNT_CHOICES)
    for (const big of BIG_CHOICES)
      for (const ops of SETS)
        for (const all of [false, true]) {
          const o: TideOptions = { count, big, ops, all, time: 60 }
          if (canPlay(depth, o)) allowed.push([depth, o])
        }

describe('options', () => {
  it('falls back to the defaults for anything unreadable', () => {
    expect(readTideOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(readTideOptions({ n: '7', big: 'x', time: '61', ops: 'zz', all: 'yes' })).toEqual(DEFAULT_OPTIONS)
    expect(readTideOptions({ n: '', big: '' }).count).toBe(6)
  })

  it('reads back what it writes', () => {
    const o: TideOptions = { count: 8, big: 3, time: 45, ops: ['add', 'mul'], all: true }
    expect(readTideOptions(writeTideOptions(o))).toEqual(o)
    expect(writeTideOptions(o)).toEqual({ n: '8', big: '3', time: '45', ops: 'am', all: '1' })
  })

  it('keeps at least two small numbers in every deal', () => {
    expect(mostBig(4)).toBe(2)
    expect(mostBig(6)).toBe(4)
    expect(readTideOptions({ n: '4', big: '4' }).big).toBe(2)
  })
})

describe('canPlay', () => {
  it('lets the defaults play at every depth, with every number count', () => {
    for (const depth of DEPTHS)
      for (const count of COUNT_CHOICES) expect(canPlay(depth, { ...DEFAULT_OPTIONS, count })).toBe(true)
  })

  it('stops sets that can never reach the target range', () => {
    // Four small numbers added up never reach 100
    expect(canPlay('mid', { count: 4, big: 0, ops: ['add'], all: false })).toBe(false)
    // With only − and ÷ nothing grows past the biggest small number
    expect(canPlay('shallow', { count: 6, big: 0, ops: ['sub', 'div'], all: false })).toBe(false)
    // Ten numbers, three of them big, all added: always past 99
    expect(canPlay('shallow', { count: 10, big: 3, ops: ['add'], all: true })).toBe(false)
    expect(canPlay('mid', { count: 6, big: 1, ops: [], all: false })).toBe(false)
  })

  it('moves a set that cannot play to one that can', () => {
    for (const depth of DEPTHS)
      for (const count of COUNT_CHOICES)
        for (const ops of SETS)
          for (const all of [false, true]) {
            const o: TideOptions = { count, big: 0, ops, all, time: 30 }
            const p = playable(depth, o)
            expect(canPlay(depth, p)).toBe(true)
            expect(p.time).toBe(30)
            if (canPlay(depth, o)) expect(p).toBe(o)
          }
  })
})

describe('makeRound', () => {
  it(`deals a reachable target for every allowed set (${allowed.length} sets)`, () => {
    for (const [depth, o] of allowed) {
      const [lo, hi] = TARGET[depth]
      for (let s = 0; s < 6; s++) {
        const round = findRound(depth, (s * 2654435761 + o.count * 7919) >>> 0, o)
        expect(round, `${depth} ${JSON.stringify(o)} seed ${s}`).not.toBeNull()
        const { numbers, target, solution } = round!
        expect(numbers.length).toBe(o.count)

        // The deal: the big ones first and each once, then small ones 1 to 10, each at most twice
        const bigs = numbers.slice(0, o.big)
        expect(bigs.every((n) => (BIG as readonly number[]).includes(n))).toBe(true)
        expect(new Set(bigs).size).toBe(o.big)
        const smalls = numbers.slice(o.big)
        expect(smalls.every((n) => Number.isInteger(n) && n >= 1 && n <= 10)).toBe(true)
        for (const n of smalls) expect(smalls.filter((m) => m === n).length).toBeLessThanOrEqual(2)

        // The target: in range, not handed out, and the solution really gets there
        expect(target).toBeGreaterThanOrEqual(lo)
        expect(target).toBeLessThanOrEqual(hi)
        expect(numbers).not.toContain(target)
        const played = replay(numbers, solution, o.ops)
        expect(played).not.toBeNull()
        expect(played!.made[played!.made.length - 1].value).toBe(target)
        if (o.all) expect(played!.tiles.length).toBe(1)
      }
    }
  })

  it('deals the same round from the same seed', () => {
    expect(makeRound('mid', 1234)).toEqual(makeRound('mid', 1234))
    expect(makeRound('deep', 99, { ...DEFAULT_OPTIONS, count: 10, big: 4 })).toEqual(makeRound('deep', 99, { ...DEFAULT_OPTIONS, count: 10, big: 4 }))
  })

  it('never deals a target a merge or two away, with every signs-and-numbers default', () => {
    for (const depth of DEPTHS)
      for (const count of COUNT_CHOICES)
        for (let s = 0; s < 150; s++) {
          const { numbers, target, solution } = makeRound(depth, s * 7777, { ...DEFAULT_OPTIONS, count })
          expect(quickValues(numbers, OPS, LEAST_MERGES[depth]).has(target), `${depth} ${count} seed ${s}`).toBe(false)
          expect(solution.length).toBeGreaterThanOrEqual(LEAST_MERGES[depth])
        }
  })

  it('knows what a merge or two can make', () => {
    const one = quickValues([100, 7, 3], OPS, 2)
    expect([107, 93, 700, 21, 4].every((n) => one.has(n))).toBe(true)
    expect(one.has(110)).toBe(false)
    const two = quickValues([100, 7, 3], OPS, 3)
    expect([110, 121, 79, 25].every((n) => two.has(n))).toBe(true)
  })

  it('still deals a round when handed a set that cannot play', () => {
    const r = makeRound('deep', 5, { count: 4, big: 0, ops: ['sub'], all: true, time: 60 })
    expect(r.target).toBeGreaterThanOrEqual(100)
  })
})

describe('merging tiles', () => {
  it('keeps every tile whole and at least 1', () => {
    expect(combine(7, 'sub', 3)).toBe(4)
    expect(combine(3, 'sub', 7)).toBeNull()
    expect(combine(5, 'sub', 5)).toBeNull()
    expect(combine(12, 'div', 4)).toBe(3)
    expect(combine(10, 'div', 4)).toBeNull()
    expect(combine(6, 'mul', 7)).toBe(42)
    expect(combine(6, 'add', 7)).toBe(13)
  })

  it('makes a new tile from two, and refuses a sign that is switched off', () => {
    const tiles = startTiles([75, 3, 8])
    expect(applyStep(tiles, { a: 0, op: 'sub', b: 1 }, OPS, 3)).toEqual([{ id: 2, value: 8 }, { id: 3, value: 72 }])
    expect(applyStep(tiles, { a: 0, op: 'mul', b: 1 }, ['add'], 3)).toBeNull()
    expect(applyStep(tiles, { a: 1, op: 'add', b: 1 }, OPS, 3)).toBeNull()
    expect(applyStep(tiles, { a: 0, op: 'add', b: 9 }, OPS, 3)).toBeNull()
  })

  it('checks a whole build, step by step', () => {
    const numbers = [75, 3, 8, 2]
    // 75 − 3 = 72, 8 × 2 = 16, 72 + 16 = 88
    const steps = [
      { a: 0, op: 'sub' as const, b: 1 },
      { a: 2, op: 'mul' as const, b: 3 },
      { a: 4, op: 'add' as const, b: 5 },
    ]
    expect(answerValue(numbers, steps, 6, { ops: [...OPS], all: true })).toBe(88)
    expect(answerValue(numbers, steps.slice(0, 2), 4, { ops: [...OPS], all: false })).toBe(72)
    // With every number required, tiles left over don't count
    expect(answerValue(numbers, steps.slice(0, 2), 4, { ops: [...OPS], all: true })).toBeNull()
    // A tile that was merged away, or never existed, isn't an answer
    expect(answerValue(numbers, steps, 4, { ops: [...OPS], all: false })).toBeNull()
    expect(answerValue(numbers, [{ a: 1, op: 'sub', b: 0 }], 4, { ops: [...OPS], all: false })).toBeNull()
    // A dealt number on its own is never an answer
    expect(answerValue(numbers, steps.slice(0, 1), 0, { ops: [...OPS], all: false })).toBeNull()
    expect(answerValue(numbers, [], 2, { ops: [...OPS], all: false })).toBeNull()
    expect(describeSteps(numbers, steps)).toEqual(['75 − 3 = 72', '8 × 2 = 16', '72 + 16 = 88'])
  })

  it('trims a walk down to the merges a tile was built from', () => {
    // 4 numbers: 1 + 2 = 3 (id 4), 5 × 6 = 30 (id 5, unused), 3 × 7 = 21 (id 6)
    const steps = [
      { a: 0, op: 'add' as const, b: 1 },
      { a: 2, op: 'mul' as const, b: 3 },
      { a: 4, op: 'mul' as const, b: 3 },
    ]
    expect(trim(4, steps, 6)).toEqual([
      { a: 0, op: 'add', b: 1 },
      { a: 4, op: 'mul', b: 3 },
    ])
  })
})

describe('pointsFor', () => {
  it('scores by how close the answer lands', () => {
    expect(pointsFor(250, 250)).toBe(10)
    expect(pointsFor(255, 250)).toBe(7)
    expect(pointsFor(244, 250)).toBe(5)
    expect(pointsFor(240, 250)).toBe(5)
    expect(pointsFor(239, 250)).toBe(0)
    expect(pointsFor(null, 250)).toBe(0)
  })
})

describe('roomPoints', () => {
  it('adds up to 3 for a quick exact hit, and nothing for speed otherwise', () => {
    expect(roomPoints(250, 250, 0, 60000)).toBe(13)
    expect(roomPoints(250, 250, 30000, 60000)).toBe(12)
    expect(roomPoints(250, 250, 60000, 60000)).toBe(10)
    // An answer that arrives in the grace after the clock never goes below the base
    expect(roomPoints(250, 250, 61500, 60000)).toBe(10)
    expect(roomPoints(253, 250, 0, 60000)).toBe(7)
    expect(roomPoints(260, 250, 0, 60000)).toBe(5)
    expect(roomPoints(null, 250, 0, 60000)).toBe(0)
  })
})
