import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'
import { DEFAULT_OPTIONS, PACE, RIVALS, WAIT_MS, answer, keeps, kindsKey, leaving, legMs, newSwim, ranked, readSwimOptions, rivalSwims, standingAt, waitFor, writeSwimOptions } from './logic'
import { QUESTIONS } from './questions'

const at = (id: string, right: number, ms: number) => ({ id, right, at: ms })

describe('options', () => {
  it('read back what they wrote, and fall back when unreadable', () => {
    const o = { kinds: ['patterns', 'logic'] as const, leg: 15 as const }
    expect(readSwimOptions(writeSwimOptions({ kinds: [...o.kinds], leg: o.leg }))).toEqual(o)
    expect(readSwimOptions({ kinds: 'x', leg: '2' })).toEqual(DEFAULT_OPTIONS)
    expect(readSwimOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(kindsKey(['logic', 'sums'])).toBe('sl')
    expect(legMs({ leg: 15 }) * 6).toBe(90 * 60000)
  })
})

describe('a swim', () => {
  it('counts right answers and moves on', () => {
    const s = answer(answer(newSwim(), true, 4000), true, 9000)
    expect(s).toEqual({ i: 2, right: 2, misses: 0, at: 9000, wait: 0 })
  })
  it('waits after a miss, longer for each in a row, and forgets them after a right one', () => {
    let s = answer(newSwim(), false, 1000)
    expect([s.i, s.right, s.wait]).toEqual([1, 0, 1000 + WAIT_MS])
    expect(answer(s, true, 3999)).toBe(s)
    s = answer(s, false, 4000)
    expect(s.wait).toBe(4000 + 2 * WAIT_MS)
    s = answer(s, true, 10000)
    expect([s.misses, s.wait]).toEqual([0, 0])
    expect(answer(s, false, 11000).wait).toBe(11000 + WAIT_MS)
    expect([1, 2, 3, 4, 5, 50].map(waitFor)).toEqual([3000, 6000, 9000, 12000, 12000, 12000])
  })
  it('stops after the last question', () => {
    const s = { ...newSwim(), i: QUESTIONS }
    expect(answer(s, true, 1)).toBe(s)
  })
  it('makes tapping at random slower than thinking, even on Deep', () => {
    const d = dice(7)
    let s = newSwim()
    let now = 0
    while (s.i < QUESTIONS) {
      now = Math.max(now, s.wait) + 700
      s = answer(s, d.chance(0.25), now)
    }
    // Slower than the slowest penguin on Shallow, and than all but the last two on Deep
    const each = now / s.right / 1000
    expect(each).toBeGreaterThan(PACE.shallow * 2.3)
    expect(each).toBeGreaterThan(PACE.deep * 1.35)
  })
})

describe('checkpoints', () => {
  it('leave one swimmer, losing at least one each time, in six at most', () => {
    for (let n = 2; n <= 30; n++) {
      const k = keeps(n)
      expect(k.length).toBe(Math.min(6, n - 1))
      expect(k[k.length - 1]).toBe(1)
      expect([n, ...k].every((x, i, a) => i === 0 || x < a[i - 1])).toBe(true)
    }
    expect(keeps(2)).toEqual([1])
    expect(keeps(7)).toEqual([6, 5, 4, 3, 2, 1].slice(0, 6))
    expect(keeps(30)[0]).toBeGreaterThan(14)
  })
  it('put out the fewest answers, and the slower of two level swimmers', () => {
    const list = [at('a', 5, 100), at('b', 9, 300), at('c', 5, 90), at('d', 9, 200)]
    expect(ranked(list).map((s) => s.id)).toEqual(['d', 'b', 'c', 'a'])
    expect(leaving(list, 2).map((s) => s.id)).toEqual(['a', 'c'])
    expect(leaving(list, 0)).toHaveLength(3)
    // Nobody has answered: the order they came in decides, and one always stays
    expect(leaving([at('x', 0, 0), at('y', 0, 0)], 1).map((s) => s.id)).toEqual(['y'])
  })
})

describe('the penguins', () => {
  const total = 6 * 3 * 60000
  it('swim the same way for the same seed, and never answer more than there is', () => {
    expect(rivalSwims('mid', 3, total)).toEqual(rivalSwims('mid', 3, total))
    for (const s of rivalSwims('shallow', 3, 90 * 60000)) {
      expect(s.times.length).toBeLessThanOrEqual(QUESTIONS)
      expect(s.times.every((t, i) => t > (s.times[i - 1] ?? 0))).toBe(true)
    }
  })
  it('are counted at any moment', () => {
    const s = { id: 'x', times: [100, 200, 300] }
    expect([0, 99, 100, 250, 999].map((t) => standingAt(s, t).right)).toEqual([0, 0, 1, 2, 3])
    expect(standingAt(s, 250).at).toBe(200)
  })
  it('make a race of it: you win by matching the fastest, last longer the faster you are, and go out early if slow', () => {
    /** Checkpoints survived by someone with a steady pace, of six; six is a win */
    const lasts = (depth: Depth, seed: number, seconds: number) => {
      let field = rivalSwims(depth, seed, total)
      const plan = keeps(RIVALS.length + 1)
      for (let k = 0; k < plan.length; k++) {
        const now = (k + 1) * 3 * 60000
        const right = Math.floor(now / (seconds * 1000))
        const out = leaving([{ id: 'me', right, at: right * seconds * 1000 }, ...field.map((s) => standingAt(s, now))], plan[k]).map((s) => s.id)
        if (out.includes('me')) return k
        field = field.filter((s) => !out.includes(s.id))
      }
      return plan.length
    }
    for (const depth of ['shallow', 'mid', 'deep'] as const) {
      const mean = (f: number) => Array.from({ length: 60 }, (_, s) => lasts(depth, s, PACE[depth] * f)).reduce((a, b) => a + b, 0) / 60
      expect(mean(0.8)).toBeGreaterThan(5.8)
      expect(mean(1.5)).toBeGreaterThan(2)
      expect(mean(1.5)).toBeLessThan(4.5)
      expect(mean(3)).toBeLessThan(0.3)
    }
  })
})
