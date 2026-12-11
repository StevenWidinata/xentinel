import { describe, expect, it } from 'vitest'
import { makeSky, validRun } from './logic'
import { answerSchema, boardSchema, firstBoard, ranked, type Result } from './room'

describe('what travels through a room', () => {
  const sky = makeSky('deep', 7)
  const longest = sky.constellations.reduce((a, c, i) => (c.order.length > sky.constellations[a].order.length ? i : a), 0)
  const order = sky.constellations[longest].order.map((l) => l.star)

  it('takes a pick and its taps, or no pick at all, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: longest, taps: order }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: null, taps: [] }).success).toBe(true)
  })
  it('throws out picks and stars that cannot exist, and runs longer than any order and its slip', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: 4, taps: [] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: 0, taps: [8] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: 0, taps: [-1] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 7, picked: 0, taps: Array(13).fill(0) }).success).toBe(false)
  })
  it('leaves the sky-level check to the host', () => {
    expect(validRun(sky, longest, order)).toBe(true)
    expect(validRun(sky, longest, order.slice(0, 3))).toBe(true)
    expect(validRun(sky, null, [])).toBe(true)
    // A tap with no pick, a star the constellation lacks, taps after a slip, and taps past the whole order
    expect(validRun(sky, null, [0])).toBe(false)
    expect(validRun(sky, longest, [sky.constellations[longest].stars.length])).toBe(false)
    const slip = order[0] === 0 ? 1 : 0
    expect(validRun(sky, longest, [slip])).toBe(true)
    expect(validRun(sky, longest, [slip, order[1]])).toBe(false)
    expect(validRun(sky, longest, [...order, order[0]])).toBe(false)
    expect(validRun(sky, 9, [])).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('the ranking', () => {
  const r = (name: string, points: number, ms: number | null): Result => ({ name, picked: ms === null ? null : 0, right: points, whole: false, points, ms })

  it('puts the most points first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 5, 10000),
      b: r('Ana', 16, 9000),
      c: r('Budi', 16, 4000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 5, 8000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'f', 'a', 'e', 'd'])
  })
})
