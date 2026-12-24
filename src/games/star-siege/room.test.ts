import { describe, expect, it } from 'vitest'
import { answerSchema, boardSchema, close, firstBoard, goesOn, nextBoard, stuck, take, type Board } from './room'

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(12))
const all = [a, b, c]
const ten = { [a]: 10, [b]: 10, [c]: 10 }
const start = (): Board => ({ seed: 7, locked: [], change: {}, out: [], end: null })

describe('what travels through a room', () => {
  it('starts open and readable, and keeps the match on one seed', () => {
    const f = firstBoard()
    expect(boardSchema.safeParse(f).success).toBe(true)
    expect(f.end).toBeNull()
    const played = take(f, ten, a, true, all)!.board
    expect(nextBoard(played)).toEqual({ ...f })
  })
  it('takes one of four choices, nothing else', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 7, choice: 3 }).success).toBe(true)
    for (const choice of [4, -1, null, '1', 0.5]) expect(answerSchema.safeParse({ round: 1, seed: 7, choice }).success).toBe(false)
  })
})

describe('taking answers', () => {
  it('ends the puzzle with the first right one, and shows who gained and lost', () => {
    const r = take(start(), ten, b, true, all)!
    expect(r.scores).toEqual({ [a]: 9, [b]: 12, [c]: 9 })
    expect(r.board).toMatchObject({ change: { [a]: -1, [b]: 2, [c]: -1 }, end: { how: 'solved', winner: b, over: false } })
    expect(take(r.board, r.scores, a, true, all)).toBeNull()
  })
  it('adds up a miss and the raid after it, on a board that still travels', () => {
    const miss = take(start(), ten, a, false, all)!
    expect(miss.board).toMatchObject({ locked: [a], change: { [a]: -1 }, end: null })
    const raid = take(miss.board, miss.scores, b, true, all)!
    expect(raid.scores[a]).toBe(8)
    expect(raid.board.change[a]).toBe(-2)
    expect(boardSchema.safeParse(raid.board).success).toBe(true)
  })
  it('counts a second try, an outsider or someone out as nothing', () => {
    const miss = take(start(), ten, a, false, all)!
    expect(take(miss.board, miss.scores, a, true, all)).toBeNull()
    expect(take(start(), ten, d, true, all)).toBeNull()
    expect(take(start(), { ...ten, [c]: 0 }, c, true, all)).toBeNull()
  })
  it('ends unsolved once everyone here has missed, not waiting for someone gone', () => {
    const one = take(start(), ten, a, false, [a, b])!
    const two = take(one.board, one.scores, b, false, [a, b])!
    expect(two.board.end).toEqual({ how: 'missed', winner: null, over: false })
  })
  it('ends the match when a raid leaves only its winner', () => {
    const r = take(start(), { [a]: 5, [b]: 1, [c]: 1 }, a, true, all)!
    expect(r.board).toMatchObject({ out: [b, c], end: { over: true } })
    expect(r.scores).toEqual({ [a]: 7, [b]: 0, [c]: 0 })
  })
})

describe('moving on', () => {
  it('closes on the clock without moving a star, and only once', () => {
    const t = close(start(), ten, 'time')
    expect(t.end).toEqual({ how: 'time', winner: null, over: false })
    expect(close(t, ten, 'missed')).toBe(t)
  })
  it('notices when the only one left to answer has gone', () => {
    const miss = take(start(), ten, a, false, all)!
    expect(stuck(miss.board, miss.scores, all)).toBe(false)
    expect(stuck(miss.board, miss.scores, [a])).toBe(true)
    expect(stuck(start(), ten, [])).toBe(false)
  })
  it('goes on while puzzles are left and two or more here are in', () => {
    const t = close(start(), ten, 'time')
    expect(goesOn(t, ten, all, 3, 12)).toBe(true)
    expect(goesOn(t, ten, all, 12, 12)).toBe(false)
    expect(goesOn(t, ten, [a], 3, 12)).toBe(false)
    expect(goesOn(t, { ...ten, [b]: 0 }, [a, b], 3, 12)).toBe(false)
  })
})
