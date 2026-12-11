import { describe, expect, it } from 'vitest'
import { makeField, validFilled } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  const field = makeField('deep', 5)

  it('takes the filled cells, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: field.cells }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: [] }).success).toBe(true)
  })
  it('throws out cells off the grid, things that are not cells, and more cells than the grid has', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: [144] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: [-1] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: ['3'] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 5, filled: Array(145).fill(0) }).success).toBe(false)
  })
  it('leaves repeats to the host: a well-formed grid that names a cell twice still fails its check', () => {
    const parsed = answerSchema.parse({ round: 1, seed: 5, filled: [3, 3] })
    expect(validFilled(parsed.filled)).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, points: number, ms: number | null): Result => ({ name, exact: points, near: 0, wrong: 0, perfect: false, points, ms })

  it('puts the most points first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 5, 10000),
      b: r('Ana', 33, 9000),
      c: r('Budi', 33, 4000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 5, 8000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
})
