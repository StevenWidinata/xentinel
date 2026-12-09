import { describe, expect, it } from 'vitest'
import { emptyRebuild, makeDeal, validRebuild } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  const deal = makeDeal('deep', 3)

  it('takes a rebuild of cards and empty slots, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: deal.order }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: emptyRebuild(deal) }).success).toBe(true)
  })
  it('throws out cards that are not cards, and runs longer than any deck', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: [52] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: [-1] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: ['A♠'] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 3, rebuild: Array(21).fill(null) }).success).toBe(false)
  })
  it('leaves the deal-level check to the host: a well-formed run from another deal still fails it', () => {
    const other = makeDeal('deep', 4)
    const parsed = answerSchema.parse({ round: 1, seed: 3, rebuild: other.order })
    expect(other.order.some((c) => !deal.order.includes(c))).toBe(true)
    expect(validRebuild(deal, parsed.rebuild)).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, right: number, ms: number | null): Result => ({ name, right, points: right, ms })

  it('puts the most in place first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 5, 10000),
      b: r('Ana', 13, 40000),
      c: r('Budi', 13, 20000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 5, 8000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
})
