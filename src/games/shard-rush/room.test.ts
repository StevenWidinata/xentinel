import { describe, expect, it } from 'vitest'
import type { RoomState } from '../../rooms/protocol'
import { makeDeal, type Place } from './logic'
import { LATE_MS, answerSchema, boardSchema, firstBoard, firstFull, readBoard, settle, type Heard } from './room'

const deal = makeDeal('mid', 21)
const ROUND = 90000
const ana = 'anaanaanaana'
const budi = 'budibudibudi'
const players = { [ana]: 3, [budi]: 0 }
const full = (id: string, ms: number): Heard => ({ id, places: deal.solution, ms })
/** The same shards with the first moved onto another, or off the frame */
const broken = (id: string, ms: number): Heard => ({ id, places: deal.solution.map((p, i): Place => (i === 0 ? { ...deal.solution[1] } : p)), ms })
const state = (over: Partial<RoomState> = {}) => ({ round: 2, scores: players, board: { seed: 21, reveal: null }, ...over }) as RoomState

describe('what travels through a room', () => {
  it('takes six places, for a round and seed', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 21, places: deal.solution }).success).toBe(true)
  })
  it('throws out missing shards, other turns, and places off any frame', () => {
    const swap = (p: unknown) => ({ round: 1, seed: 21, places: [p, ...deal.solution.slice(1)] })
    expect(answerSchema.safeParse({ round: 1, seed: 21, places: deal.solution.slice(1) }).success).toBe(false)
    for (const p of [null, { turn: 4, r: 0, c: 0 }, { turn: 0, r: 6, c: 0 }, { turn: 0, r: 0, c: -1 }, { turn: 0, r: 0.5, c: 0 }]) expect(answerSchema.safeParse(swap(p)).success).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    expect(boardSchema.safeParse(firstBoard()).success).toBe(true)
    expect(firstBoard().reveal).toBeNull()
  })
})

describe('who was first', () => {
  it('is the first full frame to arrive', () => {
    expect(firstFull(deal, [full(budi, 9000), full(ana, 9100)], players, ROUND)?.id).toBe(budi)
  })
  it('passes over frames that are not full, late ones, and people only watching', () => {
    expect(firstFull(deal, [broken(budi, 5000), full(ana, 9000)], players, ROUND)?.id).toBe(ana)
    expect(firstFull(deal, [full('guestguestxx', 5000), full(ana, 9000)], players, ROUND)?.id).toBe(ana)
    expect(firstFull(deal, [full(ana, ROUND + LATE_MS + 1)], players, ROUND)).toBeNull()
    expect(firstFull(deal, [full(ana, ROUND + 1000)], players, ROUND)?.id).toBe(ana)
    expect(firstFull(deal, [], players, ROUND)).toBeNull()
  })
  it('still counts a real frame after a broken one from the same player', () => {
    expect(firstFull(deal, [broken(ana, 5000), full(ana, 9000)], players, ROUND)?.ms).toBe(9000)
  })
})

describe('ending a round', () => {
  it('gives the winner the points and nobody else', () => {
    const s = settle(state(), 21, 2, full(ana, 0), 'Ana', ROUND)
    expect(s.scores).toEqual({ [ana]: 11, [budi]: 0 })
    expect(readBoard(s)?.reveal?.winner).toMatchObject({ id: ana, name: 'Ana', points: 8, ms: 0 })
  })
  it('scores nobody when the clock wins', () => {
    const s = settle(state(), 21, 2, null, '', ROUND)
    expect(s.scores).toEqual(players)
    expect(readBoard(s)?.reveal).toEqual({ winner: null })
  })
  it('happens once: a second frame, another round or another seed changes nothing', () => {
    const s = settle(state(), 21, 2, full(ana, 0), 'Ana', ROUND)
    expect(settle(s, 21, 2, full(budi, 10), 'Budi', ROUND)).toBe(s)
    const fresh = state()
    expect(settle(fresh, 21, 1, full(budi, 10), 'Budi', ROUND)).toBe(fresh)
    expect(settle(fresh, 22, 2, full(budi, 10), 'Budi', ROUND)).toBe(fresh)
  })
})
