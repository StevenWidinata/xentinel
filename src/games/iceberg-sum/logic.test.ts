import { describe, expect, it } from 'vitest'
import { COUNT_CHOICES, LEVELS, OPS, apply, longestFor, makeRound, opsKey, readCount, readOps, validOps, type Op } from './logic'
import type { Depth } from '../../store/settings'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']

/** Every set of operations a player can pick: any non-empty set that is not squaring alone */
const SETS: Op[][] = []
for (let mask = 1; mask < 1 << OPS.length; mask++) {
  const set = OPS.filter((_, i) => mask & (1 << i))
  if (validOps(set)) SETS.push(set)
}

describe('makeRound', () => {
  it('has a set for every pick', () => {
    expect(SETS.length).toBe(30)
  })

  for (const depth of DEPTHS) {
    for (const ops of SETS) {
      it(`${depth} ${opsKey(ops)}: every count, whole totals, within the cap, only picked operations`, () => {
        const level = LEVELS[depth]
        for (const count of COUNT_CHOICES) for (let seed = 0; seed < 400; seed++) {
          const r = makeRound(depth, seed * 2654435761, ops, count)
          expect(r.terms.length).toBe(Math.min(count, longestFor(ops)))
          expect(r.terms[0].op).toBe('start')
          let total = 0
          r.terms.forEach((term, i) => {
            if (i > 0) expect(ops).toContain(term.op)
            total = apply(total, term)
            expect(Number.isInteger(total)).toBe(true)
            expect(total).toBeGreaterThanOrEqual(1)
            expect(total).toBeLessThanOrEqual(level.cap)
            expect(r.totals[i]).toBe(total)
          })
          expect(r.sum).toBe(total)
        }
      })
    }
  }

  it('never falls back to a plain sum when other operations were picked', () => {
    for (const depth of DEPTHS) {
      for (const ops of SETS.filter((s) => !s.includes('add'))) {
        for (let seed = 0; seed < 500; seed++) {
          const r = makeRound(depth, seed * 40503, ops, 20)
          expect(r.terms.slice(1).every((t) => t.op !== 'add')).toBe(true)
        }
      }
    }
  })

  it('deals the same round from the same seed', () => {
    for (const ops of SETS) {
      expect(makeRound('mid', 12345, ops)).toEqual(makeRound('mid', 12345, ops))
    }
  })

  it('mixes operations when more than one is picked', () => {
    let mixed = 0
    for (let seed = 0; seed < 500; seed++) {
      const r = makeRound('mid', seed, ['add', 'mul', 'div'])
      if (new Set(r.terms.slice(1).map((t) => t.op)).size >= 2) mixed++
    }
    expect(mixed).toBe(500)
  })
})

describe('numbers per round', () => {
  it('reads a picked count, and 10 for anything else', () => {
    for (const n of COUNT_CHOICES) expect(readCount(String(n), ['add', 'sub'])).toBe(n)
    for (const raw of [null, '', '7', '25', 'ten', '-5']) expect(readCount(raw, ['add', 'sub'])).toBe(10)
  })
  it('keeps the count to what the operations can deal', () => {
    expect(readCount('20', ['mul'])).toBe(5)
    expect(readCount('20', ['mul', 'sq'])).toBe(5)
    expect(readCount('15', ['div'])).toBe(5)
    expect(readCount('20', ['sub', 'div'])).toBe(10)
    expect(readCount('20', ['sub'])).toBe(20)
    expect(readCount('20', ['mul', 'div'])).toBe(20)
  })
})

describe('operation sets', () => {
  it('reads back what it writes', () => {
    for (const ops of SETS) expect(readOps(opsKey(ops))).toEqual(ops)
  })
  it('falls back to the default for junk, empty or squaring alone', () => {
    for (const raw of [null, '', 'q', 'zz', 'asmdqx', '<script>']) expect(readOps(raw)).toEqual(['add', 'sub', 'mul'])
  })
})
