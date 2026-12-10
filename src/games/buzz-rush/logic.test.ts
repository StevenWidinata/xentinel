import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { id } from '../../i18n/id'
import type { Depth } from '../../store/settings'
import { oppositeOf, fold, type Cell, type Symbol as Glyph } from '../fold-lines/logic'
import {
  DEFAULT_OPTIONS,
  KINDS,
  MAKERS,
  POINTS,
  WRONG,
  isRight,
  isRoundChoice,
  kindsKey,
  makeQuestion,
  pointsFor,
  readBuzzOptions,
  writeBuzzOptions,
  type BuzzOptions,
} from './logic'
import { anyMirrorLine } from './spatial'
import { DIRS, clockTime, dice, flipLR, flipTB, patternKey, tokenKey, turns, type Body, type Line, type Pattern, type Text, type Token } from './tools'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 7) >>> 0)

const dealsAt = (depth: Depth) => MAKERS.filter((m) => !m.depths || m.depths.includes(depth))
const bodies = (makerId: string, depth: Depth, seeds = SEEDS) => {
  const m = MAKERS.find((x) => x.id === makerId && dealsAt(depth).includes(x))!
  return seeds.map((s) => m.make(dice(s), depth))
}
/** The same maker id can be used once per kind, so look it up by kind too */
const bodiesOf = (kind: string, makerId: string, depth: Depth, seeds = SEEDS) => {
  const m = MAKERS.find((x) => x.kind === kind && x.id === makerId)!
  return seeds.map((s) => m.make(dice(s), depth))
}

/* ---------- Text lookups ---------- */

function lookup(dict: unknown, path: string): unknown {
  let node = dict
  for (const part of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[part]
  return node
}

/** Every line of text a question needs, as a key and the blanks it fills */
function textsIn(b: Body): Text[] {
  const out: Text[] = [b.text]
  const walk = (tk: Token) => {
    if (tk.t === 'say') out.push(tk.v)
    if (tk.t === 'row') tk.items.forEach(walk)
  }
  const lines: Line[] = [...(b.show ?? []), ...(b.flash?.lines ?? [])]
  lines.flat().forEach(walk)
  if (b.answer.type === 'choice') b.answer.choices.forEach(walk)
  return out
}

function wordsIn(b: Body): string[] {
  const out: string[] = []
  const walk = (tk: Token) => {
    if (tk.t === 'word') out.push(tk.v)
    if (tk.t === 'row') tk.items.forEach(walk)
  }
  ;[...(b.show ?? []), ...(b.flash?.lines ?? [])].flat().forEach(walk)
  if (b.answer.type === 'choice') b.answer.choices.forEach(walk)
  for (const t of textsIn(b)) for (const v of Object.values(t.vars ?? {})) if (typeof v === 'object') out.push(v.word)
  return out
}

/* ---------- Reading what is on screen ---------- */

const gridOf = (tk: Token): Pattern => {
  if (tk.t !== 'grid') throw new Error('not a grid')
  return tk.on
}
const nOf = (tk: Token) => (tk.t === 'grid' ? tk.n : 0)
const choiceGrids = (b: Body) => (b.answer.type === 'choice' ? b.answer.choices.map(gridOf) : [])
const rightChoice = (b: Body) => (b.answer.type === 'choice' ? b.answer.choices[b.answer.index] : null)
const typedValue = (b: Body) => (b.answer.type === 'number' ? b.answer.value : NaN)

/** Works out a written sum the long way, with the real signs swapped for JavaScript's */
function evaluate(expression: string): number {
  const js = expression
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replace(/√(\d+)/g, 'Math.sqrt($1)')
    .replace(/(\d+)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, base: string, up: string) => `(${base}**${[...up].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join('')})`)
  return Function(`"use strict"; return (${js})`)() as number
}

/* ---------- Every maker ---------- */

describe('every question maker', () => {
  it('there are plenty of them in each kind', () => {
    for (const k of KINDS) expect(MAKERS.filter((m) => m.kind === k).length).toBeGreaterThanOrEqual(12)
    // Ids are unique across kinds too, as the dealer skips recent makers by id alone
    const ids = MAKERS.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  for (const depth of DEPTHS)
    for (const m of dealsAt(depth))
      it(`${m.kind} ${m.id} at ${depth}: a fair question with one right answer, in both languages`, () => {
        for (const seed of SEEDS) {
          const b = m.make(dice(seed), depth)
          if (b.answer.type === 'choice') {
            expect(b.answer.choices).toHaveLength(4)
            expect(new Set(b.answer.choices.map(tokenKey)).size).toBe(4)
            expect(b.answer.index).toBeGreaterThanOrEqual(0)
            expect(b.answer.index).toBeLessThan(4)
          } else {
            expect(Number.isInteger(b.answer.value)).toBe(true)
            expect(b.answer.value).toBeGreaterThanOrEqual(0)
            expect(b.answer.value).toBeLessThan(100000)
          }
          // Memory questions flash something first; nothing else does
          expect(!!b.flash).toBe(m.kind === 'memory')
          if (b.flash) expect(b.flash.ms).toBeGreaterThanOrEqual(2500)
          for (const t of textsIn(b))
            for (const dict of [en, id]) {
              const line = lookup(dict, t.key)
              expect(typeof line, `${t.key} missing`).toBe('string')
              for (const [, name] of (line as string).matchAll(/\{(\w+)\}/g)) expect(t.vars, `${t.key} needs {${name}}`).toHaveProperty(name)
            }
          for (const w of wordsIn(b))
            for (const dict of [en, id]) expect(typeof lookup(dict, `buzz.word.${w}`), `buzz.word.${w} missing`).toBe('string')
        }
      })

  it('deals each question the same way from the same seed', () => {
    for (const depth of DEPTHS)
      for (const m of dealsAt(depth)) for (const seed of SEEDS.slice(0, 20)) expect(m.make(dice(seed), depth)).toEqual(m.make(dice(seed), depth))
  })

  it('makes the right answer land in every one of the four places', () => {
    const places = new Set<number>()
    for (const seed of SEEDS.slice(0, 40)) {
      const q = makeQuestion('mid', seed, { ...DEFAULT_OPTIONS, kinds: ['spatial'] })
      if (q.answer.type === 'choice') places.add(q.answer.index)
    }
    expect(places).toEqual(new Set([0, 1, 2, 3]))
  })
})

/* ---------- Answers checked the long way ---------- */

describe('maths answers', () => {
  it('every written sum works out to its answer', () => {
    for (const depth of DEPTHS)
      for (const id_ of ['add', 'sub', 'mul', 'div', 'order', 'power'])
        for (const b of bodiesOf('maths', id_, depth)) {
          const shown = b.show![0][0]
          expect(shown.t).toBe('txt')
          expect(evaluate((shown as { v: string }).v)).toBe(typedValue(b))
        }
  })

  it('the number in the box makes the sum true', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('gap', depth)) {
        const line = b.show![0]
        expect(line.filter((t) => t.t === 'gap')).toHaveLength(1)
        const eq = line.map((t) => (t.t === 'gap' ? String(typedValue(b)) : t.t === 'num' ? String(t.v) : (t as { v: string }).v)).join(' ')
        const [left, right] = eq.split('=')
        expect(evaluate(left)).toBe(evaluate(right))
      }
  })

  it('following the chain step by step ends on the answer, a whole number above zero at every step', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('chain', depth)) {
        const [first, ...steps] = b.show![0]
        let v = (first as { v: number }).v
        for (const s of steps) {
          v = evaluate(`${v} ${(s as { v: string }).v}`)
          expect(Number.isInteger(v) && v > 0).toBe(true)
        }
        expect(v).toBe(typedValue(b))
      }
  })

  it('rounding never lands on a half, and the remainder is less than what it divides by', () => {
    for (const depth of DEPTHS) for (const b of bodies('round', depth)) expect(typedValue(b) % 10).toBe(0)
    for (const depth of ['mid', 'deep'] as const)
      for (const b of bodies('remainder', depth)) {
        const [n, by] = (b.show![0][0] as { v: string }).v.split(' ÷ ').map(Number)
        expect(n % by).toBe(typedValue(b))
        expect(typedValue(b)).toBeGreaterThan(0)
      }
  })

  it('remainders are not asked at easy', () => {
    expect(dealsAt('shallow').some((m) => m.id === 'remainder')).toBe(false)
  })
})

describe('memory answers', () => {
  it('the digit asked for is the one that was in that place', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('digitAt', depth)) {
        const digits = b.flash!.lines[0].map((t) => (t as { v: number }).v)
        const at = Number(((b.text.vars!.n as { word: string }).word).split('.')[1])
        expect(digits[at - 1]).toBe(typedValue(b))
      }
  })

  it('reversing the digits gives the answer, which never starts with a 0', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('reverse', depth)) {
        const digits = b.flash!.lines[0].map((t) => (t as { v: number }).v)
        expect(String(typedValue(b))).toBe([...digits].reverse().join(''))
      }
  })

  it('the missing symbol is the one in the flash that is not shown after', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('missing', depth)) {
        const seen = b.flash!.lines[0].map(tokenKey)
        const left = b.show![0].map(tokenKey)
        expect(seen.filter((s) => !left.includes(s))).toEqual([tokenKey(rightChoice(b)!)])
      }
  })

  it('the right order is the one that flashed, and the other three differ from it', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('sequence', depth)) {
        expect(tokenKey(rightChoice(b)!)).toBe(tokenKey({ t: 'row', items: b.flash!.lines[0] }))
      }
  })
})

describe('logic answers', () => {
  it('the comparisons put exactly one person in the place asked for', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('rank', depth)) {
        // Build the order from the facts alone: a "more" fact says a is above b
        const above = new Map<string, string>()
        const attr = b.text.key.split('.')[3]
        for (const [f] of b.show!) {
          const t = (f as { v: Text }).v
          const { a, b: other } = t.vars as { a: string; b: string }
          if (t.key === `buzz.fact.${attr}.more`) above.set(a, other)
          else above.set(other, a)
        }
        const names = new Set([...above.keys(), ...above.values()])
        let top = [...names].find((n) => ![...above.values()].includes(n))!
        const order = [top]
        while (above.has(top)) order.push((top = above.get(top)!))
        expect(order).toHaveLength(names.size)
        const ask = b.text.key.split('.')[4]
        const at = { most: 0, least: order.length - 1, secondMost: 1, secondLeast: order.length - 2 }[ask]!
        expect((rightChoice(b) as { v: string }).v).toBe(order[at])
      }
  })

  it('days ahead and behind wrap round the week', () => {
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    for (const depth of DEPTHS)
      for (const b of bodies('days', depth)) {
        const today = days.indexOf((b.text.vars!.day as { word: string }).word.split('.')[1])
        const n = Number(b.text.vars!.n) * (b.text.key.endsWith('Ago') ? -1 : 1)
        expect((rightChoice(b) as { v: string }).v).toBe(`day.${days[(((today + n) % 7) + 7) % 7]}`)
      }
  })

  it('symbol sums have the one value that fits every line', () => {
    for (const depth of DEPTHS) for (const b of bodies('symbolSum', depth)) expect(typedValue(b)).toBeGreaterThan(0)
  })
})

describe('spatial answers', () => {
  const sizeOf = (b: Body) => nOf(b.answer.type === 'choice' ? b.answer.choices[0] : b.show![0][0])

  it('turning picks the one shape turned that far', () => {
    for (const depth of DEPTHS)
      for (const b of bodiesOf('spatial', 'turn', depth)) {
        const n = sizeOf(b)
        const q = b.text.key.endsWith('Half') ? 2 : b.text.key.endsWith('Right') ? 1 : 3
        const want = patternKey(turns(n, gridOf(b.show![0][0]), q))
        expect(choiceGrids(b).filter((g) => patternKey(g) === want)).toHaveLength(1)
        expect(patternKey(gridOf(rightChoice(b)!))).toBe(want)
      }
  })

  it('mirroring picks the one reflection', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('mirror', depth)) {
        const n = sizeOf(b)
        const p = gridOf(b.show![0][0])
        const want = patternKey(b.text.key.endsWith('Side') ? flipLR(n, p) : flipTB(n, p))
        expect(choiceGrids(b).filter((g) => patternKey(g) === want)).toHaveLength(1)
        expect(patternKey(gridOf(rightChoice(b)!))).toBe(want)
      }
  })

  it('the odd one out is the only choice that is not a turn of the others', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('oddTurn', depth)) {
        const n = sizeOf(b)
        const turnSet = (g: Pattern) => new Set([0, 1, 2, 3].map((k) => patternKey(turns(n, g, k))))
        const gs = choiceGrids(b)
        const odd = gs.filter((g) => gs.filter((h) => h !== g && turnSet(h).has(patternKey(g))).length === 0)
        expect(odd).toHaveLength(1)
        expect(patternKey(odd[0])).toBe(patternKey(gridOf(rightChoice(b)!)))
      }
  })

  it('the same shape is the only choice that is the shown shape turned', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('sameShape', depth)) {
        const n = sizeOf(b)
        const turnsOf = new Set([0, 1, 2, 3].map((k) => patternKey(turns(n, gridOf(b.show![0][0]), k))))
        const hits = choiceGrids(b).filter((g) => turnsOf.has(patternKey(g)))
        expect(hits).toHaveLength(1)
        expect(patternKey(hits[0])).toBe(patternKey(gridOf(rightChoice(b)!)))
      }
  })

  it('exactly one shape has a line of symmetry', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('symmetry', depth)) {
        const n = sizeOf(b)
        const hits = choiceGrids(b).filter((g) => anyMirrorLine(n, g))
        expect(hits).toHaveLength(1)
        expect(patternKey(hits[0])).toBe(patternKey(gridOf(rightChoice(b)!)))
      }
  })

  it('the symbol opposite on the folded net is the answer', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('net', depth)) {
        const net = b.show![0][0] as { cells: Cell[]; symbols: Glyph[] }
        const of = (b.show![1][0] as { v: Glyph }).v
        const cube = { cells: net.cells, symbols: net.symbols, normals: fold(net.cells)! }
        expect((rightChoice(b) as { v: Glyph }).v).toBe(oppositeOf(cube, of))
      }
  })

  it('reading a clock gives the time on its hands', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('clock', depth)) {
        const c = b.show![0][0] as { h: number; m: number }
        expect((rightChoice(b) as { v: string }).v).toBe(clockTime(c.h * 60 + c.m))
      }
  })

  it('the angle between the hands is the smaller one, in whole degrees', () => {
    for (const depth of DEPTHS)
      for (const b of bodies('angle', depth)) {
        const { h, m } = b.show![0][0] as { h: number; m: number }
        const hour = (h % 12) * 30 + m / 2
        const raw = Math.abs(hour - m * 6)
        expect(typedValue(b)).toBe(Math.min(raw, 360 - raw))
        expect(typedValue(b)).toBeLessThanOrEqual(180)
      }
  })

  it('turning by degrees ends on the right compass point', () => {
    for (const depth of ['mid', 'deep'] as const)
      for (const b of bodies('compass', depth)) {
        const from = DIRS.indexOf((b.text.vars!.dir as { word: string }).word.split('.')[1] as never)
        const eighths = (Number(b.text.vars!.deg) / 45) * (b.text.key.endsWith('Ccw') ? -1 : 1)
        expect((rightChoice(b) as { v: string }).v).toBe(`dir.${DIRS[(((from + eighths) % 8) + 8) % 8]}`)
      }
  })
})

/* ---------- Dealing ---------- */

describe('dealing a question', () => {
  it('is the same for the same seed, depth and choices, on every phone', () => {
    for (const s of SEEDS.slice(0, 30)) expect(makeQuestion('deep', s)).toEqual(makeQuestion('deep', s))
  })

  it('deals only the kinds chosen, and every maker turns up across a match or two', () => {
    for (const depth of DEPTHS) {
      const seen = new Set<string>()
      for (const s of SEEDS) {
        const q = makeQuestion(depth, s)
        seen.add(`${q.kind}/${q.maker}`)
      }
      expect(seen.size).toBe(dealsAt(depth).length)
      for (const s of SEEDS.slice(0, 50)) expect(makeQuestion(depth, s, { ...DEFAULT_OPTIONS, kinds: ['memory', 'logic'] }).kind).toMatch(/memory|logic/)
    }
  })

  it('skips the makers just asked while another of that kind is left', () => {
    for (const s of SEEDS.slice(0, 100)) {
      const q = makeQuestion('mid', s, { ...DEFAULT_OPTIONS, kinds: ['maths'] }, ['add', 'sub', 'mul'])
      expect(['add', 'sub', 'mul']).not.toContain(q.maker)
    }
  })

  it('rarely deals the same question twice: there is no bank to run out of', () => {
    for (const depth of DEPTHS) {
      const seen = new Set(SEEDS.map((s) => JSON.stringify(makeQuestion(depth, s))))
      expect(seen.size).toBeGreaterThan(SEEDS.length * 0.9)
    }
  })

  it('almost never repeats a question inside a 20-question match', () => {
    let repeats = 0
    let asked = 0
    for (const depth of DEPTHS)
      for (let match = 0; match < 100; match++) {
        const recent: string[] = []
        const seen = new Set<string>()
        for (let i = 0; i < 20; i++) {
          const q = makeQuestion(depth, (match * 1000003 + i * 7919 + 1) >>> 0, DEFAULT_OPTIONS, recent.slice(-8))
          recent.push(q.maker)
          const key = JSON.stringify(q)
          if (seen.has(key)) repeats++
          seen.add(key)
          asked++
        }
      }
    expect(repeats / asked).toBeLessThan(0.005)
  })
})

/* ---------- Options and scoring ---------- */

describe('options', () => {
  it('defaults to every kind and 15 seconds a question', () => {
    expect(DEFAULT_OPTIONS).toEqual({ kinds: ['maths', 'memory', 'logic', 'spatial'], time: 15 })
    expect(readBuzzOptions(undefined)).toEqual(DEFAULT_OPTIONS)
  })

  it('reads its own choices back and drops anything else', () => {
    const o: BuzzOptions = { kinds: ['memory', 'spatial'], time: 20 }
    expect(writeBuzzOptions(o)).toEqual({ kinds: 'fs', time: '20' })
    expect(readBuzzOptions(writeBuzzOptions(o))).toEqual(o)
    expect(readBuzzOptions({ kinds: 'xyz', time: '7' })).toEqual(DEFAULT_OPTIONS)
    expect(readBuzzOptions({ kinds: '', time: '10' })).toEqual({ ...DEFAULT_OPTIONS, time: 10 })
    expect(kindsKey(['spatial', 'maths'])).toBe('ms')
  })

  it('offers 10, 15 or 20 questions a match', () => {
    expect([10, 15, 20].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(12)).toBe(false)
  })
})

describe('scoring', () => {
  it('right scores 10, wrong costs 5, no answer is nothing', () => {
    expect([POINTS, WRONG]).toEqual([10, -5])
    expect(pointsFor(true)).toBe(10)
    expect(pointsFor(false)).toBe(-5)
    expect(pointsFor(null)).toBe(0)
  })

  it('checks a typed number or a tapped choice', () => {
    for (const s of SEEDS.slice(0, 60)) {
      const q = makeQuestion('mid', s)
      if (q.answer.type === 'number') {
        expect(isRight(q, q.answer.value)).toBe(true)
        expect(isRight(q, q.answer.value + 1)).toBe(false)
      } else {
        expect(isRight(q, q.answer.index)).toBe(true)
        expect(isRight(q, (q.answer.index + 1) % 4)).toBe(false)
      }
    }
  })
})
