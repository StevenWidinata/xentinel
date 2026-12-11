import { describe, expect, it } from 'vitest'
import { QUESTION_MS, emptyPlacement, makeRound, type Placed } from './logic'
import { LATE_MS, boardSchema, firstBoard, messageSchema, nextStage, ranked, scorePlayer, type Heard, type Result } from './room'

const round = makeRound('shallow', 11, 3)
const perfect: Placed[] = round.gems.map((g) => ({ cell: g.cell, number: g.number }))
const rightAnswers = (ms: number): Heard['answers'] => round.questions.map((q) => ({ answer: q.answer, ms }))
const PLACE = 60000

describe('what travels through a room', () => {
  it('takes a placement and an answer, for a round and seed', () => {
    expect(messageSchema.safeParse({ kind: 'place', round: 1, seed: 11, placed: perfect }).success).toBe(true)
    expect(messageSchema.safeParse({ kind: 'place', round: 1, seed: 11, placed: emptyPlacement(round) }).success).toBe(true)
    expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, q: 2, answer: 14 }).success).toBe(true)
    expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, q: 0, answer: null }).success).toBe(true)
  })
  it('throws out squares off any grid, numbers outside 1 to 9, too many gems, and questions past the last', () => {
    expect(messageSchema.safeParse({ kind: 'place', round: 1, seed: 11, placed: [{ cell: 64, number: 3 }] }).success).toBe(false)
    expect(messageSchema.safeParse({ kind: 'place', round: 1, seed: 11, placed: [{ cell: 3, number: 0 }] }).success).toBe(false)
    expect(messageSchema.safeParse({ kind: 'place', round: 1, seed: 11, placed: Array(10).fill({ cell: null, number: null }) }).success).toBe(false)
    expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, q: 5, answer: 1 }).success).toBe(false)
    expect(messageSchema.safeParse({ kind: 'answer', round: 1, seed: 11, q: 0, answer: '3' }).success).toBe(false)
    expect(messageSchema.safeParse({ kind: 'guess', round: 1, seed: 11 }).success).toBe(false)
  })
  it('starts every match placing, on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.stage).toBe('place')
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
  it('goes from placing through each question, then to the scoring', () => {
    expect(nextStage('place', 3)).toBe(0)
    expect(nextStage(0, 3)).toBe(1)
    expect(nextStage(2, 3)).toBeNull()
    expect(nextStage(4, 5)).toBeNull()
  })
})

describe('scoring a player', () => {
  it('gives everything right 3 a gem, and 2 or 3 a question by speed', () => {
    const quick = scorePlayer(round, { place: { placed: perfect, ms: 20000 }, answers: rightAnswers(2000) }, PLACE, 'Ana')
    expect(quick).toMatchObject({ squares: 5, numbers: 5, right: 3, points: 15 + 9, ms: 26000 })
    const slow = scorePlayer(round, { place: { placed: perfect, ms: 20000 }, answers: rightAnswers(QUESTION_MS - 500) }, PLACE, 'Budi')
    expect(slow.points).toBe(15 + 6)
  })
  it('counts nothing for someone who sent nothing, and ranks them as such', () => {
    expect(scorePlayer(round, undefined, PLACE, 'Eka')).toEqual({ name: 'Eka', squares: 0, numbers: 0, right: 0, points: 0, ms: null })
    expect(scorePlayer(round, { answers: [] }, PLACE, 'Eka').ms).toBeNull()
  })
  it('throws out a faked placement but still counts the answers', () => {
    const twice = perfect.map((p) => ({ ...p, cell: perfect[0].cell }))
    const r = scorePlayer(round, { place: { placed: twice, ms: 1000 }, answers: rightAnswers(1000) }, PLACE, 'Cita')
    expect(r).toMatchObject({ squares: 0, numbers: 0, right: 3, points: 9 })
  })
  it('throws out a placement or an answer that came after its clock and the grace', () => {
    const late = scorePlayer(round, { place: { placed: perfect, ms: PLACE + LATE_MS + 1 }, answers: [{ answer: round.questions[0].answer, ms: QUESTION_MS + LATE_MS + 1 }] }, PLACE, 'Dewi')
    expect(late).toMatchObject({ squares: 0, right: 0, points: 0 })
    const justIn = scorePlayer(round, { place: { placed: perfect, ms: PLACE + 1000 }, answers: [{ answer: round.questions[0].answer, ms: QUESTION_MS + 1000 }] }, PLACE, 'Dewi')
    expect(justIn).toMatchObject({ squares: 5, right: 1, points: 15 + 2 })
  })
  it('throws out an answer that does not fit its question, such as a gem that was not offered', () => {
    const r = makeRound('shallow', 11, 5)
    expect(r.questions.some((q) => q.kind === 'most')).toBe(true)
    const off = r.questions.map((q) => ({ answer: q.kind === 'most' ? 999 : q.answer, ms: 1000 }))
    expect(scorePlayer(r, { answers: off }, PLACE, 'Fajar').right).toBe(r.questions.length - 1)
  })
  it('times the round as placing plus every question, an unanswered one counting its whole clock', () => {
    const answers: Heard['answers'] = [{ answer: null, ms: 3000 }, undefined, { answer: 1, ms: 5000 }]
    expect(scorePlayer(round, { place: { placed: perfect, ms: 30000 }, answers }, PLACE, 'Gita').ms).toBe(30000 + 3000 + QUESTION_MS + 5000)
    expect(scorePlayer(round, { answers }, PLACE, 'Gita').ms).toBe(PLACE + 3000 + QUESTION_MS + 5000)
  })
})

describe('the ranking', () => {
  const r = (name: string, points: number, ms: number | null): Result => ({ name, squares: 0, numbers: 0, right: 0, points, ms })

  it('puts the most points first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 5, 40000),
      b: r('Ana', 24, 30000),
      c: r('Budi', 24, 25000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 5, 35000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
})
