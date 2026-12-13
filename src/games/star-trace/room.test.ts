import { describe, expect, it } from 'vitest'
import { WAITED } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  it('takes a run as its taps and waits, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 7, events: [0, 3, WAITED, 2] }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 7, events: [] }).success).toBe(true)
  })
  it('throws out stars that cannot exist and runs too long to be real', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 7, events: [10] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 7, events: [-2] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 7, events: Array(500).fill(0) }).success).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, best: number, ms: number | null): Result => ({ name, best, top: best >= 10, points: best, ms })

  it('puts the longest chain first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 4, 30000),
      b: r('Ana', 10, 90000),
      c: r('Budi', 4, 20000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 0, 5000),
    }).map(([id]) => id)
    expect(order).toEqual(['b', 'c', 'a', 'f', 'e', 'd'])
  })
})
