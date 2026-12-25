import { describe, expect, it } from 'vitest'
import { initialState, roomStateSchema, type RoomState } from '../../rooms/protocol'
import { JAM_MS, makeVault } from './logic'
import { advance, firstBoard, readBoard, stamp, takeCode, timeUp, type Board } from './room'

const [a, b, c, d, w] = ['a', 'b', 'c', 'd', 'w'].map((x) => x.repeat(12))
const board = { ...firstBoard(), seed: 7 }
const locks = makeVault('mid', 7, 4)
const ask = { round: 1, seed: 7 }
const start = (): RoomState => ({ ...initialState(a, 'vault-run', 'mid', 8, 2), phase: 'playing', round: 1, scores: { [a]: 0, [b]: 0, [c]: 0, [d]: 0 }, teams: { [a]: 0, [b]: 0, [c]: 1, [d]: 1 }, board })
const at = (left = 600000, jams: [number, number] = [0, 0]) => () => ({ left, jams })
/** The clocks exactly as the board has them */
const asIs = (x: Board) => ({ left: x.left ?? 900000, jams: [x.sides[0].jam, x.sides[1].jam] as [number, number] })
const say = (lock: number, code: number[]) => ({ ...ask, lock, code })
const wrong = (i: number) => locks[i].code.map((n) => (n + 1) % 10)
const openTo = (s: RoomState, who: string, n: number, clocks = at()) => locks.slice(0, n).reduce((x, l, i) => takeCode(x, who, 'X', say(i, l.code), locks, clocks), s)

describe('a room vault', () => {
  it('opens a lock for the whole team, 10 each, and not for the other', () => {
    const s = takeCode(start(), b, 'Budi', say(0, locks[0].code), locks, at())
    expect(s.scores).toEqual({ [a]: 10, [b]: 10, [c]: 0, [d]: 0 })
    expect(readBoard(s)!.sides.map((x) => x.opened)).toEqual([1, 0])
    expect(readBoard(s)!.sides[0].last).toEqual({ name: 'Budi', code: locks[0].code, ok: true })
    expect(roomStateSchema.safeParse(s).success).toBe(true)
  })
  it('jams one team only, and hears nothing from it until the jam is over', () => {
    let s = takeCode(start(), a, 'Ana', say(0, wrong(0)), locks, at())
    expect(readBoard(s)!.sides.map((x) => x.jam)).toEqual([JAM_MS, 0])
    expect(takeCode(s, b, 'Budi', say(0, locks[0].code), locks, asIs)).toBe(s)
    s = takeCode(s, c, 'Cita', say(0, locks[0].code), locks, asIs)
    expect(readBoard(s)!.sides.map((x) => [x.opened, x.jam])).toEqual([[0, JAM_MS], [1, 0]])
    s = takeCode(s, b, 'Budi', say(0, locks[0].code), locks, at(500000))
    expect(readBoard(s)!.sides[0]).toMatchObject({ opened: 1, jam: 0, tries: 2 })
  })
  it('ignores a code for a lock a teammate already opened, so it cannot jam the next', () => {
    const s = openTo(start(), a, 1)
    expect(takeCode(s, b, 'Budi', say(0, wrong(0)), locks, at())).toBe(s)
  })
  it('ignores watchers, other rounds and other vaults', () => {
    const s = start()
    expect(takeCode(s, w, 'W', say(0, locks[0].code), locks, at())).toBe(s)
    expect(takeCode({ ...s, teams: { ...s.teams, [w]: 0 } }, w, 'W', say(0, locks[0].code), locks, at()).scores).toEqual(s.scores)
    expect(takeCode(s, a, 'A', { ...say(0, locks[0].code), round: 2 }, locks, at())).toBe(s)
    expect(takeCode(s, a, 'A', { ...say(0, locks[0].code), seed: 8 }, locks, at())).toBe(s)
  })
  it('ends with the first team out, which always leads the round', () => {
    const s = openTo(openTo(start(), c, 3), a, 4, at(299999))
    expect(readBoard(s)!.reveal).toEqual({ how: 'door', team: 0 })
    expect(s.scores).toEqual({ [a]: 49, [b]: 49, [c]: 30, [d]: 30 })
    expect(takeCode(s, c, 'C', say(3, locks[3].code), locks, at())).toBe(s)
  })
  it('goes to the team with more locks when time runs out, or to nobody', () => {
    expect(readBoard(timeUp(openTo(start(), d, 2), ask))!.reveal).toEqual({ how: 'time', team: 1 })
    expect(readBoard(timeUp(start(), ask))!.reveal).toEqual({ how: 'time', team: null })
    const lone = { ...start(), scores: { [a]: 0, [b]: 0 }, teams: { [a]: 0, [b]: 0 } as const }
    expect(readBoard(timeUp(openTo(lone, a, 2), ask))!.reveal).toEqual({ how: 'time', team: null })
  })
  it('stamps the clocks for late phones', () => {
    const b1 = readBoard(stamp(start(), ask, at(1234.6, [0, 4000.2])))!
    expect([b1.stamp, b1.left, b1.sides[1].jam]).toEqual([1, 1235, 4000])
    const done = timeUp(start(), ask)
    expect(stamp(done, ask, at())).toBe(done)
  })
  it('moves on once, to a new vault and then the results', () => {
    const s = start()
    expect(advance(s, ask)).toBe(s)
    const two = advance(timeUp(s, ask), ask)
    expect(two.round).toBe(2)
    expect(readBoard(two)!.sides[0].opened).toBe(0)
    expect(advance(two, ask)).toBe(two)
    const ask2 = { round: 2, seed: readBoard(two)!.seed }
    expect(advance(timeUp(two, ask2), ask2).phase).toBe('results')
  })
})
