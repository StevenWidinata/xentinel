import { describe, expect, it } from 'vitest'
import { initialState, roomStateSchema, type RoomState } from '../../rooms/protocol'
import { advance, answerSchema, askSchema, boardSchema, firstBoard, readBoard, takeAgain, takeAnswer, takeBuzz, timeOut, timeUp, type Board } from './room'

const [ANA, BUDI, CAL] = ['anaaaaaaaaaa', 'budiiiiiiiii', 'callllllllll']
const all = [ANA, BUDI, CAL]
const ask = { round: 3, seed: 12345 }
const WINDOW = 15000

const room = (board: Partial<Board> = {}, more: Partial<RoomState> = {}): RoomState => ({
  ...initialState(ANA, 'echo-count', 'mid', 8, 5),
  phase: 'playing',
  round: 3,
  scores: { [ANA]: 4, [BUDI]: 0, [CAL]: 0 },
  board: { ...firstBoard(), seed: ask.seed, ...board },
  ...more,
})
const buzz = (s: RoomState, who: string, from = 2, ms = 0) => takeBuzz(s, who, ask, { from, ms }, all)
const answer = (s: RoomState, who: string, right: boolean, present = all) => takeAnswer(s, who, 'Name', ask, right, WINDOW, present)
const board = (s: RoomState) => readBoard(s)!

describe('what travels through a room', () => {
  it('fits a room at every stage', () => {
    for (const s of [room(), buzz(room(), BUDI), answer(buzz(room(), BUDI), BUDI, true), answer(buzz(room(), BUDI), BUDI, false), takeAgain(room(), CAL, ask, all)]) {
      expect(boardSchema.safeParse(s.board).success).toBe(true)
      expect(roomStateSchema.safeParse(s).success).toBe(true)
    }
  })
  it('throws out what does not fit', () => {
    expect(askSchema.safeParse({ round: 0, seed: 1 }).success).toBe(false)
    for (const value of ['4', 1.5, null, 1e9]) expect(answerSchema.safeParse({ ...ask, value }).success).toBe(false)
  })
})

describe('the buzzer race', () => {
  it('goes to the first buzz, noting where the reading stopped', () => {
    const s = buzz(room(), BUDI, 3, 0)
    expect(s.buzzed).toBe(BUDI)
    expect(board(s).from).toBe(3)
    expect(buzz(s, CAL)).toBe(s)
  })
  it('ignores a buzz from someone out, gone, only watching, or for another question', () => {
    for (const s of [room({}, { lockedOut: [BUDI] }), room({ reveal: { how: 'time' } }), room({}, { phase: 'results' })]) expect(buzz(s, BUDI)).toBe(s)
    const s = room()
    expect(takeBuzz(s, BUDI, ask, { from: 0, ms: 0 }, [ANA])).toBe(s)
    expect(buzz(s, 'watcherwatch')).toBe(s)
    for (const other of [{ ...ask, round: 2 }, { ...ask, seed: 1 }]) expect(takeBuzz(s, BUDI, other, { from: 0, ms: 0 }, all)).toBe(s)
  })
  it('pays as solo does: 5, up to 3 for speed, 1 off per repeat of their own', () => {
    expect(answer(buzz(room(), ANA), ANA, true).scores[ANA]).toBe(12)
    expect(answer(buzz(room(), BUDI, 5, WINDOW), BUDI, true).scores[BUDI]).toBe(5)
    const again = takeAgain(takeAgain(room(), BUDI, ask, all), BUDI, ask, all)
    expect(answer(buzz(again, BUDI), BUDI, true).scores[BUDI]).toBe(6)
    expect(answer(buzz(again, CAL), CAL, true).scores[CAL]).toBe(8)
  })
  it('locks out a wrong answer at no cost, and lets the rest go on from the cut step', () => {
    const s = answer(buzz(room(), ANA, 3), ANA, false)
    expect(s.scores[ANA]).toBe(4)
    expect([s.buzzed, s.lockedOut, board(s).reveal, board(s).from]).toEqual([null, [ANA], null, 3])
    expect(buzz(s, ANA)).toBe(s)
    expect(buzz(s, CAL, 1).buzzed).toBe(CAL)
    // A phone that is behind never sends the reading backwards
    expect(board(buzz(s, CAL, 1)).from).toBe(3)
    expect(takeAgain(s, ANA, ask, all)).toBe(s)
  })
  it('hears only whoever holds the buzzer', () => {
    const s = buzz(room(), BUDI)
    expect(answer(s, CAL, true)).toBe(s)
    expect(timeOut(s, CAL, 'Cal', ask, all)).toBe(s)
    expect(timeUp(s, ask)).toBe(s)
    expect(board(timeOut(s, BUDI, 'Budi', ask, all)).tries).toEqual([{ id: BUDI, name: 'Budi', late: true, points: 0 }])
  })
  it('ends when everyone still here is out, or the clock is', () => {
    let s = answer(buzz(room(), ANA), ANA, false)
    s = answer(buzz(s, BUDI), BUDI, false, [ANA, BUDI])
    expect(board(s).reveal).toEqual({ how: 'nobody' })
    expect(board(timeUp(room(), ask)).reveal).toEqual({ how: 'time' })
  })
  it('deals the next question fresh, and stops after the last', () => {
    const shown = answer(buzz(room(), ANA), ANA, false)
    expect(advance(shown, ask)).toBe(shown)
    const next = advance(timeUp(shown, ask), ask)
    expect([next.round, next.lockedOut, board(next).from, board(next).tries]).toEqual([4, [], 0, []])
    expect(advance(next, ask)).toBe(next)
    expect(advance({ ...timeUp(room(), ask), rounds: 3 }, ask).phase).toBe('results')
  })
})
