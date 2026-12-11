import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { MAX_GEMS, MAX_SIZE, QUESTION_CHOICES, QUESTION_MS, checkPlacement, isRight, newSeed, questionPoints, validAnswer, validPlacement, type Placed, type Round } from './logic'

/*
  What Glint Grid shares through a room, and the checks every phone runs on it.

  A round runs in stages the host moves on: everyone places at once, then every phone gets
  each question at the same moment. A stage ends when everyone still here has sent theirs,
  or when its clock (and a short grace) runs out.
*/

/** Grace for placements and answers still on their way when a clock runs out */
export const LATE_MS = 1500
/** How long the grids, the answers and the ranking stay up before the next round */
export const REVEAL_MS = 12000

const MAX_QUESTIONS = Math.max(...QUESTION_CHOICES)

/** Placing, then each question by its index */
export const stageSchema = z.union([z.literal('place'), z.number().int().min(0).max(MAX_QUESTIONS - 1)])
export type Stage = z.infer<typeof stageSchema>

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  squares: z.number().int().min(0).max(MAX_GEMS),
  numbers: z.number().int().min(0).max(MAX_GEMS),
  right: z.number().int().min(0).max(MAX_QUESTIONS),
  points: z.number().int().min(0).max(1000),
  /** Time taken over the round, for the ranking; null when nothing came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  stage: stageSchema,
  /** Who has sent theirs for this stage */
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

const placedSchema = z.object({
  cell: z.number().int().min(0).max(MAX_SIZE * MAX_SIZE - 1).nullable(),
  number: z.number().int().min(1).max(9).nullable(),
})

/** A player's gems as they put them back, or one answer. The host checks both against its own round */
export const messageSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('place'),
    round: z.number().int().min(1).max(99),
    seed: z.number().int().min(0).max(0xffffffff),
    placed: z.array(placedSchema).max(MAX_GEMS),
  }),
  z.object({
    kind: z.literal('answer'),
    round: z.number().int().min(1).max(99),
    seed: z.number().int().min(0).max(0xffffffff),
    q: z.number().int().min(0).max(MAX_QUESTIONS - 1),
    answer: z.number().int().min(0).max(999).nullable(),
  }),
])
export type Message = z.infer<typeof messageSchema>

export const firstBoard = (): Board => ({ seed: newSeed(), stage: 'place', answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** The stage after this one; null after the last question, when the round is scored */
export const nextStage = (stage: Stage, questions: number): Stage | null => (stage === 'place' ? 0 : stage + 1 < questions ? stage + 1 : null)

/** What a phone heard from one player this round, each with how long it took */
export interface Heard {
  place?: { placed: Placed[]; ms: number }
  answers: ({ answer: number | null; ms: number } | undefined)[]
}

/**
 * Scores one player's round. A placement counts if it could be real and came in time;
 * each answer the same, with up to 1 more for speed when right. The time for the ranking
 * adds up placing and every question, a question left unanswered counting its whole clock.
 */
export function scorePlayer(round: Round, heard: Heard | undefined, placeMs: number, name: string): Result {
  if (!heard || (!heard.place && !heard.answers.some(Boolean))) return { name, squares: 0, numbers: 0, right: 0, points: 0, ms: null }
  const p = heard.place && heard.place.ms <= placeMs + LATE_MS && validPlacement(round, heard.place.placed) ? heard.place : null
  const c = p ? checkPlacement(round, p.placed) : null
  let points = c?.points ?? 0
  let right = 0
  let ms = Math.min(placeMs, heard.place?.ms ?? placeMs)
  round.questions.forEach((q, i) => {
    const a = heard.answers[i]
    const ok = a && a.ms <= QUESTION_MS + LATE_MS && validAnswer(round, q, a.answer) ? a : null
    ms += Math.min(QUESTION_MS, ok?.ms ?? QUESTION_MS)
    if (ok && isRight(q, ok.answer)) {
      right++
      points += questionPoints(true, ok.ms)
    }
  })
  return { name, squares: c?.squares ?? 0, numbers: c?.numbers ?? 0, right, points, ms: Math.round(ms) }
}

/** Most points first; among equals, whoever was quicker; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(
    ([, a], [, b]) => b.points - a.points || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name),
  )
}
