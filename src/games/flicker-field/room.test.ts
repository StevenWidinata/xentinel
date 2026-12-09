import { describe, expect, it } from 'vitest'
import { makeField, roomPoints } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  it('takes a whole-number total for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 2, seed: 9, value: 1234 }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 2, seed: 9, value: 12.5 }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 2, seed: 9, value: -3 }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 0, seed: 9, value: 3 }).success).toBe(false)
  })
  it('holds the biggest grid there is', () => {
    const field = makeField('deep', 1, { size: 5, flicker: 'all', time: 30 })
    expect(answerSchema.safeParse({ round: 1, seed: 1, value: field.total }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 1, value: 25 * 99 }).success).toBe(true)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, value: number | null, total: number, ms: number | null): Result => {
    const off = value === null ? null : Math.abs(value - total)
    return { name, value, off, points: roomPoints(value, total, ms ?? 60000, 60000), ms }
  }

  it('puts the closest first, the quicker among equals, then those with no total by name', () => {
    const order = ranked({
      a: r('Dewi', 1010, 1000, 5000),
      b: r('Ana', 1000, 1000, 40000),
      c: r('Budi', 1000, 1000, 20000),
      d: r('Eka', null, 1000, null),
      e: r('Cita', null, 1000, null),
      f: r('Fajar', 990, 1000, 3000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
  it('scores a quick exact total over a slow one, and never more than 13', () => {
    expect(r('a', 1000, 1000, 1000).points).toBe(13)
    expect(r('a', 1000, 1000, 59000).points).toBe(10)
    expect(r('a', 1015, 1000, 1000).points).toBe(7)
    expect(r('a', null, 1000, null).points).toBe(0)
  })
})
