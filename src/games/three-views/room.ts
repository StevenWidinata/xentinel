import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { MAX_H, MAX_SIZE, buildPoints, match, newSeed, validBuild, viewsOf, type Shape } from './logic'

/* What Three Views shares through a room, and the checks every phone runs on it */

/** Grace for builds still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the builds and the ranking stay up before the next round */
export const REVEAL_MS = 9000

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  right: z.boolean(),
  /** How many of the three views the build matched */
  views: z.number().int().min(0).max(3),
  points: z.number().int().min(0).max(1000),
  /** How long after the round began the build went in, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's build: a height for every square. The host checks it against its own shape before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  build: z.array(z.number().int().min(0).max(MAX_H)).max(MAX_SIZE * MAX_SIZE),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/**
 * Scores one player's build. One that could not be real, or came after the clock and the
 * grace, counts as nothing sent; a right one scores 5 and up to 3 more for speed, any other 1 for each view it matches
 */
export function scoreBuild(shape: Shape, heard: { build: number[]; ms: number } | undefined, roundMs: number, name: string): Result {
  if (!heard || heard.ms > roundMs + LATE_MS || !validBuild(shape, heard.build)) return { name, right: false, views: 0, points: 0, ms: null }
  const m = match(shape.views, viewsOf(shape.size, heard.build))
  const ms = Math.round(Math.max(0, heard.ms))
  const views = [m.top, m.front, m.side].filter(Boolean).length
  return { name, right: m.all, views, points: buildPoints(views, ms, roundMs), ms }
}

/** Most points first; among equals, whoever finished sooner; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => b.points - a.points || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
