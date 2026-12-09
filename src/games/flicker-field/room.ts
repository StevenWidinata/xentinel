import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'

/* What Flicker Field shares through a room, and the checks every phone runs on it */

/** Grace for totals still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the grid and the ranking stay up before the next round */
export const REVEAL_MS = 8000

/** The biggest total a grid can have, 25 numbers of 99, with room for a slip of the finger */
const value = z.number().int().min(0).max(99999)

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  value: value.nullable(),
  off: value.nullable(),
  points: z.number().int().min(0).max(1000),
  /** How long the total took, for breaking ties; null when there was none */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's total. Every phone deals the same grid, so the host scores it against its own */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  value,
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Closest first; between equals, whoever answered sooner; no total last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => (a.off ?? far) - (b.off ?? far) || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
