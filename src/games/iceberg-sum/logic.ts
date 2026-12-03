import type { Depth } from '../../store/settings'

/*
  Iceberg Sum: numbers surface one at a time and everyone keeps the running total.

  The first number starts the total; every number after it changes it: add, take away,
  multiply, divide or square, like keying a calculator. Every total along the way is a
  whole number, never below zero and never past the depth's cap.

  Everything here is pure, so the same seed and operations give the same round on
  every phone in a room. The pace is steady within a match; the depth sets it.
*/

export type Op = 'add' | 'sub' | 'mul' | 'div' | 'sq'
/** Operation order, and the letter each one has in a saved or shared set */
export const OPS: readonly Op[] = ['add', 'sub', 'mul', 'div', 'sq']
const LETTER: Record<Op, string> = { add: 'a', sub: 's', mul: 'm', div: 'd', sq: 'q' }
export const DEFAULT_OPS: readonly Op[] = ['add', 'sub', 'mul']

export interface Level {
  /** Size of the first number and of each number added or taken away, inclusive */
  range: [number, number]
  /** What a total is multiplied or divided by, inclusive */
  factor: [number, number]
  /** Only a total this small, and at least 2, gets squared */
  sqMax: number
  /** No total along the way goes past this */
  cap: number
  /** How long each number is on screen, in ms */
  ms: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { range: [1, 9], factor: [2, 3], sqMax: 9, cap: 100, ms: 1300 },
  mid: { range: [1, 12], factor: [2, 4], sqMax: 10, cap: 200, ms: 1100 },
  deep: { range: [1, 20], factor: [2, 5], sqMax: 12, cap: 400, ms: 900 },
}

/** How many numbers surface in a round, the first included; players pick, at any depth */
export const COUNT_CHOICES = [5, 10, 15, 20] as const
export type Count = (typeof COUNT_CHOICES)[number]
export const DEFAULT_COUNT: Count = 10

/**
 * The longest round a set of operations can deal while every total stays whole and
 * under the cap. Multiplying alone (squares or not) only grows and dividing alone only
 * shrinks, so they run out of room fast; taking away with dividing only shrinks too.
 */
export function longestFor(ops: readonly Op[]): Count {
  const only = (...allowed: Op[]) => ops.every((o) => allowed.includes(o))
  if (only('mul', 'sq') || only('div')) return 5
  if (only('sub', 'div') && ops.includes('div')) return 10
  return 20
}

/** Reads a count from a URL or a room, no longer than the operations can deal */
export const readCount = (raw: string | null | undefined, ops: readonly Op[]): Count => {
  const n = Number(raw)
  const picked = (COUNT_CHOICES as readonly number[]).includes(n) ? (n as Count) : DEFAULT_COUNT
  return Math.min(picked, longestFor(ops)) as Count
}

export const ROUND_CHOICES = [5, 8, 10, 15] as const
export const DEFAULT_ROUNDS = 8
/** Time to answer once the last number sinks */
export const ANSWER_MS = 15000
/** Time a player who buzzed on a shared device has to type the sum */
export const TYPE_MS = 10000
/** A short breath of open water before the first number surfaces */
export const LEAD_MS = 600

export const BASE_POINTS = 100
export const SPEED_POINTS = 50

/** Small, fast, seedable PRNG (mulberry32); good enough to deal numbers */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Operation sets ---------- */

/** A set always keeps one of + − × ÷: squaring alone has nothing to work on */
export const validOps = (ops: readonly Op[]) => ops.some((o) => o !== 'sq')

/** "asm" for add, take away, multiply; in the fixed order, so equal sets read the same */
export const opsKey = (ops: readonly Op[]) =>
  OPS.filter((o) => ops.includes(o))
    .map((o) => LETTER[o])
    .join('')

/** Reads a set from its letters; anything unreadable or empty falls back to the default */
export function readOps(raw: string | null | undefined): Op[] {
  if (!raw || !/^[asmdq]{1,5}$/.test(raw)) return [...DEFAULT_OPS]
  const ops = OPS.filter((o) => raw.includes(LETTER[o]))
  return validOps(ops) ? ops : [...DEFAULT_OPS]
}

/* ---------- Dealing a round ---------- */

/** One number as it surfaces: the first starts the total, the rest change it */
export interface Term {
  op: Op | 'start'
  /** The number shown; for a square it is the power, 2 */
  n: number
}

export interface Round {
  terms: Term[]
  /** The total after each term, so the reveal can walk through it */
  totals: number[]
  sum: number
}

export function apply(total: number, term: Term): number {
  switch (term.op) {
    case 'start':
      return term.n
    case 'add':
      return total + term.n
    case 'sub':
      return total - term.n
    case 'mul':
      return total * term.n
    case 'div':
      return total / term.n
    case 'sq':
      return total * total
  }
}

/** How many times a round is dealt again before giving up on a seed; the tests make sure it never comes to that */
const ATTEMPTS = 2000

/**
 * Deals one round from a seed. Each step picks one of the operations that can apply
 * to the total so far without breaking the rules (whole, at least 1, within the cap);
 * operations not used yet in the round are picked a little more often.
 * If a round paints itself into a corner, it is dealt again from the next seed in line,
 * so every phone still lands on the same round.
 */
export function makeRound(depth: Depth, seed: number, ops: readonly Op[] = DEFAULT_OPS, count: number = DEFAULT_COUNT): Round {
  const set = validOps(ops) ? ops : DEFAULT_OPS
  const n = Math.max(2, Math.min(count, longestFor(set)))
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const round = tryRound(LEVELS[depth], n, (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, set)
    if (round) return round
  }
  // Out of luck on every attempt, which the tests make sure never happens: a gentle up and down that always fits
  const terms: Term[] = [{ op: 'start', n: 2 }]
  for (let i = 1; i < n; i++) terms.push(i % 2 ? { op: 'add', n: 2 } : { op: 'sub', n: 1 })
  const totals: number[] = []
  terms.reduce((total, term) => {
    const next = apply(total, term)
    totals.push(next)
    return next
  }, 0)
  return { terms, totals, sum: totals[totals.length - 1] }
}

function tryRound(level: Level, count: number, seed: number, ops: readonly Op[]): Round | null {
  const next = rng(seed)
  const between = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]
  const [lo, hi] = level.range
  const [fLo, fHi] = level.factor
  const has = (o: Op) => ops.includes(o)

  // Where the total starts. With nothing to grow it, it has to start big enough for the
  // steps to come: a product of divisors to divide down, or a pile to take away from
  let start: number
  if (!has('add') && !has('mul') && has('div')) {
    start = 1
    for (let i = 1; i < count; i++) {
      const f = between(fLo, fHi)
      if (start * f > level.cap) break
      start *= f
    }
    if (has('sub')) start = Math.min(level.cap, start + between(0, hi))
    if (start < 2) start = between(Math.max(2, lo), hi)
  } else if (!has('add') && !has('mul') && has('sub')) {
    start = between(hi, Math.min(level.cap, hi * (count - 1)))
  } else if (!has('add') && !has('sub') && !has('div')) {
    // Only multiplying (and squaring): start small enough for every step to fit under the cap,
    // with the factors as low as they go while never repeating one straight after itself
    let least = 1
    for (let i = 1; i < count; i++) least *= i % 2 ? fLo : fLo + 1
    start = between(Math.max(2, lo), Math.max(2, Math.min(hi, Math.floor(level.cap / least))))
  } else {
    start = between(lo, hi)
  }

  const terms: Term[] = [{ op: 'start', n: start }]
  const totals = [start]
  let total = start
  const used = new Set<Op>()

  for (let i = 1; i < count; i++) {
    const prev = terms[i - 1]
    // Every way this step could go, by operation
    const choices = new Map<Op, number[]>()
    const span = (a: number, b: number) => (a > b ? [] : Array.from({ length: b - a + 1 }, (_, k) => a + k))
    // The same number twice in a row reads as one long flash
    const fresh = (ns: number[]) => ns.filter((n) => n !== prev.n)

    if (has('add')) choices.set('add', fresh(span(lo, Math.min(hi, level.cap - total))))
    if (has('sub')) choices.set('sub', fresh(span(lo, Math.min(hi, total - 1))))
    if (has('mul')) choices.set('mul', total >= 2 ? fresh(span(fLo, Math.min(fHi, Math.floor(level.cap / total)))) : [])
    if (has('div')) choices.set('div', fresh(span(fLo, fHi).filter((d) => total % d === 0 && total / d >= 1)))
    if (has('sq') && prev.op !== 'sq' && total >= 2 && total <= level.sqMax && total * total <= level.cap) choices.set('sq', [2])

    const open = [...choices].filter(([, ns]) => ns.length > 0)
    if (open.length === 0) return null
    // Weighted pick: an operation not yet seen in this round counts twice
    const weighted = open.flatMap((c) => (used.has(c[0]) ? [c] : [c, c]))
    const [op, ns] = pick(weighted)
    const term: Term = { op, n: pick(ns) }
    used.add(op)
    total = apply(total, term)
    terms.push(term)
    totals.push(total)
  }

  // A round should show off the mix it was asked for: two or more operations if they can fit
  const wanted = Math.min(ops.length, count - 1, 2)
  if (used.size < wanted) return null
  return { terms, totals, sum: total }
}

/** How long a round's numbers take to surface and sink, lead-in included */
export function flashLength(depth: Depth, count: number) {
  return LEAD_MS + count * LEVELS[depth].ms
}

/** A right answer is worth 100, plus up to 50 for answering quickly. Rounded to 5 */
export function pointsFor(msTaken: number, windowMs = ANSWER_MS) {
  const share = Math.max(0, Math.min(1, 1 - msTaken / windowMs))
  return BASE_POINTS + Math.round((SPEED_POINTS * share) / 5) * 5
}

/** Reads what a player typed: whole numbers only, a leading minus allowed */
export function readAnswer(raw: string): number | null {
  const s = raw.replace(/[\s.,]/g, '').replace(/^[−–]/, '-')
  if (!/^-?\d{1,5}$/.test(s)) return null
  return Number(s)
}

/** The sign a term shows, with real minus, times and divide signs */
export const SIGN: Record<Op, string> = { add: '+', sub: '−', mul: '×', div: '÷', sq: '²' }

/** How a single term is shown while it surfaces: "7", "+4", "×3", "x²" */
export function shown(term: Term) {
  if (term.op === 'start') return String(term.n)
  if (term.op === 'sq') return 'x²'
  return `${SIGN[term.op]}${term.n}`
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
