import { describe, expect, it } from 'vitest'
import { KINDS, choiceIds, isRight, makeRound } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  it('takes every answer any question offers', () => {
    for (const kind of KINDS)
      for (let seed = 0; seed < 20; seed++) {
        const { question } = makeRound('deep', seed, { kinds: [kind], time: 15 })
        const ids = choiceIds(question)
        expect(ids.filter((c) => isRight(question, c))).toHaveLength(1)
        for (const c of ids) expect(answerSchema.safeParse({ round: 1, seed, choice: c }).success).toBe(true)
      }
  })
  it('throws out anything that could not be an answer', () => {
    for (const c of ['', 'Circle', 'a b', '<b>', 'toolongchoice', 3])
      expect(answerSchema.safeParse({ round: 1, seed: 1, choice: c }).success).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, right: boolean, choice: string | null, ms: number | null): Result => ({ name, right, choice, points: right ? 10 : 0, ms })

  it('puts right answers first, quickest first, then wrong ones, then no answer by name', () => {
    const order = ranked({
      a: r('Dewi', false, 'ring', 2000),
      b: r('Ana', true, 'star', 6000),
      c: r('Budi', true, 'star', 3000),
      d: r('Eka', false, null, null),
      e: r('Cita', false, null, null),
      f: r('Fajar', false, 'plus', 1000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
})
