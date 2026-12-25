import { describe, expect, it } from 'vitest'
import { initialState, roomStateSchema, type RoomState } from '../../rooms/protocol'
import { movesOf, type Piece } from './board'
import { MAX_QUESTIONS } from './logic'
import { advance, answerSchema, boardSchema, firstBoard, moveSchema, nextQuestion, readBoard, sideOf, takeAnswer, takeMove, timeUp, walkover, type Board } from './room'

const [ANA, BUDI, CAL] = ['anaaaaaaaaaa', 'budiiiiiiiii', 'callllllllll']
const ask = { round: 1, seed: 77, i: 0 }
const room = (board: Partial<Board> = {}, more: Partial<RoomState> = {}): RoomState => ({
  ...initialState(BUDI, 'floe-gambit', 'mid', 2, 3),
  phase: 'playing',
  round: 1,
  scores: { [BUDI]: 2, [ANA]: 0 },
  board: { ...firstBoard(), seed: ask.seed, ...board },
  ...more,
})
const board = (s: RoomState) => readBoard(s)!
const leader = (side: 0 | 1): Piece => ({ side, rank: 'leader' })
const floes = (at: Record<number, Piece>) => Array.from({ length: 28 }, (_, i) => at[i] ?? null)

describe('floe gambit in a room', () => {
  it('fits a room, and drops anything malformed', () => {
    expect(roomStateSchema.safeParse(room()).success).toBe(true)
    expect(boardSchema.safeParse({ ...board(room()), floes: [] }).success).toBe(false)
    expect(readBoard(room({ i: 99 }))).toBeNull()
    expect(answerSchema.safeParse({ ...ask, choice: 4 }).success).toBe(false)
    expect(moveSchema.safeParse({ ...ask, from: 0, to: 28 }).success).toBe(false)
  })
  it('seats both phones the same way, whatever order the scores came in', () => {
    expect([sideOf(room(), ANA), sideOf(room(), BUDI), sideOf(room(), CAL)]).toEqual([0, 1, null])
  })
  it('gives the move to the first right answer to arrive, and only to them', () => {
    const s = takeAnswer(room(), BUDI, ask, true)
    expect([board(s).phase, board(s).who]).toEqual(['move', 1])
    expect(takeAnswer(s, ANA, ask, true)).toBe(s)
    const mine = movesOf(board(s).floes, 1)[0]
    expect(takeMove(s, ANA, ask, movesOf(board(s).floes, 0)[0])).toBe(s)
    expect(takeMove(s, ANA, ask, mine)).toBe(s)
    expect(takeMove(s, BUDI, ask, { from: 27, to: 0 })).toBe(s)
    const after = takeMove(s, BUDI, ask, mine)
    expect([board(after).phase, board(after).how, board(after).last]).toEqual(['between', 'moved', mine])
    expect(boardSchema.safeParse(after.board).success).toBe(true)
  })
  it('sits out a wrong answer, once, and settles when both are wrong', () => {
    const s = takeAnswer(room(), ANA, ask, false)
    expect([board(s).phase, board(s).out]).toEqual(['ask', [0]])
    expect(takeAnswer(s, ANA, ask, true)).toBe(s)
    expect(board(takeAnswer(s, BUDI, ask, true)).who).toBe(1)
    expect(board(takeAnswer(s, BUDI, ask, false))).toMatchObject({ phase: 'between', how: 'nobody', who: null })
  })
  it('ignores watchers, and anything for another question, duel or phase', () => {
    const s = room()
    expect(takeAnswer(s, CAL, ask, true)).toBe(s)
    for (const wrong of [{ i: 1 }, { seed: 1 }, { round: 2 }]) expect(takeAnswer(s, ANA, { ...ask, ...wrong }, true)).toBe(s)
    expect(timeUp(s, ask, 'move')).toBe(s)
    expect(nextQuestion(s, ask)).toBe(s)
    expect(advance(s, ask.seed)).toBe(s)
  })
  it('runs out of time, and asks afresh', () => {
    const s = timeUp(takeAnswer(room(), ANA, ask, false), ask, 'ask')
    expect(board(s).how).toBe('time')
    expect(board(nextQuestion(s, ask))).toMatchObject({ i: 1, phase: 'ask', out: [], who: null, how: null })
    const late = timeUp(takeAnswer(room(), ANA, ask, true), ask, 'move')
    expect(board(late)).toMatchObject({ phase: 'between', how: 'late', who: 0, last: null })
  })
  it('ends with a leader taken or home, for the winner’s points only', () => {
    const taken = takeMove(takeAnswer(room({ floes: floes({ 9: leader(0), 13: leader(1) }) }), BUDI, ask, true), BUDI, ask, { from: 13, to: 9 })
    expect(board(taken).end).toEqual({ winner: 1, how: 'taken', points: 11 })
    expect(taken.scores).toEqual({ [ANA]: 0, [BUDI]: 13 })
    const edge = takeMove(takeAnswer(room({ floes: floes({ 20: leader(0), 13: leader(1) }) }), ANA, ask, true), ANA, ask, { from: 20, to: 24 })
    expect(board(edge).end).toEqual({ winner: 0, how: 'edge', points: 11 })
  })
  it('counts penguins after the last question, and pays both when level', () => {
    const i = MAX_QUESTIONS - 1
    const s = nextQuestion(room({ i, phase: 'between' }), { ...ask, i })
    expect(board(s).end).toEqual({ winner: null, how: 'count', points: 4 })
    expect(s.scores).toEqual({ [ANA]: 4, [BUDI]: 6 })
  })
  it('goes to whoever stayed, and ends the match there', () => {
    const s = room()
    expect(walkover(s, ask.seed, [ANA, BUDI, CAL])).toBe(s)
    const won = walkover(s, ask.seed, [ANA, CAL])
    expect(board(won).end).toEqual({ winner: 0, how: 'left', points: 14 })
    expect(won.scores).toEqual({ [ANA]: 14, [BUDI]: 2 })
    expect(advance(won, ask.seed).phase).toBe('results')
    const none = walkover(s, ask.seed, [CAL])
    expect(board(none).end).toEqual({ winner: null, how: 'left', points: 0 })
    expect(none.scores).toEqual(s.scores)
  })
  it('moves on to a fresh duel, then to the results', () => {
    const over = room({ phase: 'over', end: { winner: 0, how: 'edge', points: 12 } })
    const next = advance(over, ask.seed)
    expect([next.round, board(next).i, board(next).phase]).toEqual([2, 0, 'ask'])
    expect(advance(next, ask.seed)).toBe(next)
    expect(advance({ ...over, round: 3 }, ask.seed).phase).toBe('results')
  })
})
