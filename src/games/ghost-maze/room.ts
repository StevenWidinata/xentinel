import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import type { Depth } from '../../store/settings'
import { MAX_MOVES, compareWalks, distances, mazePoints, newSeed, validMoves, walk, type Maze } from './logic'

/* What Ghost Maze shares through a room, and the checks every phone runs on it */

/** Grace for walks still on their way when the clock runs out */
export const LATE_MS = 1500
/** How long the walls and the ranking stay up before the next round */
export const REVEAL_MS = 10000

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  reached: z.boolean(),
  bumps: z.number().int().min(0).max(MAX_MOVES),
  /** Steps left to the exit by the shortest way */
  away: z.number().int().min(0).max(100),
  points: z.number().int().min(0).max(1000),
  /** How long after the round began the walk went in, for the ranking; null when none came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's walk, one letter a move. The host replays it in its own maze before it counts */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  moves: z.string().max(MAX_MOVES).regex(/^[NESW]*$/),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/**
 * Scores one player's walk by replaying it. One that could not be real, or came after the
 * clock and the grace, counts as nothing sent
 */
export function scoreWalk(depth: Depth, maze: Maze, heard: { moves: string; ms: number } | undefined, roundMs: number, name: string): Result {
  const toExit = distances(maze, maze.exit)
  if (!heard || heard.ms > roundMs + LATE_MS || !validMoves(maze, heard.moves))
    return { name, reached: false, bumps: 0, away: toExit[maze.start], points: 0, ms: null }
  const w = walk(maze, heard.moves)
  return { name, reached: w.reached, bumps: w.bumps, away: toExit[w.at], points: mazePoints(depth, w.reached, w.bumps), ms: Math.round(Math.max(0, heard.ms)) }
}

/**
 * Out of the maze first: fewest bumps, then quickest. Then those still inside, the closest
 * to the exit first. Nothing sent comes last
 */
export function ranked(results: Record<string, Result>): [string, Result][] {
  return Object.entries(results).sort(([, a], [, b]) => {
    if (a.ms === null || b.ms === null) return Number(a.ms === null) - Number(b.ms === null) || a.name.localeCompare(b.name)
    if (!a.reached && !b.reached) return a.away - b.away || a.bumps - b.bumps || a.name.localeCompare(b.name)
    return compareWalks({ ...a, ms: a.ms }, { ...b, ms: b.ms }) || a.name.localeCompare(b.name)
  })
}
