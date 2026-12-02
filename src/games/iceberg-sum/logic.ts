import type { Depth } from '../../store/settings'

/*
  Iceberg Sum: numbers surface one at a time and everyone keeps the running total.

  Everything here is pure, so the same seed gives the same numbers on every phone in
  a room. The pace is steady within a match; the depth the players pick sets it.
*/

export interface Level {
  /** How many numbers surface in a round, inclusive */
  count: [number, number]
  /** Size of each number, inclusive */
  range: [number, number]
  /** Share of numbers (after the first) that are taken away instead of added */
  minus: number
  /** How long each number is on screen, in ms */
  ms: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { count: [4, 5], range: [1, 9], minus: 0, ms: 1200 },
  mid: { count: [5, 7], range: [1, 20], minus: 0.25, ms: 900 },
  deep: { count: [7, 10], range: [10, 99], minus: 0.35, ms: 650 },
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

export interface Round {
  /** Signed: a negative number is taken away */
  numbers: number[]
  sum: number
}

/** Deals one round. The running total never drops below zero and no number repeats straight after itself */
export function makeRound(depth: Depth, seed: number): Round {
  const level = LEVELS[depth]
  const next = rng(seed)
  const between = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
  const count = between(level.count[0], level.count[1])
  const numbers: number[] = []
  let sum = 0
  for (let i = 0; i < count; i++) {
    let n = between(level.range[0], level.range[1])
    // Avoid the same value twice in a row: it reads as one long flash
    if (Math.abs(numbers[i - 1] ?? 0) === n) n = n === level.range[1] ? n - 1 : n + 1
    const takeAway = i > 0 && next() < level.minus && sum - n >= 0
    const signed = takeAway ? -n : n
    numbers.push(signed)
    sum += signed
  }
  return { numbers, sum }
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

/** "4 + 7 − 2 + 9" with a real minus sign */
export function chain(numbers: number[]) {
  return numbers.map((n, i) => (i === 0 ? String(n) : n < 0 ? `− ${-n}` : `+ ${n}`)).join(' ')
}

/** How a single number is shown while it surfaces */
export function shown(n: number, first: boolean) {
  if (n < 0) return `−${-n}`
  return first ? String(n) : `+${n}`
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
