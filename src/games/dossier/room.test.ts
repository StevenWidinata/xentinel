import { describe, expect, it } from 'vitest'
import { QUESTION_MS, makeFile, makeQuestions } from './logic'
import { LATE_MS, boardAfter, boardSchema, firstBoard, messageSchema, nextStage, ranked, scorePlayer, type Heard, type Result } from './room'

const questions = makeQuestions(makeFile('mid', 11), 11)
const all = (ms: number, off = 0): Heard => questions.map((q) => ({ choice: (q.answer + off) % 4, ms }))

describe('what travels through a room', () => {
  it('takes a ready and an answer, for a round and seed', () => {
    expect(messageSchema.safeParse({ kind: 'ready', round: 1, seed: 11 }).success).toBe(true)
    for (const choice of [0, 3, null]) expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, q: 5, choice }).success).toBe(true)
  })
  it('throws out choices that were never offered, and questions past the last', () => {
    for (const bad of [{ q: 0, choice: 4 }, { q: 0, choice: -1 }, { q: 0, choice: '1' }, { q: 6, choice: 1 }, { q: 0 }])
      expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, ...bad }).success).toBe(false)
  })
  it('starts every match studying, on a readable board, and never repeats a kind over three files', () => {
    for (let i = 0; i < 50; i++) {
      const a = firstBoard()
      const b = boardAfter(a)
      const c = boardAfter(b)
      expect(a).toMatchObject({ stage: 'study', used: [], answered: [], reveal: null })
      expect(new Set([a.kind, b.kind, c.kind]).size).toBe(3)
      expect(boardSchema.safeParse(c).success).toBe(true)
    }
  })
  it('goes from studying through each question, then to the scoring', () => {
    expect([nextStage('study', 6), nextStage(0, 6), nextStage(5, 6)]).toEqual([0, 1, null])
  })
})

describe('scoring a player', () => {
  it('gives 8 for an instant right answer and 5 for a last-moment one', () => {
    expect(scorePlayer(questions, all(0), 'Ana')).toEqual({ name: 'Ana', right: 6, points: 48, ms: 0 })
    expect(scorePlayer(questions, all(QUESTION_MS), 'Ana')).toMatchObject({ points: 30, ms: 6 * QUESTION_MS })
  })
  it('gives nothing for wrong answers, but still times them', () => {
    expect(scorePlayer(questions, all(1000, 1), 'Budi')).toEqual({ name: 'Budi', right: 0, points: 0, ms: 6000 })
  })
  it('counts an unanswered question as its whole clock', () => {
    const heard = all(1000)
    heard[2] = undefined
    heard[3] = { choice: null, ms: 400 }
    expect(scorePlayer(questions, heard, 'Cita')).toMatchObject({ right: 4, ms: 4000 + 2 * QUESTION_MS })
  })
  it('takes an answer within the grace, and drops a later or impossible one', () => {
    const heard: Heard = [
      { choice: questions[0].answer, ms: QUESTION_MS + LATE_MS },
      { choice: questions[1].answer, ms: QUESTION_MS + LATE_MS + 1 },
      { choice: 9, ms: 100 },
    ]
    expect(scorePlayer(questions, heard, 'Dewi')).toMatchObject({ right: 1, points: 5 })
  })
  it('marks someone who sent nothing as such', () => {
    const none = { name: 'Eka', right: 0, points: 0, ms: null }
    expect(scorePlayer(questions, undefined, 'Eka')).toEqual(none)
    expect(scorePlayer(questions, questions.map(() => ({ choice: null, ms: QUESTION_MS })), 'Eka')).toEqual(none)
  })
})

describe('the ranking', () => {
  it('puts the most points first, the quicker among equals, then those who sent nothing by name', () => {
    const r = (name: string, points: number, ms: number | null): Result => ({ name, right: 0, points, ms })
    const order = ranked({ a: r('Dewi', 5, 40000), b: r('Ana', 24, 30000), c: r('Budi', 24, 25000), d: r('Eka', 0, null), e: r('Cita', 0, null), f: r('Fajar', 0, 9000) })
    expect(order.map(([id]) => id)).toEqual(['c', 'b', 'a', 'f', 'e', 'd'])
  })
})
