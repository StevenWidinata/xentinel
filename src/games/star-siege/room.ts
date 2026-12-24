import { z } from 'zod'
import { MAX_ROOM, clientId, type RoomState } from '../../rooms/protocol'
import { allLocked, isOver, newSeed, takeAnswer, type Siege } from './logic'

/*
  What Star Siege shares through a room, and the host's moves on it. The room's scores are
  the stars themselves. One seed deals the whole match, a puzzle a round. The host takes
  answers in the order they arrive: a puzzle ends with the first right one, when everyone
  still in has missed it, or when its clock runs out, and then shows for a while solved.
*/

/** Grace for an answer still on its way when the clock runs out */
export const LATE_MS = 1000
/** How long the solved puzzle and the stars stay up */
export const REVEAL_MS = 10000

const count = z.number().int().min(-2).max(MAX_ROOM)

export const boardSchema = z.object({
  /** The whole match's */
  seed: z.number().int().min(0).max(0xffffffff),
  /** Who has missed this puzzle */
  locked: z.array(clientId).max(MAX_ROOM),
  /** Stars won and lost on this puzzle, by player */
  change: z.record(clientId, count),
  /** Whoever this puzzle put out */
  out: z.array(clientId).max(MAX_ROOM),
  /** How it ended; null while it is open */
  end: z
    .object({
      how: z.enum(['solved', 'missed', 'time']),
      winner: clientId.nullable(),
      /** Only one player is still in: the match ends here */
      over: z.boolean(),
    })
    .nullable(),
})
export type Board = z.infer<typeof boardSchema>
export type Stars = Record<string, number>

export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  choice: z.number().int().min(0).max(3),
})

const open = (seed: number): Board => ({ seed, locked: [], change: {}, out: [], end: null })
export const firstBoard = (): Board => open(newSeed())
/** The next puzzle comes from the same seed: the round says which */
export const nextBoard = (b: Board): Board => open(b.seed)

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** One player's answer; null when it changes nothing. `here` is who is in the room now */
export function take(b: Board, stars: Stars, from: string, right: boolean, here: readonly string[]): { board: Board; scores: Stars } | null {
  if (b.end) return null
  const t = takeAnswer({ stars, locked: b.locked }, from, right, here)
  if (!t) return null
  const change = { ...b.change }
  for (const id of Object.keys(stars)) {
    const d = t.siege.stars[id] - stars[id]
    // Someone who missed it and is then raided loses two
    if (d) change[id] = (change[id] ?? 0) + d
  }
  const board: Board = {
    ...b,
    locked: t.siege.locked,
    change,
    out: [...b.out, ...t.out],
    end: t.done ? { how: right ? 'solved' : 'missed', winner: right ? from : null, over: isOver(t.siege) } : null,
  }
  return { board, scores: t.siege.stars }
}

/** The clock ran out, or whoever could still answer has left */
export function close(b: Board, stars: Stars, how: 'missed' | 'time'): Board {
  return b.end ? b : { ...b, end: { how, winner: null, over: isOver({ stars }) } }
}

/** Whether nobody in the room can still answer; an empty room is not waited out this way */
export const stuck = (b: Board, stars: Stars, here: readonly string[]) => {
  const s: Siege = { stars, locked: b.locked }
  return !b.end && here.some((id) => (stars[id] ?? 0) > 0) && allLocked(s, here)
}

/** After the reveal: whether the match goes on, with another puzzle to come and two or more here still in */
export const goesOn = (b: Board, stars: Stars, here: readonly string[], round: number, rounds: number) =>
  round < rounds && !b.end?.over && here.filter((id) => (stars[id] ?? 0) > 0).length > 1
