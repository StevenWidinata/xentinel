import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  COLOURS,
  CUTS,
  DEFAULT_OPTIONS,
  LEVELS,
  MAX_GEMS,
  MAX_SIZE,
  QUESTION_MS,
  QUESTION_KINDS,
  answerType,
  best,
  checkPlacement,
  emptyPlacement,
  isRight,
  isRoundChoice,
  makeRound,
  questionPoints,
  readGlintOptions,
  validAnswer,
  validPlacement,
  writeGlintOptions,
  type Round,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 3) >>> 0)

describe('dealing a round', () => {
  it('is kinder the shallower it goes: a smaller grid, fewer gems, and more time to look', () => {
    expect(DEPTHS.map((d) => [LEVELS[d].size, LEVELS[d].gems, LEVELS[d].lookMs])).toEqual([
      [5, 4, 10000],
      [6, 5, 12000],
      [7, 7, 14000],
    ])
    expect(QUESTION_MS).toBe(15000)
    expect(Math.max(...DEPTHS.map((d) => LEVELS[d].size))).toBe(MAX_SIZE)
    expect(Math.max(...DEPTHS.map((d) => LEVELS[d].gems))).toBe(MAX_GEMS)
  })

  it('is the same for the same seed, depth and question count, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 20)) expect(makeRound(depth, s, 5)).toEqual(makeRound(depth, s, 5))
  })

  it('lays the depth’s gems on the depth’s grid, each in its own square, numbered 1 to 9', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const r = makeRound(depth, s)
        const { size, gems, lookMs } = LEVELS[depth]
        expect([r.size, r.gems.length, r.lookMs]).toEqual([size, gems, lookMs])
        expect(new Set(r.gems.map((g) => g.cell)).size).toBe(gems)
        for (const g of r.gems) {
          expect(g.cell).toBeGreaterThanOrEqual(0)
          expect(g.cell).toBeLessThan(size * size)
          expect(g.number).toBeGreaterThanOrEqual(1)
          expect(g.number).toBeLessThanOrEqual(9)
        }
      }
  })

  it('never deals two gems that look alike, and goes round every colour before one comes back', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const gems = makeRound(depth, s).gems
        expect(new Set(gems.map((g) => `${g.colour} ${g.cut}`)).size).toBe(gems.length)
        expect(new Set(gems.map((g) => g.colour)).size).toBe(Math.min(gems.length, COLOURS.length))
        for (const g of gems) {
          expect(COLOURS).toContain(g.colour)
          expect(CUTS).toContain(g.cut)
        }
      }
  })

  it('asks the number of questions chosen, never the same one twice, mixing kinds', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS)
        for (const n of [3, 5]) {
          const qs = makeRound(depth, s, n).questions
          expect(qs).toHaveLength(n)
          expect(new Set(qs.map((q) => JSON.stringify(q))).size).toBe(n)
          expect(new Set(qs.map((q) => q.kind)).size).toBeGreaterThanOrEqual(Math.min(n, 3))
        }
    const seen = new Set(SEEDS.flatMap((s) => makeRound('mid', s, 5).questions.map((q) => q.kind)))
    expect([...seen].sort()).toEqual([...QUESTION_KINDS].sort())
  })

  it('works out every answer from the real layout', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const r = makeRound(depth, s, 5)
        for (const q of r.questions) {
          if (q.kind === 'sum') {
            const on = r.gems.filter((g) => (q.line === 'row' ? Math.floor(g.cell / r.size) : g.cell % r.size) === q.index)
            expect(on.length).toBeGreaterThanOrEqual(2)
            expect(q.answer).toBe(on.reduce((a, g) => a + g.number, 0))
          } else if (q.kind === 'at') {
            expect(q.answer).toBe(r.gems.find((g) => g.cell === q.cell)!.number)
          } else if (q.kind === 'where') {
            expect(q.answer).toBe(r.gems[q.gem].cell)
          } else if (q.kind === 'most') {
            expect(q.choices).toHaveLength(4)
            expect(q.choices).toContain(q.answer)
            const nums = q.choices.map((i) => r.gems[i].number)
            const target = q.which === 'big' ? Math.max(...nums) : Math.min(...nums)
            expect(r.gems[q.answer].number).toBe(target)
            // The answer is the only gem with that number among the choices
            expect(nums.filter((x) => x === target)).toHaveLength(1)
          } else {
            const count = r.gems.filter((g) => g.number > q.over).length
            expect(q.answer).toBe(count)
            expect(count).toBeGreaterThan(0)
            expect(count).toBeLessThan(r.gems.length)
          }
        }
      }
  })

  it('answers each kind of question in its own way', () => {
    expect(answerType({ kind: 'where', gem: 0, answer: 3 })).toBe('cell')
    expect(answerType({ kind: 'most', which: 'big', choices: [0, 1, 2, 3], answer: 1 })).toBe('gem')
    expect(answerType({ kind: 'sum', line: 'row', index: 0, answer: 9 })).toBe('number')
    expect(answerType({ kind: 'at', cell: 4, answer: 2 })).toBe('number')
    expect(answerType({ kind: 'count', over: 4, answer: 2 })).toBe('number')
  })
})

describe('checking', () => {
  const round: Round = {
    size: 6,
    lookMs: 8000,
    gems: [
      { colour: 'red', cut: 'diamond', number: 7, cell: 0 },
      { colour: 'blue', cut: 'round', number: 3, cell: 8 },
      { colour: 'gold', cut: 'square', number: 5, cell: 20 },
    ],
    questions: [
      { kind: 'at', cell: 8, answer: 3 },
      { kind: 'where', gem: 2, answer: 20 },
    ],
  }

  it('scores 2 a gem in its square and 1 a right number, the number even when the square is wrong', () => {
    const c = checkPlacement(round, [
      { cell: 0, number: 7 },
      { cell: 9, number: 3 },
      { cell: 20, number: 4 },
    ])
    expect(c.gems).toEqual([
      { square: true, number: true },
      { square: false, number: true },
      { square: true, number: false },
    ])
    expect([c.squares, c.numbers, c.points]).toEqual([2, 2, 2 * 2 + 2])
  })

  it('scores nothing for gems left in the tray', () => {
    expect(checkPlacement(round, emptyPlacement(round)).points).toBe(0)
  })

  it('knows the most a round can give', () => {
    const all = checkPlacement(round, round.gems.map((g) => ({ cell: g.cell, number: g.number })))
    expect(all.points + round.questions.length * 2).toBe(best(round))
  })

  it('checks answers against the real layout, no answer is wrong', () => {
    expect(isRight(round.questions[0], 3)).toBe(true)
    expect(isRight(round.questions[0], 4)).toBe(false)
    expect(isRight(round.questions[1], null)).toBe(false)
  })

  it('gives a right answer 2, and in a room up to 1 more for speed', () => {
    expect(questionPoints(true, 0)).toBe(3)
    expect(questionPoints(true, 6000)).toBe(3)
    expect(questionPoints(true, 12000)).toBe(2)
    expect(questionPoints(false, 0)).toBe(0)
  })

  it('checks a placement from a room: one entry a gem, squares on the grid and not shared, numbers 1 to 9', () => {
    expect(validPlacement(round, emptyPlacement(round))).toBe(true)
    expect(validPlacement(round, [{ cell: 0, number: 7 }, { cell: 35, number: 9 }, { cell: null, number: 1 }])).toBe(true)
    expect(validPlacement(round, [{ cell: 0, number: 7 }])).toBe(false)
    expect(validPlacement(round, [{ cell: 0, number: 7 }, { cell: 0, number: 3 }, { cell: null, number: null }])).toBe(false)
    expect(validPlacement(round, [{ cell: 36, number: 7 }, { cell: null, number: null }, { cell: null, number: null }])).toBe(false)
    expect(validPlacement(round, [{ cell: 1, number: 0 }, { cell: null, number: null }, { cell: null, number: null }])).toBe(false)
    expect(validPlacement(round, [{ cell: 1, number: 10 }, { cell: null, number: null }, { cell: null, number: null }])).toBe(false)
  })

  it('checks an answer from a room fits its question', () => {
    const most = { kind: 'most' as const, which: 'big' as const, choices: [0, 2], answer: 0 }
    expect(validAnswer(round, round.questions[1], 35)).toBe(true)
    expect(validAnswer(round, round.questions[1], 36)).toBe(false)
    expect(validAnswer(round, most, 2)).toBe(true)
    expect(validAnswer(round, most, 1)).toBe(false)
    expect(validAnswer(round, round.questions[0], 12)).toBe(true)
    expect(validAnswer(round, round.questions[0], -1)).toBe(false)
    expect(validAnswer(round, round.questions[0], 2.5)).toBe(false)
    expect(validAnswer(round, round.questions[0], null)).toBe(true)
  })
})

describe('options', () => {
  it('defaults to 60 seconds to place and 3 questions', () => {
    expect(DEFAULT_OPTIONS).toEqual({ time: 60, questions: 3 })
    expect(readGlintOptions(undefined)).toEqual(DEFAULT_OPTIONS)
  })
  it('reads its own choices back and drops anything else', () => {
    expect(readGlintOptions(writeGlintOptions({ time: 90, questions: 5 }))).toEqual({ time: 90, questions: 5 })
    expect(readGlintOptions({ time: '50', questions: '4' })).toEqual(DEFAULT_OPTIONS)
  })
  it('offers 3, 5 or 8 rounds', () => {
    expect([3, 5, 8].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(10)).toBe(false)
  })
})
