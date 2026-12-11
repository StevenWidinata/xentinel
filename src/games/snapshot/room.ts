import { z } from 'zod'
import { MAX_ROOM, clientId, type RoomState } from '../../rooms/protocol'
import { LIVES, QUESTIONS_PER_SCENE, answer, drop, isOver, knockoutPoints, newSeed, standing, startPlay, validChoice, type Outcome, type Play, type Question } from './logic'

/*
  What Snapshot shares through a room, and the host's moves on it. A match is one long
  thread: lives carry from scene to scene, so the board holds the turns as well as the
  scene's seed. The host moves it on: from studying to asking, through every answer, to a
  look back at the harbour once the scene's questions are done, and then to the next scene
  or the results.
*/

/** Grace for an answer still on its way when a turn's clock runs out */
export const LATE_MS = 1500
/** A moment to read how the last turn went before the next turn's clock starts */
export const GAP_MS = 1200
/** How long the harbour shows again after its questions */
export const REVIEW_MS = 6000

const stageSchema = z.enum(['study', 'ask', 'review'])
export type Stage = z.infer<typeof stageSchema>

const playSchema = z.object({
  order: z.array(clientId).min(1).max(MAX_ROOM),
  lives: z.record(clientId, z.number().int().min(0).max(LIVES)),
  turn: clientId,
  q: z.number().int().min(0).max(QUESTIONS_PER_SCENE),
  crossed: z.array(z.number().int().min(0).max(3)).max(3),
})

/** How the last turn went, for every phone to show */
const lastSchema = z.object({
  who: clientId,
  /** The choice picked; null when the clock ran out */
  choice: z.number().int().min(0).max(3).nullable(),
  kind: z.enum(['right', 'miss', 'revealed']),
  out: z.boolean(),
  /** The question it was, and its right choice, so a revealed answer can be shown */
  q: z.number().int().min(0).max(QUESTIONS_PER_SCENE - 1),
  answer: z.number().int().min(0).max(3),
})
export type Last = z.infer<typeof lastSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  stage: stageSchema,
  /** Null until the first scene's study ends and the turns begin */
  play: playSchema.nullable(),
  /** Counts the turns taken this scene, so an answer meant for an earlier turn is never taken for a later one */
  step: z.number().int().min(0).max(999),
  last: lastSchema.nullable(),
  /** The last players are standing: the look back is the match's last */
  over: z.boolean(),
})
export type Board = z.infer<typeof boardSchema>

/** A player's answer for the turn they were given */
export const answerSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  step: z.number().int().min(0).max(999),
  choice: z.number().int().min(0).max(3).nullable(),
})

export const firstBoard = (): Board => ({ seed: newSeed(), stage: 'study', play: null, step: 0, last: null, over: false })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

type Scores = Record<string, number>

/** The study is over: the turns begin, the first time with everyone in the match on full lives */
export function begin(b: Board, order: string[]): Board {
  if (b.stage !== 'study') return b
  return { ...b, stage: 'ask', play: b.play ?? startPlay(order) }
}

/** After a turn or a knockout: once the last players stand, or the scene's questions are done, the harbour shows again */
function settle(b: Board): Board {
  if (!b.play) return b
  if (isOver(b.play)) return { ...b, stage: 'review', over: true }
  if (b.play.q >= QUESTIONS_PER_SCENE) return { ...b, stage: 'review' }
  return b
}

/**
 * The player whose turn it is answers (or their clock ran out: null). Anything else, an
 * answer from someone else or for another turn, changes nothing. A knockout scores a
 * point for everyone still standing
 */
export function take(b: Board, scores: Scores, questions: Question[], from: string, step: number, choice: number | null): { board: Board; scores: Scores } | null {
  const p = b.play
  if (b.stage !== 'ask' || !p || from !== p.turn || step !== b.step) return null
  const q = questions[p.q]
  if (!q || !validChoice(q, choice)) return null
  const s = answer(p, q, choice)
  const last: Last = { who: from, choice, kind: s.outcome.kind, out: s.out !== null, q: p.q, answer: q.answer }
  const next = settle({ ...b, play: s.play, step: b.step + 1, last })
  return { board: next, scores: s.out ? knockoutPoints(scores, s.play) : scores }
}

/** Players who left are out, each a knockout; if one held the turn, it passes on */
export function leave(b: Board, scores: Scores, present: string[]): { board: Board; scores: Scores } {
  if (!b.play || b.over) return { board: b, scores }
  let play: Play = b.play
  let sc = scores
  let moved = false
  for (const id of standing(play)) {
    if (present.includes(id)) continue
    const wasTurn = play.turn === id
    play = drop(play, id)
    sc = knockoutPoints(sc, play)
    moved ||= wasTurn
  }
  if (play === b.play) return { board: b, scores }
  // A new turn gets a fresh clock
  return { board: settle({ ...b, play, step: moved ? b.step + 1 : b.step }), scores: sc }
}

/** On to the next scene to study, the turns going on from where they were */
export const nextScene = (b: Board): Board => ({ ...b, seed: newSeed(), stage: 'study', play: b.play && { ...b.play, q: 0, crossed: [] }, step: 0, last: null })

/** The outcome of a turn, as the logic describes it */
export const outcomeOf = (l: Last): Outcome => (l.kind === 'right' ? { kind: 'right' } : { kind: l.kind, out: l.out })
