import type { Depth } from '../../store/settings'
import { RIVALS, answer, keeps, leaving, legMs, newSwim, ranked, rivalSwims, standingAt, type Leg, type Standing, type Swim } from './logic'
import { QUESTIONS, choiceCount, questionAt, type Kind, type Question } from './questions'

/*
  A swim against the penguins, step by step: plain functions from one state to the next.
  Time is in ms since the start and only runs while the game does.
*/

export const ME = 'me'
/** A second tap this soon after a new question was meant for the last one */
export const GUARD_MS = 250

export interface Match {
  depth: Depth
  seed: number
  kinds: readonly Kind[]
  leg: number
  now: number
  me: Swim
  /** When the question now open came up */
  since: number
  /** The last answer given, to show what was right during a wait */
  picked: { choice: number; right: boolean } | null
  missed: number
  rivals: ReturnType<typeof rivalSwims>
  /** How many stay after each checkpoint */
  plan: number[]
  /** Checkpoints passed */
  passed: number
  /** Who has left, and at which checkpoint */
  out: Record<string, number>
  end: { how: 'won' | 'out' | 'stopped'; place: number; of: number } | null
}

export function newMatch(depth: Depth, seed: number, o: { kinds: readonly Kind[]; leg: Leg }): Match {
  const plan = keeps(RIVALS.length + 1)
  const leg = legMs(o)
  return { depth, seed, kinds: o.kinds, leg, now: 0, me: newSwim(), since: 0, picked: null, missed: 0, rivals: rivalSwims(depth, seed, leg * plan.length), plan, passed: 0, out: {}, end: null }
}

/** Everyone's count: those who left keep what they had when they did */
export const standings = (m: Match): Standing[] => [
  { id: ME, right: m.me.right, at: m.me.at },
  ...m.rivals.map((r) => standingAt(r, m.out[r.id] ? m.out[r.id] * m.leg : m.now)),
]
/** Those still in the water, first place first */
export const field = (m: Match) => ranked(standings(m).filter((s) => !m.out[s.id]))
export const waiting = (m: Pick<Match, 'now' | 'me'>) => m.now < m.me.wait
/** The question on screen: a missed one stays up while you wait */
export const shownAt = (m: Pick<Match, 'now' | 'me'>) => (waiting(m) ? m.me.i - 1 : m.me.i)

const place = (m: Match) => field(m).findIndex((s) => s.id === ME) + 1

export function tick(m: Match, dt: number): Match {
  if (m.end) return m
  let n: Match = { ...m, now: m.now + dt }
  while (!n.end && n.passed < n.plan.length && n.now >= (n.passed + 1) * n.leg) {
    const k = n.passed + 1
    // As it stood at the checkpoint itself, however late this tick is
    const then: Match = { ...n, now: k * n.leg }
    const gone = leaving(field(then), n.plan[k - 1]).map((s) => s.id)
    const out = { ...n.out, ...Object.fromEntries(gone.map((id) => [id, k])) }
    const at = { place: place(then), of: RIVALS.length + 1 }
    if (gone.includes(ME)) n = { ...then, passed: k, out, end: { how: 'out', ...at } }
    else n = { ...n, passed: k, out, ...(k === n.plan.length ? { now: then.now, end: { how: 'won', place: 1, of: at.of } } : {}) }
  }
  return n
}

type Swimming = Pick<Match, 'me' | 'since' | 'picked'>

/** One tap on the question open now, alone or in a room; the same thing back if it doesn't count */
export function tap<T extends Swimming>(p: T, q: Question | null, choice: number, now: number): T {
  if (!q || now < p.me.wait || now - p.since < GUARD_MS || p.me.i >= QUESTIONS || choice < 0 || choice >= choiceCount(q)) return p
  const right = choice === q.answer
  const me = answer(p.me, right, now)
  return { ...p, me, picked: { choice, right }, since: right ? now : me.wait }
}

export function choose(m: Match, choice: number): Match {
  if (m.end || m.me.i >= QUESTIONS) return m
  const next = tap(m, questionAt(m.depth, m.seed, m.me.i, m.kinds), choice, m.now)
  return next === m || next.picked!.right ? next : { ...next, missed: m.missed + 1 }
}

/** Out of the water by choice; the count stands */
export const stop = (m: Match): Match => (m.end ? m : { ...m, end: { how: 'stopped', place: place(m), of: RIVALS.length + 1 } })
