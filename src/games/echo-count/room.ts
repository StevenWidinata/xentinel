import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { pointsFor } from './logic'

/*
  Echo Count in a room: a buzzer race. Pip reads the same question on every phone. The
  first buzz the host hears stops him everywhere, and that player answers alone. Right
  ends the question; wrong, or no answer in time, costs nothing but locks them out, and
  Pip reads on for the rest from the step the buzz cut off.

  A repeat is heard on one phone only and takes a point off what that player can win.
  The room's own buzzed and lockedOut hold the race. Everything here is a rule the host's
  phone applies; no other phone scores.
*/

/** The time to type an answer after a buzz */
export const HAND_MS = 10000
/** Grace for a buzz or an answer still on its way when a clock runs out */
export const LATE_MS = 1200
/** How long the steps, the total and who tried stay up */
export const REVEAL_MS = 9000

const seed32 = z.number().int().min(0).max(0xffffffff)

export const boardSchema = z.object({
  seed: seed32,
  /** The step reading goes on from; the number of steps once everything has been read */
  from: z.number().int().min(0).max(20),
  /** Time gone on the clock at the last buzz, for the speed points; 0 while Pip was still reading */
  ms: z.number().int().min(0).max(60000),
  /** How many repeats each player asked for */
  again: z.record(clientId, z.number().int().min(1).max(99)),
  /** Every answer given, in order. The name is kept, so someone who left still shows */
  tries: z.array(z.object({ id: clientId, name: z.string().max(NAME_MAX), late: z.boolean(), points: z.number().int().min(0).max(20) })).max(MAX_ROOM),
  reveal: z.object({ how: z.enum(['right', 'time', 'nobody']) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A buzz or a repeat, for this round's question only */
export const askSchema = z.object({ round: z.number().int().min(1).max(99), seed: seed32 })
export const answerSchema = askSchema.extend({ value: z.number().int().min(-99999).max(99999) })
export type Ask = z.infer<typeof askSchema>

export const firstBoard = (): Board => ({ seed: newSeed(), from: 0, ms: 0, again: {}, tries: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** The board, if a change is for the question that is open now */
const live = (s: RoomState, ask: Ask) => {
  const b = readBoard(s)
  return b && !b.reveal && b.seed === ask.seed && s.round === ask.round && s.phase === 'playing' ? b : null
}

const canPlay = (s: RoomState, id: string, present: readonly string[]) => id in s.scores && present.includes(id) && !s.lockedOut.includes(id)

/** The first buzz takes the question. The host notes how far the reading and the clock had come */
export function takeBuzz(s: RoomState, who: string, ask: Ask, at: { from: number; ms: number }, present: readonly string[]): RoomState {
  const b = live(s, ask)
  if (!b || s.buzzed || !canPlay(s, who, present)) return s
  return { ...s, buzzed: who, board: { ...b, from: Math.max(b.from, at.from), ms: at.ms } }
}

/** A player hears the question again: a point off what they can win, noted by the host */
export function takeAgain(s: RoomState, who: string, ask: Ask, present: readonly string[]): RoomState {
  const b = live(s, ask)
  if (!b || !canPlay(s, who, present)) return s
  return { ...s, board: { ...b, again: { ...b.again, [who]: Math.min(99, (b.again[who] ?? 0) + 1) } } }
}

/** Out of this question at no cost, and the race opens again if anyone is left in it */
function miss(s: RoomState, b: Board, who: string, name: string, late: boolean, present: readonly string[]): RoomState {
  const lockedOut = [...s.lockedOut, who]
  const over = !Object.keys(s.scores).some((id) => present.includes(id) && !lockedOut.includes(id))
  return { ...s, buzzed: null, lockedOut, board: { ...b, tries: [...b.tries, { id: who, name, late, points: 0 }], reveal: over ? { how: 'nobody' } : null } }
}

/** Only whoever holds the buzzer is heard */
export function takeAnswer(s: RoomState, who: string, name: string, ask: Ask, right: boolean, windowMs: number, present: readonly string[]): RoomState {
  const b = live(s, ask)
  if (!b || s.buzzed !== who) return s
  if (!right) return miss(s, b, who, name, false, present)
  const points = pointsFor(b.ms, windowMs, b.again[who])
  return {
    ...s,
    scores: { ...s.scores, [who]: (s.scores[who] ?? 0) + points },
    buzzed: null,
    board: { ...b, tries: [...b.tries, { id: who, name, late: false, points }], reveal: { how: 'right' } },
  }
}

/** Whoever buzzed gave no answer in time */
export function timeOut(s: RoomState, who: string, name: string, ask: Ask, present: readonly string[]): RoomState {
  const b = live(s, ask)
  return b && s.buzzed === who ? miss(s, b, who, name, true, present) : s
}

/** Whoever held the buzzer has left, or nobody still here can answer: the rest need not wait for a clock */
export function leavers(s: RoomState, ask: Ask, present: readonly string[], nameOf: (id: string) => string): RoomState {
  const b = live(s, ask)
  if (!b) return s
  if (s.buzzed && !present.includes(s.buzzed)) return miss(s, b, s.buzzed, nameOf(s.buzzed), true, present)
  const here = Object.keys(s.scores).filter((id) => present.includes(id))
  return !s.buzzed && here.length > 0 && here.every((id) => s.lockedOut.includes(id)) ? { ...s, board: { ...b, reveal: { how: 'nobody' } } } : s
}

/** The clock to buzz ran out with nobody holding the buzzer */
export function timeUp(s: RoomState, ask: Ask): RoomState {
  const b = live(s, ask)
  return b && !s.buzzed ? { ...s, board: { ...b, reveal: { how: 'time' } } } : s
}

/** After the reveal: the next question, or the results */
export function advance(s: RoomState, ask: Ask): RoomState {
  const b = readBoard(s)
  if (!b?.reveal || b.seed !== ask.seed || s.round !== ask.round) return s
  if (s.round >= s.rounds) return { ...s, phase: 'results', buzzed: null, lockedOut: [] }
  return { ...s, round: s.round + 1, buzzed: null, lockedOut: [], board: firstBoard() }
}
