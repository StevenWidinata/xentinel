import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { POINTS, WRONG, isRight } from './logic'
import type { Question } from './tools'

/*
  Buzz Rush in a room: a true buzzer race. Everyone sees the same question; the first
  buzz the host hears answers alone. Right scores 10 and ends the question. Wrong, or no
  answer in time, costs 5 and locks that player out, and the race opens again for the
  rest. The room's own buzzed and lockedOut hold who is answering and who is out, so the
  room page announces each buzz; the board holds the question's seed and what happened.

  Everything here is a rule the host's phone applies to the room; no other phone scores.
*/

/** Grace for a buzz or an answer still on its way when a clock runs out */
export const LATE_MS = 1200
/** How long the answer and who buzzed stay up before the next question */
export const REVEAL_MS = 6000
/** How many of the makers asked lately every phone keeps, so they all deal the same next question */
const RECENT = 8

const maker = z.string().regex(/^[a-zA-Z]{1,24}$/)

export const trySchema = z.object({
  id: clientId,
  /** Kept with the try, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  right: z.boolean(),
  /** Buzzed and gave no answer in time */
  late: z.boolean(),
})
export type Try = z.infer<typeof trySchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  recent: z.array(maker).max(RECENT),
  /** Every answer given to this question, in order */
  tries: z.array(trySchema).max(MAX_ROOM),
  reveal: z.object({ how: z.enum(['right', 'time', 'nobody']) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** A buzz, for this round's question only */
export const buzzSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
})

/** An answer as it travels: a typed number, or the place of the choice picked */
export const answerSchema = buzzSchema.extend({ value: z.number().int().min(-99999).max(99999) })

export const firstBoard = (): Board => ({ seed: newSeed(), recent: [], tries: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** Whether a change is for this question: the same round and seed, and not yet revealed */
const live = (s: RoomState, seed: number, round: number) => {
  const b = readBoard(s)
  return b && !b.reveal && b.seed === seed && s.round === round && s.phase === 'playing' ? b : null
}

/** Everyone playing who is still in the room is out: nobody is left to buzz */
const allOut = (s: RoomState, present: readonly string[]) => {
  const left = Object.keys(s.scores).filter((id) => present.includes(id))
  return left.length > 0 && left.every((id) => s.lockedOut.includes(id))
}

/** The host takes a buzz: only while the question is open, nobody holds the buzzer, and the player is not out */
export function takeBuzz(s: RoomState, from: string, seed: number, round: number, present: readonly string[]): RoomState {
  if (!live(s, seed, round) || s.buzzed || !(from in s.scores) || s.lockedOut.includes(from) || !present.includes(from)) return s
  return { ...s, buzzed: from }
}

/** A wrong answer, or none in time: minus 5, out of this question, and the race opens again */
function miss(s: RoomState, b: Board, who: string, name: string, late: boolean, present: readonly string[]): RoomState {
  const next: RoomState = {
    ...s,
    scores: { ...s.scores, [who]: (s.scores[who] ?? 0) + WRONG },
    buzzed: null,
    lockedOut: [...s.lockedOut, who],
    board: { ...b, tries: [...b.tries, { id: who, name, right: false, late }] },
  }
  return allOut(next, present) ? { ...next, board: { ...b, tries: (next.board as Board).tries, reveal: { how: 'nobody' } } } : next
}

/** The host checks an answer from whoever holds the buzzer, and only from them */
export function takeAnswer(s: RoomState, from: string, name: string, q: Question, value: number, seed: number, round: number, present: readonly string[]): RoomState {
  const b = live(s, seed, round)
  if (!b || s.buzzed !== from) return s
  if (q.answer.type === 'choice' && (value < 0 || value > 3)) return s
  if (!isRight(q, value)) return miss(s, b, from, name, false, present)
  return {
    ...s,
    scores: { ...s.scores, [from]: (s.scores[from] ?? 0) + POINTS },
    buzzed: null,
    board: { ...b, tries: [...b.tries, { id: from, name, right: true, late: false }], reveal: { how: 'right' } },
  }
}

/** The host's clock to answer ran out on whoever buzzed */
export function timeOut(s: RoomState, who: string, name: string, seed: number, round: number, present: readonly string[]): RoomState {
  const b = live(s, seed, round)
  if (!b || s.buzzed !== who) return s
  return miss(s, b, who, name, true, present)
}

/** Whoever held the buzzer has left, or everyone still here is out: the rest need not wait for a clock */
export function leavers(s: RoomState, seed: number, round: number, present: readonly string[], nameOf: (id: string) => string): RoomState {
  const b = live(s, seed, round)
  if (!b) return s
  if (s.buzzed && !present.includes(s.buzzed)) return miss(s, b, s.buzzed, nameOf(s.buzzed), true, present)
  return !s.buzzed && allOut(s, present) ? { ...s, board: { ...b, reveal: { how: 'nobody' } } } : s
}

/** The host's clock to buzz ran out with nobody holding the buzzer */
export function timeUp(s: RoomState, seed: number, round: number): RoomState {
  const b = live(s, seed, round)
  if (!b || s.buzzed) return s
  return { ...s, board: { ...b, reveal: { how: 'time' } } }
}

/** After the reveal: the next question, dealt so it is not a sort asked lately, or the results */
export function advance(s: RoomState, seed: number, round: number, asked: string): RoomState {
  const b = readBoard(s)
  if (!b?.reveal || b.seed !== seed || s.round !== round) return s
  if (s.round >= s.rounds) return { ...s, phase: 'results', buzzed: null, lockedOut: [] }
  return {
    ...s,
    round: s.round + 1,
    buzzed: null,
    lockedOut: [],
    board: { seed: newSeed(), recent: [...b.recent, asked].slice(-RECENT), tries: [], reveal: null },
  }
}
