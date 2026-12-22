import { z } from 'zod'
import { NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { SHARDS, framePoints, newSeed, validFrame, type Deal, type Place } from './logic'

/* What Shard Rush shares through a room, and the checks every phone runs on it */

/** Grace for a full frame still on its way when the clock runs out */
export const LATE_MS = 1500
/** How long the winning frame stays up before the next round */
export const REVEAL_MS = 7000

/** Where one shard lies. No frame is larger than 6 by 5 */
const placeSchema = z.object({
  turn: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  r: z.number().int().min(0).max(5),
  c: z.number().int().min(0).max(5),
})
const placesSchema = z.array(placeSchema).length(SHARDS)

export const winnerSchema = z.object({
  id: clientId,
  /** Kept with the win, so someone who left right after still shows by name */
  name: z.string().max(NAME_MAX),
  places: placesSchema,
  points: z.number().int().min(0).max(1000),
  ms: z.number().int().min(0).max(600000),
})
export type Winner = z.infer<typeof winnerSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  /** Set when the round is over; the winner is null when the clock beat everyone */
  reveal: z.object({ winner: winnerSchema.nullable() }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's full frame. The host checks it against its own deal before it wins */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  places: placesSchema,
})

export const firstBoard = (): Board => ({ seed: newSeed(), reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** A frame as it reached this phone */
export interface Heard {
  id: string
  places: Place[]
  ms: number
}

/** The first frame, in the order they came, from a player in the match, in time, and truly full */
export function firstFull(deal: Deal, heard: readonly Heard[], players: Record<string, number>, roundMs: number): Heard | null {
  return heard.find((h) => h.id in players && h.ms <= roundMs + LATE_MS && validFrame(deal, h.places)) ?? null
}

/** Ends the round: the winner takes the points, the same as a full frame scores solo. Runs once per round */
export function settle(s: RoomState, seed: number, round: number, won: Heard | null, name: string, roundMs: number): RoomState {
  const b = readBoard(s)
  if (!b || b.reveal || b.seed !== seed || s.round !== round) return s
  if (!won) return { ...s, board: { ...b, reveal: { winner: null } } }
  const ms = Math.round(Math.max(0, won.ms))
  const points = framePoints(true, ms, roundMs)
  return {
    ...s,
    scores: { ...s.scores, [won.id]: (s.scores[won.id] ?? 0) + points },
    board: { ...b, reveal: { winner: { id: won.id, name, places: won.places, points, ms } } },
  }
}
