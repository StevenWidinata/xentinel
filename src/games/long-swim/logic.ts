import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'
import { KINDS, QUESTIONS, type Kind } from './questions'

/*
  The Long Swim: everyone answers quick questions at their own pace. At each checkpoint
  those with the fewest right answers leave the water, and the last one in wins. The
  questions are in questions.ts; here are the choices, the swim itself, the checkpoints,
  and the penguins to swim against alone.
*/

/* ---------- Options ---------- */

const LETTER: Record<Kind, string> = { sums: 's', patterns: 'p', spatial: 'v', logic: 'l' }

/** Minutes between checkpoints. Six of the longest make the full 90-minute swim */
export const LEG_CHOICES = [1, 3, 5, 15] as const
export type Leg = (typeof LEG_CHOICES)[number]

export interface SwimOptions {
  kinds: Kind[]
  leg: Leg
}
export const DEFAULT_OPTIONS: SwimOptions = { kinds: [...KINDS], leg: 3 }

/** "spvl": the kinds in a short, fixed order */
export const kindsKey = (kinds: readonly Kind[]) =>
  KINDS.filter((k) => kinds.includes(k))
    .map((k) => LETTER[k])
    .join('')

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults; there is always at least one kind */
export function readSwimOptions(raw: Partial<Record<string, string | null>> | undefined): SwimOptions {
  const k = raw?.kinds
  return {
    kinds: k && /^[spvl]{1,4}$/.test(k) ? KINDS.filter((x) => k.includes(LETTER[x])) : [...KINDS],
    leg: LEG_CHOICES.find((n) => String(n) === raw?.leg) ?? DEFAULT_OPTIONS.leg,
  }
}
export const writeSwimOptions = (o: SwimOptions): Record<string, string> => ({ kinds: kindsKey(o.kinds), leg: String(o.leg) })

export const legMs = (o: { leg: Leg }) => o.leg * 60000

/* ---------- One swimmer ---------- */

export interface Swim {
  /** The question they are on, from 0; QUESTIONS once they have answered them all */
  i: number
  right: number
  /** Misses in a row, which make the wait longer */
  misses: number
  /** When the last right answer came, for telling level swimmers apart */
  at: number
  /** No answering before this */
  wait: number
}
export const newSwim = (): Swim => ({ i: 0, right: 0, misses: 0, at: 0, wait: 0 })

export const WAIT_MS = 3000
const MOST_WAIT_MS = 12000
/** 3 seconds after a miss, and 3 more for each further one in a row: tapping at random is slower than thinking */
export const waitFor = (misses: number) => Math.min(MOST_WAIT_MS, WAIT_MS * misses)

/** One answer at `now`, in ms since the start. Nothing changes during a wait, or past the last question */
export function answer(s: Swim, right: boolean, now: number): Swim {
  if (s.i >= QUESTIONS || now < s.wait) return s
  if (right) return { i: s.i + 1, right: s.right + 1, misses: 0, at: now, wait: 0 }
  const misses = s.misses + 1
  return { ...s, i: s.i + 1, misses, wait: now + waitFor(misses) }
}

/* ---------- Checkpoints ---------- */

/** A long swim never has more than this many */
export const MOST_CHECKPOINTS = 6

/**
 * How many are left in the water after each checkpoint, ending with one. A small field
 * loses one each time; a big one loses about the same share each time
 */
export function keeps(swimmers: number): number[] {
  const legs = Math.min(MOST_CHECKPOINTS, Math.max(1, swimmers - 1))
  const out: number[] = []
  let left = swimmers
  for (let k = 1; k <= legs; k++) {
    // At least one leaves each time, and enough stay for the checkpoints still to come
    left = Math.max(legs - k + 1, Math.min(left - 1, Math.round(swimmers ** (1 - k / legs))))
    out.push(left)
  }
  return out
}

export interface Standing {
  id: string
  right: number
  at: number
}

/** Most right answers first. Level swimmers: whoever got there sooner; then the order they were given in */
export const ranked = <T extends Standing>(list: readonly T[]): T[] =>
  list
    .map((s, i) => [s, i] as const)
    .sort(([a, i], [b, j]) => b.right - a.right || a.at - b.at || i - j)
    .map(([s]) => s)

/** Who leaves at a checkpoint that keeps `keep`, last place first */
export const leaving = <T extends Standing>(list: readonly T[], keep: number): T[] => ranked(list).slice(Math.max(1, keep)).reverse()

/* ---------- The penguins, for swimming alone ---------- */

export const RIVALS = ['Tuva', 'Nilo', 'Bram', 'Suri', 'Odi', 'Mika'] as const
/** Seconds the fastest takes for each right answer, on average */
export const PACE: Record<Depth, number> = { shallow: 7, mid: 10, deep: 14 }
/** How many times slower each is than the fastest */
const SLOWER = [1, 1.15, 1.35, 1.6, 1.9, 2.3]

/** When each penguin gets each right answer, in ms since the start, up to `until`. Shuffled, so no name is always fast */
export function rivalSwims(depth: Depth, seed: number, until: number): { id: string; name: string; times: number[] }[] {
  const d = dice((seed ^ 0x5bd1e995) >>> 0)
  const slower = d.shuffle(SLOWER)
  return RIVALS.map((name, r) => {
    const mean = PACE[depth] * 1000 * slower[r]
    const times: number[] = []
    // Between a third and five thirds of the average, so the order is not settled at the start
    for (let t = 0; times.length < QUESTIONS; ) {
      t += Math.round(mean * (1 / 3 + d.next() * (4 / 3)))
      if (t > until) break
      times.push(t)
    }
    return { id: `rival-${r}`, name, times }
  })
}

/** A penguin's count at `now` */
export function standingAt(s: { id: string; times: readonly number[] }, now: number): Standing {
  let [lo, hi] = [0, s.times.length]
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (s.times[mid] <= now) lo = mid + 1
    else hi = mid
  }
  return { id: s.id, right: lo, at: lo ? s.times[lo - 1] : 0 }
}
