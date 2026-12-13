import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import type { Depth } from '../../store/settings'
import { LEVELS, LIVES_CHOICES, WAITED, maxEvents, newSeed } from './logic'

/* What Star Trace shares through a room, and the checks every phone runs on it */

/** Grace for runs still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the ranking stays up before the next round */
export const REVEAL_MS = 9000
/** The longest a run can take in a room; whoever is still going then sends where they got to */
export const ROOM_LIMIT_MS: Record<Depth, number> = { shallow: 150000, mid: 210000, deep: 270000 }

const DEPTHS = Object.keys(LEVELS) as Depth[]
const MAX_TOP = Math.max(...DEPTHS.map((d) => LEVELS[d].top))
const MAX_STARS = Math.max(...DEPTHS.map((d) => LEVELS[d].stars))
const MAX_EVENTS = Math.max(...DEPTHS.map((d) => maxEvents(d, Math.max(...LIVES_CHOICES))))

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  /** The longest chain held, and whether that was the top of the sky */
  best: z.number().int().min(0).max(MAX_TOP),
  top: z.boolean(),
  points: z.number().int().min(0).max(1000),
  /** How long after the round began the run went in, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's run, as every star tapped and every wait too long. The host plays it back against its own sky before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  events: z
    .array(z.number().int().min(WAITED).max(MAX_STARS - 1))
    .max(MAX_EVENTS),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** The longest chain first; among equals, whoever finished sooner; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => (b.ms === null ? -1 : b.best) - (a.ms === null ? -1 : a.best) || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
