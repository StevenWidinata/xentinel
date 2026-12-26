import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Echo Count: Pip reads a calculation out loud, one step at a time, and players work it
  out by ear as a running total: "6, plus 4, times 3" is 30.

  Every step works on the total so far, and every total along the way is a whole number
  from 1 up to the depth's cap. Adding and taking away join every question together; the
  kinds of maths a player picks decide what else turns up. Every question has at least one
  step of a picked kind.

  Pure and seeded like the other games, so every phone in a room reads the same question.
  Each step has a fixed slot to be read in, so phones with quicker or slower voices stay
  together.
*/

/* ---------- Kinds of maths ---------- */

export const KINDS = ['whole', 'fractions', 'powers', 'roots'] as const
export type Kind = (typeof KINDS)[number]
/** The letter each kind has in a URL or a room */
const LETTER: Record<Kind, string> = { whole: 'w', fractions: 'f', powers: 'p', roots: 'r' }

/** The fractions Pip can ask for, written as they are looked up and shown */
export const PARTS = ['1/2', '1/3', '1/4', '2/3', '3/4', '1/5', '2/5', '3/5', '4/5'] as const
export type Part = (typeof PARTS)[number]

export type Step =
  | { op: 'start' | 'add' | 'sub' | 'mul' | 'div'; n: number }
  /** That much of the total */
  | { op: 'part'; part: Part }
  | { op: 'square' | 'cube' | 'sqrt' | 'cbrt' }
export type Op = Step['op']

/** The kind a step belongs to; adding and taking away belong to none, as every question has them */
export function kindOf(op: Op): Kind | null {
  switch (op) {
    case 'mul':
    case 'div':
      return 'whole'
    case 'part':
      return 'fractions'
    case 'square':
    case 'cube':
      return 'powers'
    case 'sqrt':
    case 'cbrt':
      return 'roots'
    default:
      return null
  }
}

/* ---------- Depth ---------- */

export interface Level {
  /** Steps after the first number */
  steps: number
  /** No total goes past this */
  cap: number
  /** Each number added or taken away; the first number can be twice as big */
  range: readonly [number, number]
  /** What a total is multiplied or divided by */
  factor: readonly [number, number]
  parts: readonly Part[]
  /** The biggest totals that get squared and cubed; 1 means never */
  squareMax: number
  cubeMax: number
  /** How many picked kinds a question mixes, when that many are picked */
  mix: number
  /** Time to read each step at normal speed, in ms. The longest lines take a desktop voice about 2200, the silence it adds included */
  slotMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { steps: 3, cap: 60, range: [2, 10], factor: [2, 4], parts: PARTS.slice(0, 3), squareMax: 7, cubeMax: 1, mix: 1, slotMs: 2800 },
  mid: { steps: 4, cap: 150, range: [2, 15], factor: [2, 6], parts: PARTS.slice(0, 6), squareMax: 12, cubeMax: 3, mix: 2, slotMs: 2600 },
  deep: { steps: 6, cap: 400, range: [2, 25], factor: [2, 9], parts: PARTS, squareMax: 20, cubeMax: 7, mix: 3, slotMs: 2400 },
}

/* ---------- Options ---------- */

export const SPEEDS = ['slow', 'normal', 'fast'] as const
export type Speed = (typeof SPEEDS)[number]
/** How fast the voice talks; the slots shrink and stretch with it */
export const RATE: Record<Speed, number> = { slow: 0.8, normal: 1, fast: 1.25 }

/** Seconds to answer once Pip stops reading */
export const TIME_CHOICES = [10, 15, 20] as const
export type Time = (typeof TIME_CHOICES)[number]

/** Questions in a match */
export const ROUND_CHOICES = [5, 8, 10, 15] as const
export const DEFAULT_ROUNDS = 8
export const isRoundChoice = (n: number): n is (typeof ROUND_CHOICES)[number] => (ROUND_CHOICES as readonly number[]).includes(n)

export interface EchoOptions {
  /** At least one, in the order of KINDS */
  kinds: Kind[]
  speed: Speed
  time: Time
}

export const DEFAULT_OPTIONS: EchoOptions = { kinds: [...KINDS], speed: 'normal', time: 15 }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readEchoOptions(raw: Partial<Record<string, string | null>> | undefined): EchoOptions {
  const letters = raw?.kinds ?? ''
  const time = Number(raw?.time)
  return {
    kinds: /^[wfpr]{1,4}$/.test(letters) ? KINDS.filter((k) => letters.includes(LETTER[k])) : [...DEFAULT_OPTIONS.kinds],
    speed: SPEEDS.find((s) => s === raw?.speed) ?? DEFAULT_OPTIONS.speed,
    time: TIME_CHOICES.find((n) => n === time) ?? DEFAULT_OPTIONS.time,
  }
}

export const kindsKey = (kinds: readonly Kind[]) =>
  KINDS.filter((k) => kinds.includes(k))
    .map((k) => LETTER[k])
    .join('')

/** The choices as short strings, keyed by their URL and room ids */
export const writeEchoOptions = (o: EchoOptions): Record<string, string> => ({ kinds: kindsKey(o.kinds), speed: o.speed, time: String(o.time) })

/* ---------- Dealing a question ---------- */

export interface Question {
  steps: Step[]
  /** The total after each step, for the reveal */
  totals: number[]
  answer: number
}

const parts = (p: Part) => p.split('/').map(Number) as [number, number]

export function apply(total: number, s: Step): number {
  switch (s.op) {
    case 'start':
      return s.n
    case 'add':
      return total + s.n
    case 'sub':
      return total - s.n
    case 'mul':
      return total * s.n
    case 'div':
      return total / s.n
    case 'part': {
      const [n, d] = parts(s.part)
      return (total * n) / d
    }
    case 'square':
      return total * total
    case 'cube':
      return total ** 3
    case 'sqrt':
      return Math.round(Math.sqrt(total))
    case 'cbrt':
      return Math.round(Math.cbrt(total))
  }
}

const span = (lo: number, hi: number) => Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i)

/** Every step of a kind that keeps the total whole and within the depth; null is adding and taking away */
function stepsOf(kind: Kind | null, total: number, l: Level): Step[] {
  switch (kind) {
    case null:
      return [
        ...span(l.range[0], Math.min(l.range[1], l.cap - total)).map((n): Step => ({ op: 'add', n })),
        ...span(l.range[0], Math.min(l.range[1], total - 1)).map((n): Step => ({ op: 'sub', n })),
      ]
    case 'whole':
      // Multiplying or dividing 1, or down to 1 by its own size, is no work at all
      return span(...l.factor).flatMap((n): Step[] => [
        ...(total > 1 && total * n <= l.cap ? [{ op: 'mul', n } as const] : []),
        ...(total % n === 0 && total > n ? [{ op: 'div', n } as const] : []),
      ])
    case 'fractions':
      return l.parts.filter((p) => total % parts(p)[1] === 0).map((part): Step => ({ op: 'part', part }))
    case 'powers':
      return [
        ...(total > 1 && total <= l.squareMax ? [{ op: 'square' } as const] : []),
        ...(total > 1 && total <= l.cubeMax ? [{ op: 'cube' } as const] : []),
      ]
    case 'roots': {
      const sq = Math.round(Math.sqrt(total))
      const cb = Math.round(Math.cbrt(total))
      return [
        ...(sq > 1 && sq <= l.squareMax && sq * sq === total ? [{ op: 'sqrt' } as const] : []),
        ...(cb > 1 && cb <= l.cubeMax && cb ** 3 === total ? [{ op: 'cbrt' } as const] : []),
      ]
    }
  }
}

/** Halving and rooting shrink totals fast; an answer under this would be worth guessing */
export const LEAST_ANSWER = 5

/** How many times a question is dealt again before giving up; the tests make sure it never gets near */
const ATTEMPTS = 3000

/**
 * Deals one question. The kinds it must use are drawn first, then every step's place, so
 * roots, which only fit a few totals, turn up as often as anything else. A question that
 * runs into a corner is dealt again from the same dice, alike on every phone.
 */
export function makeQuestion(depth: Depth, seed: number, kinds: readonly Kind[] = KINDS): Question {
  const l = LEVELS[depth]
  const d = dice(seed)
  const set = kinds.length ? kinds : KINDS
  const must = d.shuffle(set).slice(0, l.mix)
  for (let i = 0; i < ATTEMPTS; i++) {
    const q = tryQuestion(d, l, set, must)
    if (q) return q
  }
  throw new Error('no question fits')
}

/** The first two steps, which is what someone may have heard before they paused */
const opening = (q: Question) => JSON.stringify(q.steps.slice(0, 2))

/** A seed for another question, one that does not open the way this one did */
export function otherSeed(depth: Depth, q: Question, kinds: readonly Kind[], deal: () => number): number {
  let seed = deal()
  for (let i = 0; i < 20 && opening(makeQuestion(depth, seed, kinds)) === opening(q); i++) seed = deal()
  return seed
}

function tryQuestion(d: Dice, l: Level, set: readonly Kind[], must: readonly Kind[]): Question | null {
  // Half of what is left over joins the rest together, half is any picked kind
  const plan = d.shuffle([...must, ...Array.from({ length: l.steps - must.length }, () => (d.chance(0.5) ? null : d.pick(set)))])
  // A question always adds or takes away somewhere; with no step to spare, it gives up a kind that comes twice
  if (!plan.includes(null)) {
    const twice = plan.findIndex((k, i) => plan.indexOf(k) !== i)
    if (twice < 0) return null
    plan[twice] = null
  }
  // Without times and divided by, an ending is a square, a root or a small part, and the same few
  // answers keep coming back; ending on a plus or a minus spreads them out
  if (!set.includes('whole')) plan.push(...plan.splice(plan.indexOf(null), 1))

  // A question that opens on a root or a fraction needs a number that has one. Those shrink
  // the total, so they may start anywhere up to the cap, or every answer would come out tiny
  const first = plan[0]
  const top = first === 'roots' || first === 'fractions' ? l.cap : l.range[1] * 2
  const starts = span(l.range[0], top).filter((n) => stepsOf(first, n, l).length > 0)
  if (!starts.length) return null
  let total = d.pick(starts)
  const steps: Step[] = [{ op: 'start', n: total }]
  const totals = [total]

  for (let i = 0; i < plan.length; i++) {
    const last = steps[steps.length - 1]
    const before = totals[totals.length - 2]
    let open = stepsOf(plan[i], total, l).filter((s) => {
      const next = apply(total, s)
      // Not a step that undoes the one before, nor the same number twice running, which sounds like a repeat
      return next !== before && next !== total && !('n' in s && 'n' in last && s.n === last.n) && !(kindOf(s.op) && s.op === last.op)
    })
    // On the way to a root, power or fraction, land on a total that has one where possible
    const ahead = plan[i + 1]
    if (ahead) {
      const useful = open.filter((s) => stepsOf(ahead, apply(total, s), l).length > 0)
      if (useful.length) open = useful
    }
    if (!open.length) return null
    // The operation first and its number second, so a long list of sums never drowns out the rest
    const op = d.pick([...new Set(open.map((s) => s.op))])
    const step = d.pick(open.filter((s) => s.op === op))
    total = apply(total, step)
    steps.push(step)
    totals.push(total)
  }
  return total < LEAST_ANSWER ? null : { steps, totals, answer: total }
}

/* ---------- Reading it out ---------- */

/** A breath before Pip starts */
export const LEAD_MS = 700

export const slotMs = (depth: Depth, speed: Speed) => Math.round(LEVELS[depth].slotMs / RATE[speed])

/** When each step starts being read, in ms from the start of the reading; it can take up from a later step */
export const readingTimes = (depth: Depth, speed: Speed, from = 0) => span(from, LEVELS[depth].steps).map((_, i) => LEAD_MS + i * slotMs(depth, speed))

/** How long the whole reading takes, breath included; the answer clock starts here */
export const readingLength = (depth: Depth, speed: Speed, from = 0) => LEAD_MS + Math.max(0, LEVELS[depth].steps + 1 - from) * slotMs(depth, speed)

/* ---------- Scoring ---------- */

export const BASE_POINTS = 5
export const SPEED_POINTS = 3

/**
 * A right answer: 5, up to 3 more the sooner it comes, and 1 off for each time the
 * question was heard again, but never less than 1. Answering while Pip is still reading
 * (ms below 0) counts as the quickest there is.
 */
export function pointsFor(ms: number, windowMs: number, repeats = 0) {
  const share = Math.max(0, Math.min(1, 1 - ms / windowMs))
  return Math.max(1, BASE_POINTS + Math.round(SPEED_POINTS * share) - repeats)
}
