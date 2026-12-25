import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { id } from '../../i18n/id'
import type { Depth } from '../../store/settings'
import { DEFAULT_OPTIONS, LEVELS, LOCK_CHOICES, LOCK_KINDS, TIME_CHOICES, encipher, isRoundChoice, makeVault, opens, pointsFor, readVaultOptions, shareOut, writeVaultOptions, type Lock } from './logic'
import { SYMBOLS, clueText } from './text'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 40 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0)

const speaker = (dict: unknown) =>
  ((key: string, vars: Record<string, string | number> = {}) => {
    const text = key.split('.').reduce((node, part) => (node as Record<string, unknown>)[part], dict) as string
    return text.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v]))
  }) as Parameters<typeof clueText>[2]
const english = speaker(en)

/* A solver that reads only the English words, written apart from the game's own rules */

type Test = (x: number[]) => boolean
const N = (s: string) => Number(s)

/** What a line about dials means for a code */
function readDials(s: string, last: number[]): Test {
  let m: RegExpExecArray | null
  if ((m = /^([\d ]+) was tried\. Right digit, right dial: (\d)\. Right digit, wrong dial: (\d)$/.exec(s))) {
    const guess = m[1].split(' ').map(N)
    const [placed, moved] = [N(m[2]), N(m[3])]
    return (x) => {
      let [p, w] = [0, 0]
      guess.forEach((g, i) => (x[i] === g ? p++ : x.includes(g) ? w++ : 0))
      return p === placed && w === moved
    }
  }
  if ((m = /^Dial (\d) is (twice|three times) dial (\d)$/.exec(s))) return ((a, k, b) => (x: number[]) => x[a] === k * x[b])(N(m[1]) - 1, m[2] === 'twice' ? 2 : 3, N(m[3]) - 1)
  if ((m = /^Dial (\d) is (?:the same as|(\d) (more|less) than) dial (\d)( of the last code)?$/.exec(s))) {
    const [a, k, b, old] = [N(m[1]) - 1, m[2] ? N(m[2]) * (m[3] === 'less' ? -1 : 1) : 0, N(m[4]) - 1, !!m[5]]
    return (x) => x[a] === (old ? last : x)[b] + k
  }
  if ((m = /^Dials (\d) and (\d) add up to (\d+)$/.exec(s))) return ((a, b, n) => (x: number[]) => x[a] + x[b] === n)(N(m[1]) - 1, N(m[2]) - 1, N(m[3]))
  if ((m = /^All the dials add up to (\d+)$/.exec(s))) return ((n) => (x: number[]) => x.reduce((p, q) => p + q) === n)(N(m[1]))
  if ((m = /^Dial (\d) is (odd|even)$/.exec(s))) return ((a, r) => (x: number[]) => x[a] % 2 === r)(N(m[1]) - 1, m[2] === 'odd' ? 1 : 0)
  const [left, n] = s.split(' = ')
  const parts = left.split(' ')
  const on = parts.filter((_, i) => i % 2 === 0).map((c) => (SYMBOLS as readonly string[]).indexOf(c))
  if (on.includes(-1) || !n) throw new Error(`can't read "${s}"`)
  const op = { '+': (p: number, q: number) => p + q, '−': (p: number, q: number) => p - q, '×': (p: number, q: number) => p * q }[parts[1] as '+']
  return (x) => on.map((i) => x[i]).reduce(op) === N(n)
}

/** What a line about a row means; x is who stands in each place, by name */
function readRow(s: string): (x: string[]) => boolean {
  let m: RegExpExecArray | null
  const at = (x: string[], who: string) => x.indexOf(who) + 1
  if ((m = /^(\w+) stands just left of (\w+)$/.exec(s))) return ((a, b) => (x: string[]) => at(x, b) - at(x, a) === 1)(m[1], m[2])
  if ((m = /^(\w+) stands somewhere left of (\w+)$/.exec(s))) return ((a, b) => (x: string[]) => at(x, a) < at(x, b))(m[1], m[2])
  if ((m = /^Standing between (\w+) and (\w+): (\d)$/.exec(s))) return ((a, b, k) => (x: string[]) => Math.abs(at(x, a) - at(x, b)) - 1 === k)(m[1], m[2], N(m[3]))
  if ((m = /^(\w+) and (\w+) do not stand next to each other$/.exec(s))) return ((a, b) => (x: string[]) => Math.abs(at(x, a) - at(x, b)) !== 1)(m[1], m[2])
  if ((m = /^(\w+) does not stand at either end$/.exec(s))) return ((a) => (x: string[]) => x[0] !== a && x[x.length - 1] !== a)(m[1])
  if ((m = /^(\w+) is not in place (\d)$/.exec(s))) return ((a, p) => (x: string[]) => at(x, a) !== p)(m[1], N(m[2]))
  throw new Error(`can't read "${s}"`)
}

const orders = <T,>(xs: T[], n = xs.length): T[][] => (n === 0 ? [[]] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)], n - 1).map((r) => [x, ...r])))
const CODES = [3, 4].map((n) => orders([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], n))
const ROWS = new Map<number, number[][]>([4, 5, 6].map((n) => [n, orders(Array.from({ length: n }, (_, i) => i))]))

const says = (lock: Lock, t = english) => lock.clues.map((c) => clueText(c, lock, t))

/** Every code the given lines allow, up to two: more than one is all we need to know */
function solve(lock: Lock, lines: string[], last: number[]): string[] {
  const found = new Set<string>()
  if (lock.kind === 'order') {
    const names = lock.names!
    const tests = lines.map(readRow)
    for (const r of ROWS.get(names.length)!) {
      const x = r.map((i) => names[i])
      if (tests.every((f) => f(x))) found.add(names.slice(0, lock.code.length).map((who) => x.indexOf(who) + 1).join(''))
      if (found.size > 1) break
    }
    return [...found]
  }
  const tests = lines.map((s) => readDials(s, last))
  const zero = lock.kind === 'deduce'
  for (const x of CODES[lock.code.length - 3]) {
    if ((zero || !x.includes(0)) && tests.every((f) => f(x))) found.add(x.join(''))
    if (found.size > 1) break
  }
  return [...found]
}

/** Every vault the suite looks at, dealt once */
const VAULTS = DEPTHS.flatMap((depth) => SEEDS.map((seed) => ({ depth, seed, locks: makeVault(depth, seed, 8) })))
const LOCKS = VAULTS.flatMap(({ depth, seed, locks }) => locks.map((lock, i) => ({ depth, name: `${depth} ${seed} lock ${i + 1} ${lock.kind}`, lock, last: i ? locks[i - 1].code : [] })))
const isSeries = (l: Lock) => l.clues[0].t === 'series'

describe('locks', () => {
  it('have exactly one code, and no spare piece', () => {
    const bad: string[] = []
    for (const { name, lock, last } of LOCKS) {
      if (lock.kind === 'cipher' || isSeries(lock)) continue
      const lines = says(lock)
      if (solve(lock, lines, last).join() !== lock.code.join('')) bad.push(`${name}: ${solve(lock, lines, last)} is not ${lock.code.join('')}`)
      lines.forEach((_, i) => {
        if (solve(lock, lines.filter((_, k) => k !== i), last).length < 2) bad.push(`${name}: "${lines[i]}" is spare`)
      })
    }
    expect(bad).toEqual([])
  })

  it('have ciphers that read back to the code, in both languages', () => {
    const bad: string[] = []
    const keys = new Set<string>()
    for (const { name, lock, last } of LOCKS.filter((x) => x.lock.kind === 'cipher')) {
      for (const dict of [en, id]) {
        const words = dict.vault.digits.toUpperCase().split(' ')
        const t = speaker(dict)
        // The key in English words, the digits in the player's own
        const rule = clueText(lock.clues[0], lock, english)
        const by = /dial (\d) of the last code/.exec(rule) ? last[N(/dial (\d)/.exec(rule)![1]) - 1] : N(/forward (\d)/.exec(rule)?.[1] ?? '0')
        const creep = rule.startsWith('The first')
        const flipped = rule.startsWith('The alphabet')
        keys.add(rule.replace(/\d/g, 'n'))
        const code = lock.clues.slice(1).map((c) => {
          const seen = clueText(c, lock, t).split(': ')[1]
          const plain = [...seen].map((ch, i) => {
            const n = ch.charCodeAt(0) - 65
            return String.fromCharCode(65 + (flipped ? 25 - n : (n - by - (creep ? i : 0) + 52) % 26))
          })
          return words.indexOf(plain.join(''))
        })
        if (code.join() !== lock.code.join()) bad.push(`${name}: ${code}`)
      }
    }
    expect(bad).toEqual([])
    expect(keys.size).toBe(5)
  })

  it('have series whose gap follows from the numbers around it', () => {
    // Each rule as a check on six numbers, tried with every digit in the gap
    const rules: ((s: number[]) => boolean)[] = [
      (s) => s.every((n, i) => i < 2 || n - s[i - 1] === s[1] - s[0]),
      (s) => s.every((n, i) => i < 1 || n === 2 * s[i - 1]),
      (s) => s[1] > s[0] && s.every((n, i) => i < 2 || n - s[i - 1] === s[i - 1] - s[i - 2] + 1),
      (s) => s.every((n, i) => i < 3 || n - s[i - 1] === s[i - 2] - s[i - 3]),
      (s) => s.every((n, i) => i < 2 || n === s[i - 1] + s[i - 2]),
    ]
    const bad: string[] = []
    for (const { name, lock } of LOCKS.filter((x) => isSeries(x.lock)))
      says(lock).forEach((line) => {
        const m = /^Dial (\d): (.+)$/.exec(line)!
        const digit = lock.code[N(m[1]) - 1]
        const fits = Array.from({ length: 10 }, (_, n) => n).filter((n) => rules.some((r) => r(m[2].split(', ').map((x) => (x === '?' ? n : N(x))))))
        if (fits.join() !== String(digit)) bad.push(`${name}: ${line} takes ${fits}, not ${digit}`)
      })
    expect(bad).toEqual([])
    // The gap turns up all along the series, not just at its start
    const gaps = LOCKS.filter((x) => isSeries(x.lock)).flatMap((x) => x.lock.clues.map((c) => (c.t === 'series' ? c.terms.indexOf(null) : -1)))
    for (let i = 0; i < 6; i++) expect(gaps.filter((g) => g === i).length / gaps.length, `gap ${i}`).toBeLessThan(0.45)
    expect(new Set(gaps).size).toBe(6)
  })

  it('come in 3 to 6 pieces, so there is something to share', () => {
    for (const { name, lock, depth } of LOCKS) {
      expect(lock.clues.length, name).toBeGreaterThanOrEqual(3)
      expect(lock.clues.length, name).toBeLessThanOrEqual(6)
      expect(lock.code.length, name).toBe(LEVELS[depth].dials)
    }
  })

  it('open for their own code only', () => {
    const { lock } = LOCKS[0]
    expect(opens(lock, lock.code)).toBe(true)
    expect(opens(lock, lock.code.map((n) => (n + 1) % 10))).toBe(false)
    expect(opens(lock, lock.code.slice(1))).toBe(false)
    expect(opens(lock, [])).toBe(false)
  })
})

describe('vaults', () => {
  it('have every kind of lock in the first four, and none twice running', () => {
    for (const { locks } of VAULTS) {
      expect(new Set(locks.slice(0, 4).map((l) => l.kind)).size).toBe(LOCK_KINDS.length)
      expect(locks.every((l, i) => !i || l.kind !== locks[i - 1].kind)).toBe(true)
    }
  })
  it('chain locks through the last code from mid on, never on shallow', () => {
    const chained = (d: Depth) => VAULTS.filter((v) => v.depth === d && v.locks.some((l) => says(l).some((s) => s.includes('last code')))).length
    expect(chained('shallow')).toBe(0)
    expect(chained('mid')).toBeGreaterThan(SEEDS.length / 2)
    expect(chained('deep')).toBeGreaterThan(SEEDS.length / 2)
    // The first lock has no code before it
    for (const v of VAULTS) expect(says(v.locks[0]).join().includes('last code')).toBe(false)
  })
  it('are the same from the same seed', () => {
    for (const depth of DEPTHS) expect(makeVault(depth, 5, 6)).toEqual(makeVault(depth, 5, 6))
  })
  it('are worded in Indonesian too, with nothing left blank', () => {
    const t = speaker(id)
    for (const { lock } of LOCKS) for (const s of says(lock, t)) expect(s).not.toMatch(/[{}]|undefined/)
  })
})

describe('encipher', () => {
  it('moves letters as its key says', () => {
    expect(encipher('zero', { how: 'shift', by: 3 })).toBe('CHUR')
    expect(encipher('nine', { how: 'mirror' })).toBe('MRMV')
    expect(encipher('one', { how: 'creep', by: 1 })).toBe('PPH')
  })
})

describe('shareOut', () => {
  it('gives everyone a piece, uses them all, and gives nobody everything', () => {
    for (let pieces = 3; pieces <= 6; pieces++)
      for (let players = 1; players <= 16; players++)
        for (let lock = 0; lock < 8; lock++) {
          const hands = shareOut(pieces, players, lock)
          expect(hands).toHaveLength(players)
          expect(new Set(hands.flat()).size).toBe(pieces)
          for (const h of hands) {
            expect(h.length).toBeGreaterThan(0)
            expect(new Set(h).size).toBe(h.length)
            if (players > 1) expect(h.length).toBeLessThan(pieces)
          }
        }
  })
})

describe('scoring and options', () => {
  it('pays 10 a lock, and 1 per half minute left once the door is open', () => {
    expect(pointsFor(0, 6, 600000)).toBe(0)
    expect(pointsFor(5, 6, 600000)).toBe(50)
    expect(pointsFor(6, 6, 0)).toBe(60)
    expect(pointsFor(6, 6, 299999)).toBe(69)
    expect(pointsFor(6, 6, -5)).toBe(60)
  })
  it('reads options back, and falls back when it cannot', () => {
    for (const locks of LOCK_CHOICES) for (const time of TIME_CHOICES) expect(readVaultOptions(writeVaultOptions({ locks, time }))).toEqual({ locks, time })
    for (const raw of [undefined, {}, { locks: '5', time: 'x' }, { locks: null, time: '' }]) expect(readVaultOptions(raw)).toEqual(DEFAULT_OPTIONS)
    expect([0, 1, 2, 3, 4].filter(isRoundChoice)).toEqual([1, 2, 3])
  })
})
