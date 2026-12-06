import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { COUNT_CHOICES, OPS } from './logic'

/* What Target Tide shares through a room, and the checks every phone runs on it */

/** Grace for answers still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long everyone's working stays up before the next round: there is more to read than in other games */
export const REVEAL_MS = 12000

const MAX_COUNT = Math.max(...COUNT_CHOICES)
/** A tile id: a dealt number, or one made by the merges after it */
const tileId = z.number().int().min(0).max(2 * MAX_COUNT)

export const stepSchema = z.object({ a: tileId, op: z.enum(OPS as [string, ...string[]]), b: tileId })
/** Every merge a deal allows is one fewer tile, so a build never has more than this many */
const steps = z.array(stepSchema).max(MAX_COUNT - 1)

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  value: z.number().int().min(0).max(9999999).nullable(),
  off: z.number().int().min(0).max(9999999).nullable(),
  points: z.number().int().min(0).max(1000),
  /** How long the answer took, for breaking ties; null when there was none */
  ms: z.number().int().min(0).max(600000).nullable(),
  /** Only the merges the answer was built from */
  steps,
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's build: the merges and the tile picked as the answer. The host replays it before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  steps,
  tile: tileId,
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Closest first; between equals, whoever answered sooner; no answer last */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(([, a], [, b]) => (a.off ?? far) - (b.off ?? far) || (a.ms ?? far) - (b.ms ?? far))
}
