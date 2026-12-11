import { describe, expect, it } from 'vitest'
import { BUILD_POINTS, SPEED_BONUS, emptyBuild, makeShape } from './logic'
import { LATE_MS, answerSchema, boardSchema, firstBoard, ranked, scoreBuild, type Result } from './room'

const shape = makeShape('mid', 21)
const ROUND = 60000

describe('what travels through a room', () => {
  it('takes a build, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: shape.heights }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: emptyBuild(shape) }).success).toBe(true)
  })
  it('throws out stacks taller than any grid allows, below the floor, not whole, or too many squares', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: [5] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: [-1] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: [1.5] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, build: Array(26).fill(0) }).success).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('scoring a build', () => {
  it('gives a right build 5, and up to 3 more the sooner it came', () => {
    expect(scoreBuild(shape, { build: shape.heights, ms: 0 }, ROUND, 'Ana')).toEqual({ name: 'Ana', right: true, views: 3, points: BUILD_POINTS + SPEED_BONUS, ms: 0 })
    expect(scoreBuild(shape, { build: shape.heights, ms: ROUND }, ROUND, 'Ana').points).toBe(BUILD_POINTS)
  })
  it('gives a wrong build nothing, but counts its matching views', () => {
    const flat = shape.heights.map((h) => (h ? 1 : 0))
    expect(scoreBuild(shape, { build: flat, ms: 5000 }, ROUND, 'Budi')).toEqual({ name: 'Budi', right: false, views: 1, points: 0, ms: 5000 })
  })
  it('counts nothing sent, a build that cannot be real, and one past the clock and the grace, as nothing', () => {
    const none = { name: 'Cita', right: false, views: 0, points: 0, ms: null }
    expect(scoreBuild(shape, undefined, ROUND, 'Cita')).toEqual(none)
    expect(scoreBuild(shape, { build: shape.heights.slice(1), ms: 100 }, ROUND, 'Cita')).toEqual(none)
    expect(scoreBuild(shape, { build: shape.heights.map(() => shape.maxH + 1), ms: 100 }, ROUND, 'Cita')).toEqual(none)
    expect(scoreBuild(shape, { build: shape.heights, ms: ROUND + LATE_MS + 1 }, ROUND, 'Cita')).toEqual(none)
    expect(scoreBuild(shape, { build: shape.heights, ms: ROUND + 1000 }, ROUND, 'Cita').right).toBe(true)
  })
})

describe('the ranking', () => {
  const r = (name: string, points: number, ms: number | null): Result => ({ name, right: points > 0, views: points > 0 ? 3 : 0, points, ms })

  it('puts the most points first, the quicker among equals, then those who sent nothing by name', () => {
    const order = ranked({
      a: r('Dewi', 6, 30000),
      b: r('Ana', 8, 9000),
      c: r('Budi', 8, 4000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
      f: r('Fajar', 0, 60000),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'a', 'f', 'e', 'd'])
  })
})
