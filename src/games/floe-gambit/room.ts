import { z } from 'zod'
import type { RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { COLS, RANKS, ROWS, aheadOf, canMove, moved, movesOf, startPosition, winOf, type Move, type Side } from './board'
import { MAX_QUESTIONS, pointsFor } from './logic'

/*
  Floe Gambit in a room: two players race the same questions, each on their own phone.
  Answers and moves go to the host, who takes them in the order they arrive: the first
  right answer earns the move, a wrong one sits the question out. Everything here is a
  rule the host's phone applies; no other phone moves a penguin or scores.
*/

/** Grace for an answer or a move still on its way when a clock runs out */
export const LATE_MS = 1200
/** The right answer stays up this long when nobody moved */
export const BETWEEN_MS = 2600
/** And this long after a move, so the other player sees it land */
export const MOVED_MS = 1600
/** Someone who drops out has this long to come back before the duel goes to the other */
export const AWAY_MS = 15000
/** How long a finished duel stays up */
export const REVEAL_MS = 9000

const seed32 = z.number().int().min(0).max(0xffffffff)
const side = z.union([z.literal(0), z.literal(1)])
const floe = z.number().int().min(0).max(COLS * ROWS - 1)
const question = z.number().int().min(0).max(MAX_QUESTIONS - 1)

export const boardSchema = z.object({
  /** This duel's; the question number does the rest */
  seed: seed32,
  floes: z.array(z.object({ side, rank: z.enum(RANKS) }).nullable()).length(COLS * ROWS),
  i: question,
  phase: z.enum(['ask', 'move', 'between', 'over']),
  /** Who has missed this question */
  out: z.array(side).max(2),
  /** Who earned this question's move */
  who: side.nullable(),
  /** How the question ended */
  how: z.enum(['moved', 'late', 'nobody', 'time']).nullable(),
  last: z.object({ from: floe, to: floe }).nullable(),
  end: z.object({ winner: side.nullable(), how: z.enum(['taken', 'edge', 'count', 'left']), points: z.number().int().min(0).max(20) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** What an answer or a move is about, so a late one never lands on the next question */
export const askSchema = z.object({ round: z.number().int().min(1).max(99), seed: seed32, i: question })
export type Ask = z.infer<typeof askSchema>
export const answerSchema = askSchema.extend({ choice: z.number().int().min(0).max(3) })
export const moveSchema = askSchema.extend({ from: floe, to: floe })

export const firstBoard = (): Board => ({ seed: newSeed(), floes: [...startPosition()], i: 0, phase: 'ask', out: [], who: null, how: null, last: null, end: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** The two players, side 0 first. Everyone who started the match keeps a score, so this holds when one drops out */
export const pairOf = (s: RoomState) => Object.keys(s.scores).sort().slice(0, 2)
export const sideOf = (s: RoomState, id: string): Side | null => {
  const at = pairOf(s).indexOf(id)
  return at === 0 || at === 1 ? at : null
}

const live = (s: RoomState, ask: Ask, phase: Board['phase']) => {
  const b = readBoard(s)
  return b && b.phase === phase && b.seed === ask.seed && b.i === ask.i && s.round === ask.round && s.phase === 'playing' ? b : null
}

function finish(s: RoomState, b: Board, winner: Side | null, how: 'taken' | 'edge' | 'count' | 'left'): RoomState {
  const scores = { ...s.scores }
  const won = (k: Side) => (how === 'left' && winner === null ? 0 : pointsFor(b.floes, k, winner))
  pairOf(s).forEach((id, k) => (scores[id] += won(k as Side)))
  return { ...s, scores, board: { ...b, phase: 'over', end: { winner, how, points: won(winner ?? 0) } } }
}

/** One answer each question, in the order they reach the host */
export function takeAnswer(s: RoomState, from: string, ask: Ask, right: boolean): RoomState {
  const b = live(s, ask, 'ask')
  const k = sideOf(s, from)
  if (!b || k === null || b.out.includes(k)) return s
  if (right) return { ...s, board: movesOf(b.floes, k).length ? { ...b, phase: 'move', who: k } : { ...b, phase: 'between', who: k, how: 'late' } }
  const out = [...b.out, k]
  return { ...s, board: out.length === 2 ? { ...b, out, phase: 'between', how: 'nobody' } : { ...b, out } }
}

/** Only whoever earned the move makes it, and only a move the penguin can make */
export function takeMove(s: RoomState, from: string, ask: Ask, m: Move): RoomState {
  const b = live(s, ask, 'move')
  const k = sideOf(s, from)
  if (!b || k === null || b.who !== k || !canMove(b.floes, k, m)) return s
  const next: Board = { ...b, floes: [...moved(b.floes, m)], phase: 'between', how: 'moved', last: { from: m.from, to: m.to } }
  const win = winOf(next.floes)
  return win ? finish(s, next, win.side, win.how) : { ...s, board: next }
}

/** The clock to answer, or to move, ran out */
export function timeUp(s: RoomState, ask: Ask, phase: 'ask' | 'move'): RoomState {
  const b = live(s, ask, phase)
  return b ? { ...s, board: { ...b, phase: 'between', how: phase === 'ask' ? 'time' : 'late' } } : s
}

/** On to the next question; after the last one, whoever has more penguins wins */
export function nextQuestion(s: RoomState, ask: Ask): RoomState {
  const b = live(s, ask, 'between')
  if (!b) return s
  if (b.i + 1 >= MAX_QUESTIONS) return finish(s, b, aheadOf(b.floes), 'count')
  return { ...s, board: { ...b, i: b.i + 1, phase: 'ask', out: [], who: null, how: null } }
}

/** A player has been gone too long: the duel goes to the one still here */
export function walkover(s: RoomState, seed: number, present: readonly string[]): RoomState {
  const b = readBoard(s)
  if (!b || b.seed !== seed || b.phase === 'over' || s.phase !== 'playing') return s
  const [zero, one] = pairOf(s).map((id) => present.includes(id))
  if (zero && one) return s
  const here: Side | null = zero ? 0 : one ? 1 : null
  return finish(s, b, here, 'left')
}

/** After the reveal: the next duel, or the results. With nobody left to play against, the match is over too */
export function advance(s: RoomState, seed: number): RoomState {
  const b = readBoard(s)
  if (!b?.end || b.seed !== seed || s.phase !== 'playing') return s
  if (s.round >= s.rounds || b.end.how === 'left') return { ...s, phase: 'results' }
  return { ...s, round: s.round + 1, board: firstBoard() }
}

