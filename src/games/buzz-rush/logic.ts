import type { Depth } from '../../store/settings'
import { MATHS } from './maths'
import { MEMORY } from './memory'
import { LOGIC } from './reason'
import { SPATIAL } from './spatial'
import { dice, type Kind, type Maker, type Question } from './tools'

/*
  Buzz Rush: a rapid quiz across maths, memory, logic and space. Every question is
  dealt fresh from a seed by one of many makers, so the questions never run out, and
  the same seed deals the same question on every phone in a room.
*/

export const KINDS: readonly Kind[] = ['maths', 'memory', 'logic', 'spatial']
const LETTER: Record<Kind, string> = { maths: 'm', memory: 'f', logic: 'l', spatial: 's' }

export const MAKERS: Maker[] = [...MATHS, ...MEMORY, ...LOGIC, ...SPATIAL]

/** Seconds a question stays open for buzzing */
export const TIME_CHOICES = [10, 15, 20] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 15

export const ROUND_CHOICES = [10, 15, 20] as const
export const DEFAULT_ROUNDS = 10

/** Time to answer once buzzed: typing takes longer than tapping */
export const TYPE_MS = 10000
export const PICK_MS = 8000

export const POINTS = 10
/** A wrong answer costs this, and locks the player out of that question */
export const WRONG = -5

export interface BuzzOptions {
  kinds: Kind[]
  time: Time
}

export const DEFAULT_OPTIONS: BuzzOptions = { kinds: [...KINDS], time: DEFAULT_TIME }

export const kindsKey = (kinds: readonly Kind[]) =>
  KINDS.filter((k) => kinds.includes(k))
    .map((k) => LETTER[k])
    .join('')

export function readBuzzOptions(raw: Partial<Record<string, string | null>> | undefined): BuzzOptions {
  const k = raw?.kinds
  const kinds = k && /^[mfls]{1,4}$/.test(k) ? KINDS.filter((x) => k.includes(LETTER[x])) : [...KINDS]
  const n = Number(raw?.time)
  return {
    kinds: kinds.length ? kinds : [...KINDS],
    time: raw?.time && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME,
  }
}

export const writeBuzzOptions = (o: BuzzOptions): Record<string, string> => ({ kinds: kindsKey(o.kinds), time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/** Points for an answer: right scores, wrong costs, and no answer is nothing */
export const pointsFor = (right: boolean | null) => (right === null ? 0 : right ? POINTS : WRONG)

/**
 * Deals one question: a kind first, evenly among those picked, then one of its makers
 * for the depth, skipping any maker in `recent` while another is left
 */
export function makeQuestion(depth: Depth, seed: number, o: BuzzOptions = DEFAULT_OPTIONS, recent: readonly string[] = []): Question {
  const d = dice(seed)
  const kind = d.pick(o.kinds.length ? o.kinds : KINDS)
  const fits = MAKERS.filter((m) => m.kind === kind && (!m.depths || m.depths.includes(depth)))
  const fresh = fits.filter((m) => !recent.includes(m.id))
  const maker = d.pick(fresh.length ? fresh : fits)
  return { ...maker.make(d, depth), kind, maker: maker.id }
}

/** Whether what a player gave is right: a typed number, or the index of the choice they tapped */
export function isRight(q: Question, given: number): boolean {
  return q.answer.type === 'number' ? given === q.answer.value : given === q.answer.index
}
