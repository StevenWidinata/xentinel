import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { CELLS } from './logic'

/* What Sum Lattice shares through a room, and the checks every phone runs on it */

/** Grace for grids still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the ranking stays up before the next round */
export const REVEAL_MS = 8000

/** A grid as it travels: nine cells in reading order, 0 for empty */
const grid = z.array(z.number().int().min(0).max(9)).length(CELLS)

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  solved: z.boolean(),
  points: z.number().int().min(0).max(1000),
  /** How long the solve took, for the ranking; null when it wasn't solved */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's grid once it hits every total, or null for a pass. The host checks it before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  grid: grid.nullable(),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Solved first, fastest first among them; then everyone who didn't, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(([, a], [, b]) => Number(b.solved) - Number(a.solved) || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name))
}
