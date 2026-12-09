import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'

/* What Fold Lines shares through a room, and the checks every phone runs on it */

/** Grace for answers still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the marked net and the ranking stay up before the next round */
export const REVEAL_MS = 7000

/** An answer as it travels: a symbol's name, yes or no, or a cube's number */
const choice = z.string().regex(/^[a-z0-9]{1,8}$/)

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  choice: choice.nullable(),
  right: z.boolean(),
  points: z.number().int().min(0).max(1000),
  /** How long after the question appeared the answer came, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's pick. The host checks it is one the question offers before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  choice,
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Right answers first, quickest first; then wrong ones, quickest first; then no answer, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  const band = (r: Result) => (r.right ? 0 : r.choice !== null ? 1 : 2)
  return Object.entries(results).sort(([, a], [, b]) => band(a) - band(b) || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name))
}
