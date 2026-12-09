import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  CHAIN,
  DEFAULT_OPTIONS,
  LENGTH,
  LETTERS,
  ROOM_BONUS,
  TERM_CHOICES,
  asAddition,
  checkSum,
  countSolutions,
  lettersOf,
  makeChain,
  place,
  pointsFor,
  readCipherOptions,
  roomPoints,
  widthOf,
  wordsOf,
  writeCipherOptions,
  type CipherOptions,
  type CipherSum,
  type Guess,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SETUPS: CipherOptions[] = [false, true].flatMap((sub) => TERM_CHOICES.map((terms) => ({ sub, terms, time: 120 as const })))
const SEEDS = Array.from({ length: 25 }, (_, i) => (i * 2654435761 + 12345) >>> 0)

const valueOf = (word: string, key: Readonly<Record<string, number>>) => Number(word.split('').map((l) => key[l]).join(''))

describe('options', () => {
  it('defaults to additions of two numbers over two minutes', () => {
    expect(readCipherOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(DEFAULT_OPTIONS).toEqual({ sub: false, terms: 2, time: 120 })
  })
  it('reads its own choices back and drops anything else', () => {
    const o: CipherOptions = { sub: true, terms: 3, time: 60 }
    expect(readCipherOptions(writeCipherOptions(o))).toEqual(o)
    expect(readCipherOptions({ sub: 'yes', terms: '4', time: '75' })).toEqual(DEFAULT_OPTIONS)
    expect(readCipherOptions({ sub: null, terms: '', time: null })).toEqual(DEFAULT_OPTIONS)
  })
})

describe('solving', () => {
  const sendMoreMoney: CipherSum = { op: 'add', terms: ['SEND', 'MORE'], result: 'MONEY' }

  it('finds the one solution of a classic', () => {
    expect(countSolutions(sendMoreMoney, {})).toBe(1)
  })
  it('counts every solution of a loose sum, and stops at the limit', () => {
    const loose: CipherSum = { op: 'add', terms: ['AB', 'CD'], result: 'EF' }
    expect(countSolutions(loose, {})).toBeGreaterThan(10)
    expect(countSolutions(loose, {}, 2)).toBe(2)
  })
  it('uses the letters already known', () => {
    const known = { S: 9, E: 5, N: 6, D: 7, M: 1, O: 0, R: 8, Y: 2 }
    expect(countSolutions(sendMoreMoney, known)).toBe(1)
    expect(countSolutions(sendMoreMoney, { ...known, Y: 3 })).toBe(0)
  })
  it('never lets a number start with 0', () => {
    // 5D + 5D runs past 100, so C can be 0: it is in the middle of its number, not at the start
    expect(countSolutions({ op: 'add', terms: ['AD', 'AD'], result: 'BCE' }, { A: 5 })).toBeGreaterThan(0)
    expect(countSolutions({ op: 'add', terms: ['AB', 'CD'], result: 'EF' }, { A: 0 })).toBe(0)
  })
  it('solves a subtraction as the addition behind it', () => {
    const s: CipherSum = { op: 'sub', terms: ['ABC', 'DE'], result: 'FG' }
    expect(asAddition(s)).toEqual({ addends: ['DE', 'FG'], total: 'ABC' })
    expect(widthOf(s)).toBe(3)
    expect(wordsOf(s)).toEqual(['ABC', 'DE', 'FG'])
  })
})

describe('dealing a chain', () => {
  it('is the same for the same seed and choices, on every phone', () => {
    const o: CipherOptions = { sub: true, terms: 2, time: 90 }
    expect(makeChain('mid', 42, o)).toEqual(makeChain('mid', 42, o))
    expect(makeChain('mid', 42, o)).not.toEqual(makeChain('mid', 43, o))
  })

  for (const depth of DEPTHS) {
    for (const o of SETUPS) {
      it(`deals linked sums that each have one solution: ${depth}, ${o.sub ? 'with' : 'no'} subtraction, ${o.terms} terms`, () => {
        for (const seed of SEEDS) {
          const { key, sums, fresh } = makeChain(depth, seed, o)
          expect(sums).toHaveLength(CHAIN)
          expect(fresh).toHaveLength(CHAIN)

          // The key: letters from the cipher alphabet, each on its own digit
          expect(Object.keys(key).every((l) => LETTERS.includes(l))).toBe(true)
          expect(new Set(Object.values(key)).size).toBe(Object.keys(key).length)

          // The first sum adds; with subtraction on, at least one after it takes away
          expect(sums[0].op).toBe('add')
          if (o.sub) expect(sums.some((s) => s.op === 'sub')).toBe(true)
          else expect(sums.every((s) => s.op === 'add')).toBe(true)

          const known: Record<string, number> = {}
          sums.forEach((s, k) => {
            // Its numbers are as long as the depth says, and as many as the choices say
            expect(s.terms).toHaveLength(s.op === 'add' ? o.terms : 2)
            expect(s.terms.every((w) => w.length === LENGTH[depth])).toBe(true)

            // The key makes it true, with no number starting with 0 and none one digit repeated
            const nums = s.terms.map((w) => valueOf(w, key))
            const result = valueOf(s.result, key)
            expect(s.op === 'add' ? nums.reduce((a, b) => a + b, 0) : nums[0] - nums[1]).toBe(result)
            for (const w of wordsOf(s)) {
              expect(w.length).toBeGreaterThanOrEqual(2)
              expect(key[w[0]]).not.toBe(0)
              expect(new Set(w).size).toBeGreaterThan(1)
            }

            // It brings at least one new letter, leans on one from before, and has one solution given those
            const letters = lettersOf(s)
            expect(fresh[k]).toEqual(letters.filter((l) => !(l in known)))
            expect(fresh[k].length).toBeGreaterThan(0)
            if (k > 0) expect(letters.some((l) => l in known)).toBe(true)
            expect(countSolutions(s, known)).toBe(1)
            expect(checkSum(s, key).solved).toBe(true)
            for (const l of letters) known[l] = key[l]
          })
          expect(Object.keys(known).sort()).toEqual(Object.keys(key).sort())
        }
      })
    }
  }
})

describe('checking a sum', () => {
  // 47 + 58 = 105
  const s: CipherSum = { op: 'add', terms: ['AB', 'CD'], result: 'EFG' }
  const key: Guess = { A: 4, B: 7, C: 5, D: 8, E: 1, F: 0, G: 5 }
  // G and C can't share 5 in a real cipher; this sum is only for reading columns
  const right: Guess = { ...key }

  it('passes the key', () => {
    expect(checkSum(s, right)).toEqual({ columns: ['ok', 'ok', 'ok'], filled: true, solved: true })
  })
  it('leaves a column with a blank open, and every column left of it, since the carry is unknown', () => {
    const { B: _, ...noB } = right
    expect(checkSum(s, noB)).toEqual({ columns: ['open', 'open', 'open'], filled: false, solved: false })
    const { A: __, ...noA } = right
    expect(checkSum(s, noA).columns).toEqual(['ok', 'open', 'open'])
  })
  it('marks only the column that fails, carrying what the guess really adds up to', () => {
    // 47 + 58 with F as 9: the tens add to 10, not 9
    expect(checkSum(s, { ...right, F: 9 }).columns).toEqual(['ok', 'off', 'ok'])
    // The ones put down as 6 instead of 5: 7 + 8 = 15 doesn't end in 6
    expect(checkSum(s, { ...right, G: 6 }).columns).toEqual(['off', 'ok', 'ok'])
  })
  it('marks a carry with nowhere to go, and a number starting with 0', () => {
    // 47 + 58 = 105 written as a two-digit total
    const short: CipherSum = { op: 'add', terms: ['AB', 'CD'], result: 'FG' }
    expect(checkSum(short, right).columns).toEqual(['ok', 'off'])
    expect(checkSum(s, { ...right, E: 0 }).columns[2]).toBe('off')
  })
  it('reads a subtraction in the columns it is written in', () => {
    // 105 − 58 = 47
    const sub: CipherSum = { op: 'sub', terms: ['EFG', 'CD'], result: 'AB' }
    expect(checkSum(sub, right)).toEqual({ columns: ['ok', 'ok', 'ok'], filled: true, solved: true })
    expect(checkSum(sub, { ...right, B: 6 }).columns).toEqual(['off', 'ok', 'ok'])
  })
})

describe('placing digits', () => {
  const locked = new Set(['A'])
  const guess: Guess = { A: 4, B: 7 }

  it('puts a digit on a letter, and clears it', () => {
    expect(place(guess, locked, 'C', 2)).toEqual({ A: 4, B: 7, C: 2 })
    expect(place(guess, locked, 'B', null)).toEqual({ A: 4 })
  })
  it('moves a digit from another open letter, so letters never share one', () => {
    expect(place(guess, locked, 'C', 7)).toEqual({ A: 4, C: 7 })
  })
  it('leaves cracked letters and their digits alone', () => {
    expect(place(guess, locked, 'A', 5)).toEqual(guess)
    expect(place(guess, locked, 'A', null)).toEqual(guess)
    expect(place(guess, locked, 'C', 4)).toEqual(guess)
  })
  it('never changes the guess it was given', () => {
    const before = { ...guess }
    place(guess, locked, 'C', 7)
    expect(guess).toEqual(before)
  })
})

describe('scoring', () => {
  it('gives 10 for every sum cracked', () => {
    expect(pointsFor(0)).toBe(0)
    expect(pointsFor(2)).toBe(20)
    expect(pointsFor(CHAIN)).toBe(30)
  })
  it('adds up to 5 in a room for finishing the whole chain quickly', () => {
    expect(ROOM_BONUS).toBe(5)
    expect(roomPoints(3, 0, 120000)).toBe(35)
    expect(roomPoints(3, 60000, 120000)).toBe(33)
    expect(roomPoints(3, 120000, 120000)).toBe(30)
    expect(roomPoints(3, 121500, 120000)).toBe(30)
    // No bonus for a chain left unfinished, however quick
    expect(roomPoints(2, 1000, 120000)).toBe(20)
    expect(roomPoints(0, null, 120000)).toBe(0)
  })
})
