import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { DECK, DECK_SIZE } from './logic'

/* What Card Current shares through a room, and the checks every phone runs on it */

/** Grace for rebuilds still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the marked run and the ranking stay up before the next round */
export const REVEAL_MS = 9000

const MAX_DECK = Math.max(...Object.values(DECK))

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  /** Cards in their right place */
  right: z.number().int().min(0).max(MAX_DECK),
  points: z.number().int().min(0).max(1000),
  /** How long after the deck sank the rebuild went in, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's rebuild, a slot per card, null for an empty one. The host checks it against its own deal before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  rebuild: z
    .array(z.number().int().min(0).max(DECK_SIZE - 1).nullable())
    .max(MAX_DECK),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Most cards in place first; among equals, whoever finished sooner; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => b.right - a.right || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
