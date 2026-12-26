import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { id } from '../../i18n/id'
import type { Depth } from '../../store/settings'
import {
  DEFAULT_OPTIONS,
  KINDS,
  LEAST_ANSWER,
  LEVELS,
  RATE,
  SPEEDS,
  isRoundChoice,
  kindOf,
  kindsKey,
  makeQuestion,
  otherSeed,
  pointsFor,
  readEchoOptions,
  readingLength,
  readingTimes,
  slotMs,
  writeEchoOptions,
  type Kind,
  type Question,
} from './logic'
import { phrases } from './text'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SETS: Kind[][] = Array.from({ length: 15 }, (_, i) => KINDS.filter((_, k) => (i + 1) & (1 << k)))
const SEEDS = Array.from({ length: 300 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0)

/** The same t() the app uses, for one language */
const speaker = (dict: unknown) =>
  ((key: string, vars: Record<string, string | number> = {}) => {
    const text = key.split('.').reduce((node, part) => (node as Record<string, unknown>)[part], dict) as string
    return text.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v]))
  }) as Parameters<typeof phrases>[1]

/* A listener that only knows the words, written apart from the game's own rules */
const EN_PARTS: Record<string, number[]> = { half: [1, 2], 'one third': [1, 3], 'two thirds': [2, 3], 'one quarter': [1, 4], 'three quarters': [3, 4], 'one fifth': [1, 5], 'two fifths': [2, 5], 'three fifths': [3, 5], 'four fifths': [4, 5] }
const ID_PARTS: Record<string, number[]> = { setengah: [1, 2], sepertiga: [1, 3], 'dua pertiga': [2, 3], seperempat: [1, 4], 'tiga perempat': [3, 4], seperlima: [1, 5], 'dua perlima': [2, 5], 'tiga perlima': [3, 5], 'empat perlima': [4, 5] }

const rootOf = (x: number, power: number) => {
  for (let r = 1; r ** power <= x; r++) if (r ** power === x) return r
  throw new Error(`${x} has no whole root`)
}

function hear(x: number, said: string): number {
  if (/^\d+$/.test(said)) return Number(said)
  const sum = /^(plus|tambah|minus|kurang|times|kali|divided by|bagi) (\d+)$/.exec(said)
  if (sum) {
    const n = Number(sum[2])
    if (sum[1] === 'plus' || sum[1] === 'tambah') return x + n
    if (sum[1] === 'minus' || sum[1] === 'kurang') return x - n
    if (sum[1] === 'times' || sum[1] === 'kali') return x * n
    return x / n
  }
  if (said === 'squared' || said === 'kuadratkan') return x * x
  if (said === 'cubed' || said === 'pangkatkan tiga') return x * x * x
  if (said === 'take the square root' || said === 'ambil akar kuadratnya') return rootOf(x, 2)
  if (said === 'take the cube root' || said === 'ambil akar pangkat tiganya') return rootOf(x, 3)
  const part = EN_PARTS[/^take (.+) of it$/.exec(said)?.[1] ?? ''] ?? ID_PARTS[/^ambil (.+)nya$/.exec(said)?.[1] ?? '']
  if (!part) throw new Error(`never heard of "${said}"`)
  return (x / part[1]) * part[0]
}

/** Everything wrong with a question */
function faults(q: Question, depth: Depth, kinds: readonly Kind[]): string[] {
  const l = LEVELS[depth]
  const out: string[] = []
  if (q.steps.length !== l.steps + 1 || q.totals.length !== q.steps.length) out.push('length')
  if (q.steps[0].op !== 'start' || q.steps.slice(1).some((s) => s.op === 'start')) out.push('start')
  if (q.totals.some((n) => !Number.isInteger(n) || n < 1 || n > l.cap)) out.push(`totals ${q.totals}`)
  if (q.answer !== q.totals[q.totals.length - 1]) out.push('answer')
  if (q.answer < LEAST_ANSWER) out.push('an answer worth guessing')
  const used = new Set(q.steps.map((s) => kindOf(s.op)).filter((k) => k !== null))
  if ([...used].some((k) => !kinds.includes(k))) out.push('a kind nobody picked')
  if (used.size < Math.min(l.mix, kinds.length)) out.push('too few kinds')
  if (!q.steps.some((s) => s.op === 'add' || s.op === 'sub')) out.push('nothing joins it')
  q.totals.forEach((n, i) => {
    if (i > 0 && n === q.totals[i - 1]) out.push('a step that does nothing')
    if (i > 1 && n === q.totals[i - 2]) out.push('a step undone')
  })
  return out
}

describe('makeQuestion', () => {
  it('keeps every rule at every depth, for every pick of kinds', () => {
    const bad: string[] = []
    for (const depth of DEPTHS)
      for (const kinds of SETS)
        for (const seed of SEEDS) {
          const wrong = faults(makeQuestion(depth, seed, kinds), depth, kinds)
          if (wrong.length) bad.push(`${depth} ${kindsKey(kinds)} ${seed}: ${wrong}`)
        }
    expect(bad).toEqual([])
  })

  it('comes out right for someone who only hears it, in both languages', () => {
    const bad: string[] = []
    for (const dict of [en, id])
      for (const depth of DEPTHS)
        for (const seed of SEEDS) {
          const q = makeQuestion(depth, seed)
          const said = phrases(q, speaker(dict))
          if (said.reduce(hear, 0) !== q.answer) bad.push(`${said.join(', ')} is not ${q.answer}`)
        }
    expect(bad).toEqual([])
  })

  it('deals the same question from the same seed', () => {
    for (const depth of DEPTHS) expect(makeQuestion(depth, 77)).toEqual(makeQuestion(depth, 77))
  })

  it('brings up every kind often, and rarely the same question', () => {
    for (const depth of DEPTHS) {
      const all = SEEDS.map((s) => makeQuestion(depth, s))
      for (const kind of KINDS) expect(all.filter((q) => q.steps.some((s) => kindOf(s.op) === kind)).length).toBeGreaterThan(SEEDS.length / 5)
      expect(new Set(all.map((q) => JSON.stringify(q.steps))).size).toBeGreaterThan(SEEDS.length * 0.9)
    }
  })

  it('keeps answers spread out, so a guess rarely lands', () => {
    for (const depth of DEPTHS)
      for (const kinds of SETS) {
        const seen = new Map<number, number>()
        for (const s of SEEDS) {
          const { answer } = makeQuestion(depth, s, kinds)
          seen.set(answer, (seen.get(answer) ?? 0) + 1)
        }
        expect(Math.max(...seen.values()), `${depth} ${kindsKey(kinds)}`).toBeLessThan(SEEDS.length * 0.2)
      }
  })
})

describe('reading', () => {
  it('gives every step its own slot, shorter the faster the voice', () => {
    for (const depth of DEPTHS) {
      for (const speed of SPEEDS) {
        const times = readingTimes(depth, speed)
        expect(times).toHaveLength(LEVELS[depth].steps + 1)
        times.slice(1).forEach((at, i) => expect(at - times[i]).toBe(slotMs(depth, speed)))
        expect(readingLength(depth, speed)).toBe(times[times.length - 1] + slotMs(depth, speed))
      }
      expect(slotMs(depth, 'slow')).toBeGreaterThan(slotMs(depth, 'normal'))
      expect(slotMs(depth, 'normal')).toBeGreaterThan(slotMs(depth, 'fast'))
    }
    expect(RATE.normal).toBe(1)
  })
})

describe('scoring', () => {
  it('pays 5, up to 3 more for speed, and takes 1 off per repeat', () => {
    expect(pointsFor(0, 15000)).toBe(8)
    expect(pointsFor(-4000, 15000)).toBe(8)
    expect(pointsFor(15000, 15000)).toBe(5)
    expect(pointsFor(99999, 15000)).toBe(5)
    expect(pointsFor(0, 15000, 1)).toBe(7)
    expect(pointsFor(15000, 15000, 2)).toBe(3)
    expect(pointsFor(15000, 15000, 20)).toBe(1)
  })
})

describe('options', () => {
  it('survive a trip through a URL', () => {
    for (const kinds of SETS)
      for (const speed of SPEEDS)
        for (const time of [10, 15, 20] as const) expect(readEchoOptions(writeEchoOptions({ kinds, speed, time }))).toEqual({ kinds, speed, time })
  })

  it('fall back to the defaults when unreadable', () => {
    for (const raw of [undefined, {}, { kinds: '', speed: '', time: '' }, { kinds: 'xyz', speed: 'warp', time: '11' }, { kinds: null, speed: null, time: null }])
      expect(readEchoOptions(raw)).toEqual(DEFAULT_OPTIONS)
  })

  it('offer 5, 8, 10 or 15 questions', () => {
    expect([1, 5, 8, 10, 12, 15].filter(isRoundChoice)).toEqual([5, 8, 10, 15])
  })
})

describe('otherSeed', () => {
  it('never deals a question that opens the way the last one did', () => {
    for (const depth of DEPTHS) {
      for (const seed of SEEDS.slice(0, 300)) {
        const q = makeQuestion(depth, seed)
        // The first deal is the same question, the next ones are not
        let n = 0
        const next = makeQuestion(depth, otherSeed(depth, q, KINDS, () => seed + n++))
        expect(next.steps.slice(0, 2)).not.toEqual(q.steps.slice(0, 2))
      }
    }
  })
})
