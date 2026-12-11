import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { CELLS, newSeed } from './logic'

/* What Hidden Floes shares through a room, and the checks every phone runs on it */

/** Grace for grids still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the marked grids and the ranking stay up before the next round */
export const REVEAL_MS = 9000

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  exact: z.number().int().min(0).max(CELLS),
  near: z.number().int().min(0).max(CELLS),
  wrong: z.number().int().min(0).max(CELLS),
  perfect: z.boolean(),
  points: z.number().int().min(0).max(1000),
  /** How long after the floes sank the grid went in, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's grid: the cells they filled. The host checks it against its own field before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  filled: z.array(z.number().int().min(0).max(CELLS - 1)).max(CELLS),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Most points first; among equals, whoever finished sooner; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => b.points - a.points || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
