import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Cipher Sums: every letter hides a digit. Same letter, same digit; different letters,
  different digits; no number starts with 0.

  A round is a chain of three sums that share one key, so a letter keeps its digit from
  one sum to the next. Each sum has exactly one solution once the letters of the sums
  before it are known: the first can be cracked on its own, and every one after starts
  with a head start and brings at least one new letter.

  The first sum is always an addition; with subtraction on, at least one of the two after
  it is a subtraction. No number is one digit repeated, like 444.

  Pure and seeded like the other games, so every phone in a room deals the same chain.
  Sums are built by drawing numbers from a small set of digits, so digits repeat and the
  letters pin each other down, and every candidate goes through the solver before it is
  kept.
*/

/** Letters a cipher can use: no I, O or Q, which read too much like 1, 0 and O */
export const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'
/** Sums in a round's chain */
export const CHAIN = 3

/** Digits in each number, by depth */
export const LENGTH: Record<Depth, number> = { shallow: 2, mid: 3, deep: 4 }
/** How many different digits the first sum of a chain uses, by depth, inclusive */
export const FIRST_DIGITS: Record<Depth, [number, number]> = { shallow: [4, 5], mid: [5, 6], deep: [5, 7] }
/** How many new digits each later sum brings, inclusive */
export const LATER_DIGITS: [number, number] = [1, 3]

/** Seconds on the clock each round, for the whole chain */
export const TIME_CHOICES = [60, 90, 120, 180] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 120

/** Numbers added together in an addition; a subtraction always takes one number from another */
export const TERM_CHOICES = [2, 3] as const
export type Terms = (typeof TERM_CHOICES)[number]
export const DEFAULT_TERMS: Terms = 2

/** Time a player who buzzed on a shared device has to crack the sum in front of them */
export const SOLVE_MS = 45000

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 3

/* ---------- Options ---------- */

export interface CipherOptions {
  /** Some sums in a chain are subtractions, at least one of them */
  sub: boolean
  terms: Terms
  time: Time
}

export const DEFAULT_OPTIONS: CipherOptions = { sub: false, terms: DEFAULT_TERMS, time: DEFAULT_TIME }

const choice = <T extends number>(raw: string | null | undefined, list: readonly T[], fallback: T): T => {
  const n = Number(raw)
  return raw != null && raw !== '' && (list as readonly number[]).includes(n) ? (n as T) : fallback
}

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readCipherOptions(raw: Partial<Record<string, string | null>> | undefined): CipherOptions {
  return {
    sub: raw?.sub === '1',
    terms: choice(raw?.terms, TERM_CHOICES, DEFAULT_TERMS),
    time: choice(raw?.time, TIME_CHOICES, DEFAULT_TIME),
  }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeCipherOptions = (o: CipherOptions): Record<string, string> => ({
  sub: o.sub ? '1' : '0',
  terms: String(o.terms),
  time: String(o.time),
})

/* ---------- Sums ---------- */

/**
 * One sum, as it is written. An addition adds its terms up to the result; a subtraction
 * takes its second term from its first, leaving the result
 */
export interface CipherSum {
  op: 'add' | 'sub'
  terms: string[]
  result: string
}

/** Every sum as an addition, which is how it is solved and checked: a − b = c is c + b = a */
export function asAddition(s: CipherSum): { addends: string[]; total: string } {
  return s.op === 'add' ? { addends: s.terms, total: s.result } : { addends: [s.terms[1], s.result], total: s.terms[0] }
}

/** The words of a sum from top to bottom, result last */
export const wordsOf = (s: CipherSum) => [...s.terms, s.result]

/** A sum's letters, in the order they are first read: left to right, top to bottom */
export function lettersOf(s: CipherSum): string[] {
  return [...new Set(wordsOf(s).join(''))]
}

/** Columns a sum spans when written out, counted from the right */
export const widthOf = (s: CipherSum) => Math.max(...wordsOf(s).map((w) => w.length))

/** A sum as one line of letters, like "AB + CD = EFG" */
export const writeSum = (s: CipherSum) => `${s.terms.join(s.op === 'add' ? ' + ' : ' − ')} = ${s.result}`

/** A sum as one line of digits, from the key */
export function solveLine(s: CipherSum, key: Readonly<Record<string, number>>) {
  const num = (w: string) => w.split('').map((l) => key[l]).join('')
  return `${s.terms.map(num).join(s.op === 'add' ? ' + ' : ' − ')} = ${num(s.result)}`
}

/** The letter of a word in a column counted from the right, or null past its start */
const at = (word: string, col: number) => (col < word.length ? word[word.length - 1 - col] : null)

/**
 * How many ways a sum can be solved, given the letters already known, counting no further
 * than the limit. Works column by column from the right, carrying as it goes, so a wrong
 * guess is dropped as soon as its column fails
 */
export function countSolutions(s: CipherSum, known: Readonly<Record<string, number>>, limit = Infinity): number {
  const { addends, total } = asAddition(s)
  const width = total.length
  if (addends.some((a) => a.length > width)) return 0
  const leading = new Set(wordsOf(s).map((w) => w[0]))
  const value = new Map<string, number>(Object.entries(known))
  // A letter already known as 0 can't start a number here either
  if ([...leading].some((l) => value.get(l) === 0)) return 0
  const used = new Set(value.values())
  let count = 0

  const assign = (letter: string, d: number, then: () => void) => {
    value.set(letter, d)
    used.add(d)
    then()
    value.delete(letter)
    used.delete(d)
  }

  // Column col, carrying in carry, having added the first i addends' digits into acc
  const go = (col: number, carry: number, i: number, acc: number): void => {
    if (count >= limit) return
    if (col === width) {
      if (carry === 0) count++
      return
    }
    if (i < addends.length) {
      const letter = at(addends[i], col)
      if (letter === null) return go(col, carry, i + 1, acc)
      const known = value.get(letter)
      if (known !== undefined) return go(col, carry, i + 1, acc + known)
      for (let d = 0; d <= 9; d++) {
        if (used.has(d) || (d === 0 && leading.has(letter))) continue
        assign(letter, d, () => go(col, carry, i + 1, acc + d))
      }
      return
    }
    const sum = acc + carry
    const digit = sum % 10
    const next = Math.floor(sum / 10)
    const letter = total[width - 1 - col]
    const known = value.get(letter)
    if (known !== undefined) {
      if (known === digit) go(col + 1, next, 0, 0)
      return
    }
    if (used.has(digit) || (digit === 0 && leading.has(letter))) return
    assign(letter, digit, () => go(col + 1, next, 0, 0))
  }

  go(0, 0, 0, 0)
  return count
}

/* ---------- Dealing a chain ---------- */

export interface Chain {
  /** Every letter in the chain and its digit */
  key: Record<string, number>
  sums: CipherSum[]
  /** The letters each sum brings for the first time */
  fresh: string[][]
}

/** How many times a sum is drawn before its digits are drawn again */
const SUM_TRIES = 150
/** How many sets of new digits a sum gets before its chain starts over */
const STAGE_TRIES = 12
/** How many times a chain starts over before a seed gives up; the tests make sure it never comes to that */
const CHAIN_TRIES = 200

const digitsOf = (n: number) => String(n).split('').map(Number)

/**
 * Draws one sum from a set of digits: its numbers use only those digits, every new digit
 * shows up, and it has exactly one solution given the letters already known
 */
function drawSum(r: () => number, depth: Depth, op: CipherSum['op'], terms: Terms, pool: number[], fresh: number[], known: Record<string, number>, letter: string[]): CipherSum | null {
  const len = LENGTH[depth]
  const lead = pool.filter((d) => d !== 0)
  if (!lead.length) return null
  const draw = () => {
    let n = lead[Math.floor(r() * lead.length)]
    for (let i = 1; i < len; i++) n = n * 10 + pool[Math.floor(r() * pool.length)]
    return n
  }
  const inPool = new Set(pool)
  for (let t = 0; t < SUM_TRIES; t++) {
    let nums: number[]
    let result: number
    if (op === 'add') {
      nums = Array.from({ length: terms }, draw)
      result = nums.reduce((a, b) => a + b, 0)
    } else {
      const [a, b] = [draw(), draw()].sort((x, y) => y - x)
      nums = [a, b]
      result = a - b
      // Every word has at least two digits, so none of them can be a lone 0
      if (result < 10) continue
    }
    // A number that is one digit over and over, like 444, gives itself away
    if ([...nums, result].some((n) => new Set(digitsOf(n)).size === 1)) continue
    const all = [...nums, result].flatMap(digitsOf)
    if (!all.every((d) => inPool.has(d))) continue
    if (!fresh.every((d) => all.includes(d))) continue
    const word = (n: number) => digitsOf(n).map((d) => letter[d]).join('')
    const sum: CipherSum = { op, terms: nums.map(word), result: word(result) }
    // A later sum has to lean on at least one letter cracked before it
    if (Object.keys(known).length && !lettersOf(sum).some((l) => l in known)) continue
    if (countSolutions(sum, known, 2) === 1) return sum
  }
  return null
}

/** Deals a round's chain from a seed: the same seed and choices give the same chain on every phone */
export function makeChain(depth: Depth, seed: number, o: CipherOptions = DEFAULT_OPTIONS): Chain {
  const r = rng(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
  const shuffle = <T,>(list: readonly T[]) => {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }

  for (let attempt = 0; attempt < CHAIN_TRIES; attempt++) {
    // A fresh key every try: which letter stands for each digit
    const letter = shuffle(LETTERS.split('')).slice(0, 10)
    // The first sum is always an addition: a subtraction on its own has too few columns to
    // pin its letters down, but after one sum is cracked it has a head start like any other
    const ops: CipherSum['op'][] = Array.from({ length: CHAIN }, (_, k) => (k > 0 && o.sub && r() < 0.5 ? 'sub' : 'add'))
    if (o.sub && !ops.includes('sub')) ops[int(1, CHAIN - 1)] = 'sub'

    const key: Record<string, number> = {}
    const sums: CipherSum[] = []
    const fresh: string[][] = []
    for (let k = 0; k < CHAIN; k++) {
      const knownDigits = Object.values(key)
      // A sum that won't come out with one set of new digits gets a few more sets before the chain starts over
      let sum: CipherSum | null = null
      let newDigits: number[] = []
      for (let stage = 0; stage < STAGE_TRIES && !sum; stage++) {
        const unused = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !knownDigits.includes(d)))
        // Leave at least one new digit for every sum still to come
        const room = unused.length - (CHAIN - 1 - k)
        const [lo, hi] = k === 0 ? FIRST_DIGITS[depth] : LATER_DIGITS
        const count = Math.min(int(lo, hi), room)
        if (count < 1) break
        newDigits = unused.slice(0, count)
        sum = drawSum(r, depth, ops[k], o.terms, [...knownDigits, ...newDigits], newDigits, { ...key }, letter)
      }
      if (!sum) break
      const order = lettersOf(sum)
      sums.push(sum)
      fresh.push(newDigits.map((d) => letter[d]).sort((a, b) => order.indexOf(a) - order.indexOf(b)))
      for (const d of newDigits) key[letter[d]] = d
    }
    if (sums.length === CHAIN) return { key, sums, fresh }
  }
  throw new Error(`No chain for seed ${seed} at ${depth}`)
}

/* ---------- Guessing and checking ---------- */

/** What a player has put down so far: a digit for each letter they have filled in */
export type Guess = Record<string, number>

/**
 * Puts a digit on a letter, or clears it with null. Letters cracked in earlier sums are
 * locked and don't change, and neither does a digit they hold. Different letters always
 * hold different digits: a digit already on another open letter moves here
 */
export function place(guess: Readonly<Guess>, locked: ReadonlySet<string>, letter: string, digit: number | null): Guess {
  if (locked.has(letter)) return { ...guess }
  const next = { ...guess }
  if (digit === null) {
    delete next[letter]
    return next
  }
  const holder = Object.keys(next).find((l) => l !== letter && next[l] === digit)
  if (holder && locked.has(holder)) return next
  if (holder) delete next[holder]
  next[letter] = digit
  return next
}

/** A column, counted from the right: not all filled in yet (or waiting on one that isn't), adding up, or not */
export type ColumnState = 'open' | 'ok' | 'off'

export interface Check {
  /** One per column the sum spans, counted from the right */
  columns: ColumnState[]
  filled: boolean
  solved: boolean
}

/**
 * Reads a sum against a guess, column by column from the right, the way it is checked by
 * hand: each column with the carry from the one before. A column with a blank, or any
 * column left of it, stays open, since its carry isn't known. A number starting with 0
 * marks its first column off
 */
export function checkSum(s: CipherSum, guess: Readonly<Guess>): Check {
  const { addends, total } = asAddition(s)
  const width = widthOf(s)
  const columns: ColumnState[] = []
  let carry: number | null = 0
  for (let col = 0; col < width; col++) {
    const letters = [...addends.map((w) => at(w, col)), at(total, col)].filter((l): l is string => l !== null)
    if (carry === null || letters.some((l) => guess[l] === undefined)) {
      columns.push('open')
      carry = null
      continue
    }
    const sum = addends.reduce((acc, w) => {
      const l = at(w, col)
      return acc + (l === null ? 0 : guess[l])
    }, carry)
    const want = at(total, col)
    columns.push(want !== null && sum % 10 === guess[want] ? 'ok' : 'off')
    carry = Math.floor(sum / 10)
  }
  // The carry out of the top column has nowhere to go
  if (carry !== null && carry > 0) columns[width - 1] = 'off'
  for (const w of wordsOf(s)) if (guess[w[0]] === 0) columns[w.length - 1] = 'off'
  const filled = lettersOf(s).every((l) => guess[l] !== undefined)
  return { columns, filled, solved: filled && columns.every((c) => c === 'ok') }
}

/* ---------- Scoring ---------- */

/** Every sum cracked scores 10 */
export const SOLVED_POINTS = 10

/** The most a finished chain in a room can add for speed */
export const ROOM_BONUS = 5

export const pointsFor = (solved: number) => solved * SOLVED_POINTS

/**
 * Points in a room: 10 for every sum cracked, and a whole chain adds up to 5 more the
 * sooner it is finished, so a quick finish beats a slow one
 */
export function roomPoints(solved: number, msTaken: number | null, roundMs: number): number {
  const base = pointsFor(solved)
  if (solved < CHAIN || msTaken === null) return base
  const share = Math.max(0, Math.min(1, 1 - msTaken / roundMs))
  return base + Math.round(ROOM_BONUS * share)
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
