import { describe, expect, it } from 'vitest'
import { DEFAULT_ROUNDS, START_STARS, allLocked, isOver, isRoundChoice, kindAt, puzzleAt, standing, startSiege, takeAnswer, type Siege } from './logic'
import { PUZZLE_KINDS } from './puzzles'

const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761 + 9) >>> 0)

describe("a match's puzzles", () => {
  it('bring all six kinds round before one repeats, never the same twice running', () => {
    for (const seed of SEEDS) {
      const kinds = Array.from({ length: 18 }, (_, i) => kindAt(seed, i))
      for (let i = 0; i < 18; i += 6) expect(new Set(kinds.slice(i, i + 6)).size).toBe(PUZZLE_KINDS.length)
      expect(kinds.every((k, i) => k !== kinds[i - 1])).toBe(true)
    }
  })
  it('are the same on every phone, and never repeat in a match', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const match = Array.from({ length: 16 }, (_, i) => JSON.stringify(puzzleAt('mid', seed, i)))
      expect(new Set(match).size).toBe(16)
      expect(JSON.stringify(puzzleAt('mid', seed, 5))).toBe(match[5])
    }
  })
  it('number 8, 12 or 16', () => {
    expect([1, 8, 10, 12, 16, 20].filter(isRoundChoice)).toEqual([8, 12, 16])
    expect(isRoundChoice(DEFAULT_ROUNDS)).toBe(true)
  })
})

describe('stars', () => {
  const s = (stars: Record<string, number>, locked: string[] = []): Siege => ({ stars, locked })

  it('start at ten each', () => {
    expect(startSiege(['a', 'b', 'c'])).toEqual({ stars: { a: START_STARS, b: START_STARS, c: START_STARS }, locked: [] })
  })
  it('go from every rival to the first right answer, and end the puzzle', () => {
    expect(takeAnswer(startSiege(['a', 'b', 'c']), 'b', true)).toEqual({ siege: s({ a: 9, b: 12, c: 9 }), change: 2, out: [], done: true })
  })
  it('are not taken from someone already out', () => {
    expect(takeAnswer(s({ a: 4, b: 0, c: 4 }), 'a', true)).toMatchObject({ siege: { stars: { a: 5, b: 0, c: 3 } }, change: 1 })
  })
  it('put out everyone who loses their last one', () => {
    const t = takeAnswer(s({ a: 4, b: 1, c: 1, d: 2 }), 'a', true)!
    expect(t.out).toEqual(['b', 'c'])
    expect(standing(t.siege)).toEqual(['a', 'd'])
    expect(isOver(t.siege)).toBe(false)
  })
  it('cost one for a wrong answer, which goes to nobody and locks its player out', () => {
    const t = takeAnswer(startSiege(['a', 'b', 'c']), 'a', false)!
    expect(t).toEqual({ siege: s({ a: 9, b: 10, c: 10 }, ['a']), change: -1, out: [], done: false })
    expect(takeAnswer(t.siege, 'a', true)).toBeNull()
    expect(takeAnswer({ ...t.siege, locked: [] }, 'a', true)).not.toBeNull()
  })
  it('still go from someone locked out to whoever solves it', () => {
    expect(takeAnswer(s({ a: 9, b: 10, c: 10 }, ['a']), 'b', true)!.siege.stars).toEqual({ a: 8, b: 12, c: 9 })
  })
  it('end the puzzle once everyone still in has missed it', () => {
    expect(takeAnswer(s({ a: 5, b: 5, c: 0 }, ['a']), 'b', false)).toMatchObject({ done: true, siege: { stars: { a: 5, b: 4, c: 0 } } })
  })
  it('can be lost to the last by a wrong answer, which may end the match but always leaves someone in', () => {
    const t = takeAnswer(s({ a: 1, b: 1 }), 'a', false)!
    expect(t).toMatchObject({ out: ['a'], done: true })
    expect(standing(t.siege)).toEqual(['b'])
    expect(isOver(t.siege)).toBe(true)
  })
  it('never move for someone out or unknown', () => {
    for (const id of ['c', 'x']) for (const right of [true, false]) expect(takeAnswer(s({ a: 5, b: 5, c: 0 }), id, right)).toBeNull()
  })
  it('never keep a puzzle open for someone who is not here, who can still be raided', () => {
    expect(allLocked(s({ a: 5, b: 5, c: 5 }, ['a']), ['a', 'b'])).toBe(false)
    expect(takeAnswer(s({ a: 5, b: 5, c: 5 }, ['a']), 'b', false, ['a', 'b'])!.done).toBe(true)
    expect(takeAnswer(s({ a: 5, b: 5, c: 5 }), 'a', true, ['a', 'b'])!.siege.stars.c).toBe(4)
  })
})
