import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { FILE_KINDS, QUESTIONS_PER_FILE, QUESTION_MS, isRight, newSeed, nextKind, questionPoints, validAnswer, type Question } from './logic'

/*
  What Dossier shares through a room, and the checks every phone runs on it.

  A round is one file, in stages the host moves on: everyone studies it at once, then every
  phone gets each question at the same moment. Studying ends when its clock runs out, or
  sooner once everyone still here is ready; a question ends when everyone still here has
  answered, or when its clock (and a short grace) runs out.
*/

/** Grace for answers still on their way when a clock runs out */
export const LATE_MS = 1500
/** How long the marked file and the ranking stay up before the next file */
export const REVEAL_MS = 12000

/** Studying, then each question by its index */
export const stageSchema = z.union([z.literal('study'), z.number().int().min(0).max(QUESTIONS_PER_FILE - 1)])
export type Stage = z.infer<typeof stageSchema>

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  right: z.number().int().min(0).max(QUESTIONS_PER_FILE),
  points: z.number().int().min(0).max(1000),
  /** Time taken over the questions, for the ranking; null when no answer came */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

const seed = z.number().int().min(0).max(0xffffffff)
const kind = z.enum(FILE_KINDS)

export const boardSchema = z.object({
  seed,
  kind,
  /** The kinds of file already seen this match, so none repeats while a new one is left */
  used: z.array(kind).max(99),
  stage: stageSchema,
  /** Who is ready, or has answered, at this stage */
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/** Ready to close the file, or one answer. The host checks answers against its own questions */
export const messageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ready'), round: z.number().int().min(1).max(99), seed }),
  z.object({
    kind: z.literal('answer'),
    round: z.number().int().min(1).max(99),
    seed,
    q: z.number().int().min(0).max(QUESTIONS_PER_FILE - 1),
    choice: z.number().int().min(0).max(3).nullable(),
  }),
])

/** A closed file yet to be opened, of a kind this match has not had */
export const newBoard = (used: Board['used'] = []): Board => {
  const s = newSeed()
  return { seed: s, kind: nextKind(s, used), used, stage: 'study', answered: [], reveal: null }
}
export const firstBoard = (): Board => newBoard()
export const boardAfter = (b: Board): Board => newBoard([...b.used, b.kind])

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** The stage after this one; null after the last question, when the round is scored */
export const nextStage = (stage: Stage, questions: number): Stage | null => (stage === 'study' ? 0 : stage + 1 < questions ? stage + 1 : null)

/** The answers a phone heard from one player this round, each with how long it took */
export type Heard = ({ choice: number | null; ms: number } | undefined)[]

/**
 * Scores one player's round, as solo: 5 for a right answer and up to 3 more for speed. An
 * answer counts if it fits its question and came in time. The time for the ranking adds up
 * every question, one left unanswered counting its whole clock.
 */
export function scorePlayer(questions: Question[], heard: Heard | undefined, name: string): Result {
  let points = 0
  let right = 0
  let ms = 0
  let sent = false
  questions.forEach((q, i) => {
    const a = heard?.[i]
    const ok = a && a.choice !== null && a.ms <= QUESTION_MS + LATE_MS && validAnswer(q, a.choice) ? a : null
    if (ok) sent = true
    ms += Math.max(0, Math.min(QUESTION_MS, ok?.ms ?? QUESTION_MS))
    if (ok && isRight(q, ok.choice)) {
      right++
      points += questionPoints(true, ok.ms)
    }
  })
  return { name, right, points, ms: sent ? Math.round(ms) : null }
}

/** Most points first; among equals, whoever was quicker; nothing sent last, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(([, a], [, b]) => b.points - a.points || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name))
}
