import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Vault Run: a chain of locks. Each lock is a row of dials set to one code of digits, and
  opening it brings up the next. There are four kinds: a code to deduce, a cipher, an
  order to work out, and number patterns.

  A lock's clues come as separate pieces. No piece is spare: take any one away and more
  than one code fits, so a team that holds them on different phones has to talk. All of
  them together leave exactly one code.

  Pure and seeded like the other games, so every phone deals the same vault.
*/

/* ---------- Locks ---------- */

export const LOCK_KINDS = ['deduce', 'cipher', 'order', 'pattern'] as const
export type LockKind = (typeof LOCK_KINDS)[number]

/** Dials are counted from 0 here and from 1 in words */
export type Clue =
  /* A code to deduce */
  /** A code someone tried: how many digits are right and in place, and right but out of place */
  | { t: 'tried'; code: number[]; placed: number; moved: number }
  | { t: 'times'; a: number; b: number; k: number }
  | { t: 'more'; a: number; b: number; k: number }
  | { t: 'sum'; a: number; b: number; n: number }
  | { t: 'total'; n: number }
  | { t: 'odd' | 'even'; a: number }
  /** Dial a against dial b of the code that opened the lock before: k more, or less below 0 */
  | { t: 'before'; a: number; b: number; k: number }
  /* A cipher */
  /** The digit on a dial, written as a word in the player's language and then enciphered */
  | { t: 'word'; a: number; digit: number; key: Key }
  | { t: 'key'; key: Key }
  /* An order: who stands where, by number into the lock's names */
  | { t: 'next'; a: number; b: number }
  | { t: 'left'; a: number; b: number }
  | { t: 'apart'; a: number; b: number; k: number }
  | { t: 'notNext'; a: number; b: number }
  | { t: 'notEnd'; a: number }
  | { t: 'notAt'; a: number; at: number }
  /* Number patterns */
  | { t: 'series'; a: number; terms: (number | null)[] }
  | { t: 'eq'; op: '+' | '−' | '×'; on: number[]; n: number }

/** How letters were moved: on by a number of places, on by one more each letter, or A for Z, B for Y */
export type Key = { how: 'shift' | 'creep'; by: number; /** The dial of the code before that gives the number */ from?: number } | { how: 'mirror' }

export interface Lock {
  kind: LockKind
  code: number[]
  clues: Clue[]
  /** Order locks: who stands in the row. The first of them are the ones the dials ask for */
  names?: string[]
}

const NAMES = ['Ayu', 'Bram', 'Citra', 'Dewi', 'Elias', 'Freya', 'Hugo', 'Ines', 'Kai', 'Lars', 'Nadia', 'Rina', 'Tomas', 'Yuki']

/* ---------- Depth ---------- */

export interface Level {
  dials: number
  /** How many stand in an order lock's row */
  row: number
  /** Whether a lock may use the code of the one before */
  chained: boolean
  keys: readonly Key['how'][]
  rules: readonly Rule[]
  ops: readonly ('+' | '−' | '×')[]
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { dials: 3, row: 4, chained: false, keys: ['shift'], rules: ['step', 'double'], ops: ['+', '−'] },
  mid: { dials: 4, row: 5, chained: true, keys: ['shift', 'mirror'], rules: ['step', 'double', 'grow', 'swap'], ops: ['+', '−', '×'] },
  deep: { dials: 4, row: 6, chained: true, keys: ['shift', 'mirror', 'creep'], rules: ['double', 'grow', 'swap', 'pair'], ops: ['+', '−', '×'] },
}

/* ---------- Options ---------- */

/** Locks between the player and the door */
export const LOCK_CHOICES = [4, 6, 8] as const
export type LockCount = (typeof LOCK_CHOICES)[number]
/** Minutes for the whole vault */
export const TIME_CHOICES = [10, 15, 20] as const
export type Time = (typeof TIME_CHOICES)[number]
/** Vaults in a match */
export const ROUND_CHOICES = [1, 2, 3] as const
export const DEFAULT_ROUNDS = 1
export const isRoundChoice = (n: number): n is (typeof ROUND_CHOICES)[number] => (ROUND_CHOICES as readonly number[]).includes(n)

export interface VaultOptions {
  locks: LockCount
  time: Time
}
export const DEFAULT_OPTIONS: VaultOptions = { locks: 6, time: 15 }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readVaultOptions(raw: Partial<Record<string, string | null>> | undefined): VaultOptions {
  return {
    locks: LOCK_CHOICES.find((n) => String(n) === raw?.locks) ?? DEFAULT_OPTIONS.locks,
    time: TIME_CHOICES.find((n) => String(n) === raw?.time) ?? DEFAULT_OPTIONS.time,
  }
}
export const writeVaultOptions = (o: VaultOptions): Record<string, string> => ({ locks: String(o.locks), time: String(o.time) })

/* ---------- Whether a clue fits ---------- */

const span = (n: number) => Array.from({ length: n }, (_, i) => i)
const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

/** Whether a clue about digits allows a code; `before` is the code of the lock before */
function fitsCode(c: Clue, code: readonly number[], before: readonly number[]): boolean {
  switch (c.t) {
    case 'tried': {
      const placed = c.code.filter((n, i) => code[i] === n).length
      return placed === c.placed && c.code.filter((n) => code.includes(n)).length - placed === c.moved
    }
    case 'times':
      return code[c.a] === code[c.b] * c.k
    case 'more':
      return code[c.a] === code[c.b] + c.k
    case 'sum':
      return code[c.a] + code[c.b] === c.n
    case 'total':
      return sumOf(code) === c.n
    case 'odd':
      return code[c.a] % 2 === 1
    case 'even':
      return code[c.a] % 2 === 0
    case 'before':
      return code[c.a] === before[c.b] + c.k
    case 'eq': {
      const [x, ...rest] = c.on.map((i) => code[i])
      return (c.op === '+' ? x + sumOf(rest) : c.op === '−' ? x - rest[0] : x * rest[0]) === c.n
    }
    default:
      return true
  }
}

/** Whether a clue about a row allows an order; `at` gives each person's place from 0 */
function fitsRow(c: Clue, at: readonly number[]): boolean {
  switch (c.t) {
    case 'next':
      return at[c.b] === at[c.a] + 1
    case 'left':
      return at[c.a] < at[c.b]
    case 'apart':
      return Math.abs(at[c.a] - at[c.b]) === c.k + 1
    case 'notNext':
      return Math.abs(at[c.a] - at[c.b]) !== 1
    case 'notEnd':
      return at[c.a] !== 0 && at[c.a] !== at.length - 1
    case 'notAt':
      return at[c.a] !== c.at
    default:
      return true
  }
}

/** Every row of n different digits from lo up to, not including, hi */
function arrangements(n: number, lo: number, hi: number): number[][] {
  if (n === 0) return [[]]
  return arrangements(n - 1, lo, hi).flatMap((r) => span(hi - lo).flatMap((i) => (r.includes(i + lo) ? [] : [[...r, i + lo]])))
}
const cache = new Map<string, number[][]>()
function all(n: number, lo: number, hi: number) {
  const key = `${n},${lo},${hi}`
  if (!cache.has(key)) cache.set(key, arrangements(n, lo, hi))
  return cache.get(key)!
}

/**
 * Picks clues, in the order given, until only one answer is left, then drops every one the
 * others make spare. `same` says when two candidates are one answer. Null when the pool
 * can't settle it, or settles it with too few or too many pieces.
 */
function settle<C>(pool: readonly Clue[], candidates: readonly C[], fits: (c: Clue, x: C) => boolean, same: (x: C) => boolean, [least, most]: readonly [number, number]): Clue[] | null {
  const chosen: Clue[] = []
  let left = [...candidates]
  for (const c of pool) {
    if (left.every(same)) break
    const next = left.filter((x) => fits(c, x))
    if (next.length === left.length) continue
    chosen.push(c)
    left = next
  }
  if (!left.every(same)) return null
  for (const c of [...chosen]) {
    const rest = chosen.filter((x) => x !== c)
    if (candidates.every((x) => same(x) || !rest.every((r) => fits(r, x)))) chosen.splice(chosen.indexOf(c), 1)
  }
  return chosen.length >= least && chosen.length <= most ? chosen : null
}

const isCode = (code: readonly number[]) => (x: readonly number[]) => code.every((n, i) => x[i] === n)

/* ---------- Making each kind ---------- */

/** How many pieces a lock comes in, so two teammates always have something to tell each other */
const PIECES = [3, 6] as const

function deduce(d: Dice, l: Level, before: readonly number[] | null): Lock | null {
  const codes = all(l.dials, 0, 10)
  const code = d.pick(codes)
  const pairs = d.shuffle(all(2, 0, l.dials))
  const tried = span(12).flatMap((): Clue[] => {
    const guess = d.pick(codes)
    const placed = guess.filter((n, i) => code[i] === n).length
    const moved = guess.filter((n) => code.includes(n)).length - placed
    // Everything right but shuffled would give the digits away
    return placed + moved > 0 && placed + moved < l.dials ? [{ t: 'tried', code: guess, placed, moved }] : []
  })
  const others = pairs.flatMap(([a, b]): Clue[] => {
    const [x, y] = [code[a], code[b]]
    return [
      ...(y > 0 && (x === 2 * y || x === 3 * y) ? [{ t: 'times', a, b, k: x / y } as const] : []),
      ...(x > y ? [{ t: 'more', a, b, k: x - y } as const] : []),
      ...(a < b ? [{ t: 'sum', a, b, n: x + y } as const] : []),
    ]
  })
  const whole: Clue[] = [{ t: 'total', n: sumOf(code) }, ...span(l.dials).map((a): Clue => ({ t: code[a] % 2 ? 'odd' : 'even', a }))]
  const link = d.int(0, l.dials - 1)
  const from = d.int(0, l.dials - 1)
  const chain: Clue[] = l.chained && before ? [{ t: 'before', a: link, b: from, k: code[link] - before[from] }] : []
  // Tried codes lead, with one or two of the plainer kinds: that is the lock's character
  const pool = [...chain, ...tried.slice(0, 2), ...d.shuffle(others).slice(0, 2), ...d.shuffle(whole).slice(0, 1), ...tried.slice(2), ...d.shuffle(others)]
  const clues = settle(pool, codes, (c, x) => fitsCode(c, x, before ?? []), isCode(code), PIECES)
  return clues && clues.some((c) => c.t === 'tried') ? { kind: 'deduce', code, clues } : null
}

function cipher(d: Dice, l: Level, before: readonly number[] | null): Lock {
  const code = d.pick(all(l.dials, 0, 10))
  const how = d.pick(l.keys)
  let key: Key
  if (how === 'mirror') key = { how }
  else {
    // The number of places comes from the code before, when it has one worth moving by
    const from = l.chained && before ? d.shuffle(span(l.dials)).find((i) => before[i] > 0) : undefined
    key = from === undefined ? { how, by: d.int(1, l.chained ? 9 : 3) } : { how, by: before![from], from }
  }
  return { kind: 'cipher', code, clues: [{ t: 'key', key }, ...code.map((digit, a): Clue => ({ t: 'word', a, digit, key }))] }
}

function order(d: Dice, l: Level): Lock | null {
  const rows = all(l.row, 0, l.row)
  const at = d.pick(rows)
  const pool = d.shuffle(all(2, 0, l.row)).flatMap(([a, b]): Clue[] => {
    const gap = at[b] - at[a]
    return [
      ...(gap === 1 ? [{ t: 'next', a, b } as const] : []),
      ...(gap > 1 ? [{ t: 'left', a, b } as const] : []),
      ...(a < b && Math.abs(gap) > 1 ? [{ t: 'apart', a, b, k: Math.abs(gap) - 1 } as const, { t: 'notNext', a, b } as const] : []),
    ]
  })
  const single = span(l.row).flatMap((a): Clue[] => [
    ...(at[a] > 0 && at[a] < l.row - 1 ? [{ t: 'notEnd', a } as const] : []),
    { t: 'notAt', a, at: d.pick(span(l.row).filter((p) => p !== at[a])) },
  ])
  // Only a couple of outright neighbours, or the row falls into place by itself
  const near = d.shuffle(pool.filter((c) => c.t === 'next')).slice(0, 2)
  const clues = settle(d.shuffle([...near, ...pool.filter((c) => c.t !== 'next'), ...single]), rows, fitsRow, (x) => span(l.dials).every((i) => x[i] === at[i]), PIECES)
  return clues && { kind: 'order', code: span(l.dials).map((i) => at[i] + 1), clues, names: d.shuffle(NAMES).slice(0, l.row) }
}

/** The ways a series goes on: a fixed step, doubling, a step that grows by one, two steps in turn, each the sum of the two before */
export type Rule = 'step' | 'double' | 'grow' | 'swap' | 'pair'
const TERMS = 6

const nextTerm: Record<Rule, (s: number[], a: number, b: number) => number> = {
  step: (s, a) => s[s.length - 1] + a,
  double: (s) => s[s.length - 1] * 2,
  grow: (s, a) => s[s.length - 1] + a + s.length - 1,
  swap: (s, a, b) => s[s.length - 1] + (s.length % 2 ? a : b),
  pair: (s, a) => (s.length === 1 ? a : s[s.length - 1] + s[s.length - 2]),
}
const grid = (as: number[], bs: number[]) => as.flatMap((a) => bs.map((b) => [a, b]))
const STEPS: Record<Rule, number[][]> = {
  step: grid(span(19).map((i) => i - 9).filter((n) => n), [0]),
  double: [[0, 0]],
  grow: grid(span(6).map((i) => i + 1), [0]),
  swap: grid(span(9).map((i) => i + 1), span(17).map((i) => i - 8).filter((n) => n)).filter(([a, b]) => a !== b),
  pair: grid(span(9).map((i) => i + 1), [0]),
}

/** Every series worth asking about, by rule, from starts of 0 to 60 */
const SERIES = (Object.keys(nextTerm) as Rule[]).flatMap((rule) =>
  STEPS[rule].flatMap(([a, b]) =>
    span(61).flatMap((start) => {
      const terms = [start]
      while (terms.length < TERMS) terms.push(nextTerm[rule](terms, a, b))
      return terms.every((n) => n >= 0 && n < 200) && new Set(terms).size > 2 ? [{ rule, terms }] : []
    }),
  ),
)

/** A series with one digit missing that every rule in the book fills the same way */
function series(d: Dice, l: Level, a: number, digit: number): Clue | null {
  const open = SERIES.filter((s) => l.rules.includes(s.rule) && s.terms.includes(digit))
  // The rule first, so the ones with few series turn up as often
  const rules = [...new Set(open.map((s) => s.rule))]
  if (!rules.length) return null
  const rule = d.pick(rules)
  // Then the gap's place: small digits mostly start a series, which would leave the gap up front every time
  const places = open.filter((s) => s.rule === rule)
  const gap = d.pick([...new Set(places.map((s) => s.terms.indexOf(digit)))])
  const { terms } = d.pick(places.filter((s) => s.terms.indexOf(digit) === gap))
  const shown = terms.map((n, i) => (i === gap ? null : n))
  const only = SERIES.every((s) => s.terms[gap] === digit || s.terms.some((n, i) => i !== gap && n !== terms[i]))
  return only ? { t: 'series', a, terms: shown } : null
}

function pattern(d: Dice, l: Level): Lock | null {
  const codes = all(l.dials, 1, 10)
  const code = d.pick(codes)
  if (d.chance(0.5)) {
    const clues = code.map((digit, a) => {
      for (let i = 0; i < 20; i++) {
        const c = series(d, l, a, digit)
        if (c) return c
      }
      return null
    })
    return clues.every((c) => c !== null) ? { kind: 'pattern', code, clues } : null
  }
  // Linked sums: each dial has a symbol, and the sums tie them together
  const eq = (op: '+' | '−' | '×', on: number[], n: number): Clue => ({ t: 'eq', op, on, n })
  const pool = d.shuffle(all(2, 0, l.dials)).flatMap(([a, b]): Clue[] => {
    const [x, y] = [code[a], code[b]]
    return [
      ...(a < b && l.ops.includes('+') ? [eq('+', [a, b], x + y)] : []),
      ...(x > y && l.ops.includes('−') ? [eq('−', [a, b], x - y)] : []),
      ...(a < b && l.ops.includes('×') ? [eq('×', [a, b], x * y)] : []),
    ]
  })
  pool.push(eq('+', span(l.dials), sumOf(code)))
  const clues = settle(d.shuffle(pool), codes, (c, x) => fitsCode(c, x, []), isCode(code), PIECES)
  return clues && { kind: 'pattern', code, clues }
}

/* ---------- Dealing a vault ---------- */

/**
 * Deals a vault: its locks in order, never the same kind twice running and every kind
 * before any comes again. From mid on, a lock may need the code of the one before it.
 */
export function makeVault(depth: Depth, seed: number, count: number): Lock[] {
  const l = LEVELS[depth]
  const d = dice(seed)
  const kinds: LockKind[] = []
  while (kinds.length < count) {
    const round = d.shuffle(LOCK_KINDS)
    if (round[0] === kinds[kinds.length - 1]) round.reverse()
    kinds.push(...round)
  }
  const locks: Lock[] = []
  for (const kind of kinds.slice(0, count)) {
    const before = locks.length ? locks[locks.length - 1].code : null
    let lock: Lock | null = null
    for (let i = 0; !lock; i++) {
      if (i > 2000) throw new Error(`no ${kind} lock fits`)
      lock = kind === 'deduce' ? deduce(d, l, before) : kind === 'cipher' ? cipher(d, l, before) : kind === 'order' ? order(d, l) : pattern(d, l)
    }
    locks.push(lock.kind === 'cipher' ? lock : { ...lock, clues: d.shuffle(lock.clues) })
  }
  return locks
}

export const opens = (lock: Lock, code: readonly number[]) => code.length === lock.code.length && isCode(lock.code)(code)

/* ---------- Ciphers ---------- */

const A = 65

/** A word as it reads once its letters have been moved */
export function encipher(word: string, key: Key): string {
  return [...word.toUpperCase()]
    .map((ch, i) => {
      const n = ch.charCodeAt(0) - A
      return String.fromCharCode(A + (key.how === 'mirror' ? 25 - n : (n + key.by + (key.how === 'creep' ? i : 0)) % 26))
    })
    .join('')
}

/* ---------- Sharing the pieces out ---------- */

/**
 * Which pieces each of a team's players holds, by number. Everyone holds at least one and,
 * in a team of two or more, nobody holds them all. With more players than pieces, some
 * pieces are on two phones. The deal moves along with each lock, so nobody always has more.
 */
export function shareOut(pieces: number, players: number, lock = 0): number[][] {
  const hands: number[][] = Array.from({ length: players }, () => [])
  for (let i = 0; i < Math.max(pieces, players); i++) hands[(i + lock) % players].push(i % pieces)
  return hands
}

/* ---------- Clocks and scoring ---------- */

/** How long a lock jams after a wrong code */
export const JAM_MS = 10000

export const LOCK_POINTS = 10
/** An open door pays this for every full half minute left */
export const HALF_MINUTE_POINTS = 1

/** 10 for every lock opened, and once the door is open, 1 more for each half minute left */
export const pointsFor = (opened: number, locks: number, leftMs: number) =>
  opened * LOCK_POINTS + (opened >= locks ? Math.floor(Math.max(0, leftMs) / 30000) * HALF_MINUTE_POINTS : 0)
