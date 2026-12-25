import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { id } from '../../i18n/id'
import type { Depth } from '../../store/settings'
import { dice, tokenKey, type Text } from '../buzz-rush/tools'
import { KINDS, QUESTIONS, SOURCES, choiceCount, near, questionAt } from './questions'
import { GROUPS, HABITS, VERDICTS, clues, verdict } from './words'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const look = (lang: unknown, key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], lang)

/** Every word and line a question needs, as language keys */
function keysOf(x: unknown): string[] {
  if (Array.isArray(x)) return x.flatMap(keysOf)
  if (!x || typeof x !== 'object') return []
  const o = x as Record<string, unknown>
  const own: string[] = []
  if (o.t === 'word') own.push(`buzz.word.${o.v}`)
  if (typeof o.word === 'string') own.push(`buzz.word.${o.word}`)
  if (typeof o.key === 'string') own.push((o as unknown as Text).key)
  return [...own, ...Object.values(o).flatMap(keysOf)]
}

describe('the questions', () => {
  it('deals a whole swim at every depth: one of two to four different choices, all worded in both languages', () => {
    for (const depth of DEPTHS) {
      const keys = new Set<string>()
      for (let i = 0; i < QUESTIONS; i++) {
        const q = questionAt(depth, 4242, i, KINDS)
        const n = choiceCount(q)
        expect(n === 4 || (q.maker === 'follows' && n === 3)).toBe(true)
        expect(q.answer >= 0 && q.answer < n).toBe(true)
        if (q.form === 'tokens') {
          expect(new Set(q.choices.map(tokenKey)).size).toBe(n)
          keysOf([q.body, q.choices]).forEach((k) => keys.add(k))
        }
      }
      for (const k of keys) for (const lang of [en, id]) expect(typeof look(lang, k), k).toBe('string')
    }
  })
  it('is the same for everyone, and different for another swim', () => {
    const swim = (seed: number) => JSON.stringify(Array.from({ length: 30 }, (_, i) => questionAt('mid', seed, i, KINDS)))
    expect(swim(9)).toBe(swim(9))
    expect(swim(9)).not.toBe(swim(10))
  })
  it('goes round the kinds, and round the sorts within a kind', () => {
    for (const depth of DEPTHS)
      for (let seed = 0; seed < 8; seed++) {
        const qs = Array.from({ length: QUESTIONS }, (_, i) => questionAt(depth, seed, i, KINDS))
        for (let i = 0; i < QUESTIONS; i += 4) expect(new Set(qs.slice(i, i + 4).map((q) => q.kind)).size).toBe(4)
        for (const kind of KINDS) {
          const made = qs.filter((q) => q.kind === kind).map((q) => q.maker)
          const fits = SOURCES[kind].filter((s) => !s.depths || s.depths.includes(depth)).length
          expect(new Set(made).size).toBe(fits)
          expect(made.every((m, i) => i === 0 || m !== made[i - 1])).toBe(true)
        }
      }
  })
  it('keeps to the kinds picked', () => {
    for (let i = 0; i < 60; i++) expect(['sums', 'logic']).toContain(questionAt('mid', 3, i, ['sums', 'logic']).kind)
  })
  it('spreads the right answer over the four places', () => {
    const at = [0, 0, 0, 0]
    let n = 0
    for (const seed of [1, 2, 3])
      for (let i = 0; i < QUESTIONS; i++) {
        const q = questionAt('mid', seed, i, KINDS)
        if (choiceCount(q) !== 4) continue
        at[q.answer]++
        n++
      }
    for (const a of at) expect(Math.abs(a / n - 0.25)).toBeLessThan(0.045)
  })
})

describe('numbers to pick from', () => {
  it('are four different ones in order, never below 1 or past the most, for any answer', () => {
    const d = dice(1)
    for (let v = 1; v <= 400; v++)
      for (let k = 0; k < 5; k++) {
        const { list, answer } = near(d, v)
        expect(list[answer]).toBe(v)
        expect(new Set(list).size).toBe(4)
        expect(list).toEqual([...list].sort((a, b) => a - b))
        expect(list[0]).toBeGreaterThan(0)
      }
    for (let v = 5; v <= 180; v += 5) {
      const { list } = near(d, v, 5, 180)
      expect(list).toHaveLength(4)
      expect(list.every((n) => n % 5 === 0 && n <= 180)).toBe(true)
    }
    expect(near(d, 0).list[0]).toBe(0)
  })
})

describe('words', () => {
  it('belong to one group each, and are different words in both languages', () => {
    const all = Object.values(GROUPS).flat()
    expect(new Set(all).size).toBe(all.length)
    for (const lang of [en, id]) {
      expect(new Set(all.map((w) => look(lang, `buzz.word.thing.${w}`))).size).toBe(all.length)
      for (const h of HABITS) for (const k of ['does', 'doesNot']) expect(typeof look(lang, `buzz.word.${k}.${h}`)).toBe('string')
    }
  })
  it('knows what follows and what does not', () => {
    const every = { a: 0, b: 1, not: false }
    expect(verdict({ rules: [every], fact: { a: 0, not: false }, ask: 1 }, 2)).toBe('yes')
    expect(verdict({ rules: [{ ...every, not: true }], fact: { a: 0, not: false }, ask: 1 }, 2)).toBe('no')
    // The two classic slips: neither the other way round, nor the opposite, follows
    expect(verdict({ rules: [every], fact: { a: 1, not: false }, ask: 0 }, 2)).toBe('unsure')
    expect(verdict({ rules: [every], fact: { a: 0, not: true }, ask: 1 }, 2)).toBe('unsure')
    expect(verdict({ rules: [every], fact: { a: 1, not: true }, ask: 0 }, 2)).toBe('no')
  })
  it('deals clues for each answer at every depth', () => {
    for (const depth of DEPTHS)
      for (const want of VERDICTS)
        for (let s = 0; s < 40; s++) {
          const c = clues(dice(s), depth, want)
          expect(verdict(c, c.rules.length + 1)).toBe(want)
        }
  })
})
