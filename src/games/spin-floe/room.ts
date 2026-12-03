import { z } from 'zod'
import { MAX_ROOM, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { FACES } from './logic'

/* What Spin Floe shares through a room, and the checks every phone runs on it */

/** Grace for answers still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the unfolded cube stays up before the next round */
export const REVEAL_MS = 6000

const face = z.enum(FACES as [string, ...string[]])

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z
    .object({
      results: z.record(
        clientId,
        z.object({ face: face.nullable(), total: z.number().int().nullable(), points: z.number().int().min(0).max(1000) }),
      ),
    })
    .nullable(),
})
export type Board = z.infer<typeof boardSchema>

export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  face,
  total: z.number().int().min(-99999).max(99999).nullable(),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}
