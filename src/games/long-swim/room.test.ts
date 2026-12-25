import { describe, expect, it } from 'vitest'
import { initialState, roomStateSchema, type RoomState } from '../../rooms/protocol'
import { begin, boardSchema, checkpoint, finish, firstBoard, inWater, isDone, lanesFor, mineFrom, pace, pick, readBoard, readMine, reportOf, reportSchema, standings, takeReports, type Report } from './room'
import { KINDS, QUESTIONS, questionAt } from './questions'

const SEED = 77
const LEG = 60000
const id = (n: number) => `player${String(n).padStart(6, '0')}`
const answerAt = (i: number) => questionAt('mid', SEED, i, KINDS).answer
const board = (s: RoomState) => readBoard(s)!
const who = (s: RoomState, n: number) => board(s).swimmers.find((x) => x.id === id(n))!
const everyone = (n: number) => Array.from({ length: n }, (_, i) => id(i))

const room = (n: number): RoomState =>
  begin(
    { ...initialState(id(0), 'long-swim', 'mid', 30, 1), phase: 'playing', round: 1, options: { kinds: 'spvl', leg: '1' }, scores: Object.fromEntries(everyone(n).map((x) => [x, 0])), board: { ...firstBoard(), seed: SEED } },
    SEED,
    (x) => `Name ${x.slice(-2)}`,
  )
/** `right` right answers in a row from where the player is */
const batch = (s: RoomState, n: number, right: number, at = 1000): Report => {
  const from = who(s, n).i
  return { seed: SEED, from, picks: Array.from({ length: right }, (_, k) => answerAt(from + k)).join(''), at }
}
const send = (s: RoomState, reports: Record<number, Report>, clock = 5000) => takeReports(s, SEED, new Map(Object.entries(reports).map(([n, r]) => [id(Number(n)), r])), answerAt, clock)

describe('the long swim in a room', () => {
  it('fits a full room, and drops anything malformed', () => {
    const s = room(30)
    expect(roomStateSchema.safeParse(s).success).toBe(true)
    expect(board(s).swimmers).toHaveLength(30)
    expect(JSON.stringify(s).length).toBeLessThan(6000)
    expect(boardSchema.safeParse({ ...board(s), passed: 7 }).success).toBe(false)
    expect(reportSchema.safeParse({ seed: 1, from: 0, picks: '014', at: 0 }).success).toBe(false)
    expect(begin(s, SEED, () => 'x')).toBe(s)
  })
  it('marks the picks itself, and keeps the score', () => {
    const r = batch(room(3), 1, 3)
    const wrong = { ...r, picks: r.picks + ((answerAt(3) + 1) % 3) }
    const s = send(room(3), { 1: wrong })
    expect(who(s, 1)).toMatchObject({ i: 4, right: 3, at: 1000 })
    expect(s.scores[id(1)]).toBe(3)
  })
  it('counts a batch once however often it is sent, and takes the new part of a longer one', () => {
    const r = batch(room(3), 1, 3)
    const once = send(room(3), { 1: r })
    expect(who(send(once, { 1: r }), 1)).toEqual(who(once, 1))
    const longer = { ...r, picks: r.picks + answerAt(3), at: 2000 }
    expect(who(send(once, { 1: longer }), 1)).toMatchObject({ i: 4, right: 4, at: 2000 })
    expect(who(send(once, { 1: { ...r, from: 9 } }), 1)).toEqual(who(once, 1))
    expect(who(send(once, { 1: { ...longer, seed: 5 } }), 1)).toEqual(who(once, 1))
  })
  it('never lets a claimed time run ahead of the clock or back', () => {
    const s = send(room(3), { 1: batch(room(3), 1, 1, 9e7) })
    expect(who(s, 1).at).toBe(5000)
    expect(who(send(s, { 1: batch(s, 1, 1, 0) }, 8000), 1).at).toBe(5000)
  })
  it('stops at the last question', () => {
    const s = room(2)
    const near = { ...s, board: { ...board(s), swimmers: board(s).swimmers.map((x) => ({ ...x, i: QUESTIONS - 1 })) } }
    expect(who(send(near, { 1: { seed: SEED, from: QUESTIONS - 1, picks: '000', at: 0 } }), 1).i).toBe(QUESTIONS)
  })
  it('waits for the last batches, then puts out last place', () => {
    const s = send(room(3), { 0: batch(room(3), 0, 5), 1: batch(room(3), 1, 2), 2: batch(room(3), 2, 4) })
    expect(checkpoint(s, SEED, LEG + 2000, everyone(3), 2500)).toBe(s)
    const next = checkpoint(s, SEED, LEG + 2500, everyone(3), 2500)
    expect([board(next).passed, who(next, 1).out, inWater(board(next)).length]).toEqual([1, 1, 2])
    expect(checkpoint(next, SEED, LEG + 2500, everyone(3), 2500)).toBe(next)
    // Their late batch changes nothing
    expect(who(send(next, { 1: batch(next, 1, 9) }), 1).right).toBe(2)
    const last = checkpoint(next, SEED, 2 * LEG + 2500, everyone(3), 2500)
    expect([isDone(board(last)), standings(board(last).swimmers).map((x) => x.id)]).toEqual([true, [id(0), id(2), id(1)]])
    expect(finish(last, SEED).phase).toBe('results')
  })
  it('puts out whoever is not here first, even when leading', () => {
    const s = send(room(4), { 3: batch(room(4), 3, 9), 0: batch(room(4), 0, 1) })
    const next = checkpoint(s, SEED, LEG + 9000, [id(0), id(1), id(2)], 0)
    expect(inWater(board(next)).map((x) => x.id)).toEqual([id(0), id(1), id(2)])
    // Nobody but one left: the swim is over there and then
    expect(isDone(board(checkpoint(s, SEED, LEG + 9000, [id(2)], 0)))).toBe(true)
    expect(standings(board(checkpoint(s, SEED, LEG + 9000, [id(2)], 0)).swimmers)[0].id).toBe(id(2))
  })
  it('someone leaves at every checkpoint, down to one, for every size of room', () => {
    for (let n = 2; n <= 30; n++)
      for (const dropout of [0, 1, Math.floor(n / 2)]) {
        let s = room(n)
        const here = everyone(n).slice(dropout)
        for (let k = 1; !isDone(board(s)); k++) {
          const before = inWater(board(s)).length
          s = checkpoint(s, SEED, k * LEG, here, 0)
          expect(inWater(board(s)).length).toBeLessThan(before)
          expect(k).toBeLessThanOrEqual(6)
        }
        expect(inWater(board(s))).toHaveLength(1)
      }
  })
  it('keeps what every size of room sends within what the connection carries', () => {
    for (let n = 2; n <= 30; n++) {
      const p = pace(n, n)
      // 100 a second is the free plan's limit, counting each message once for everyone it reaches
      expect((n * n * 1000) / p.send + (n * 1000) / p.publish).toBeLessThan(60)
      expect(p.send + p.grace).toBeLessThan(LEG)
      expect(p.grace).toBeGreaterThanOrEqual(p.spread + 2000)
    }
  })
  it('shows a big field as the top, those around you, and the bottom', () => {
    let s = room(30)
    s = send(s, Object.fromEntries(everyone(30).map((_, n) => [n, batch(s, n, 30 - n)])))
    const names = lanesFor(board(s).swimmers, id(15)).map((x) => Number(x.id.slice(-2)))
    expect(names).toEqual([0, 1, 2, 14, 15, 16, 28, 29])
    expect(lanesFor(board(s).swimmers, id(0))).toHaveLength(8)
    expect(lanesFor(board(s).swimmers, 'watching')).toHaveLength(8)
  })
})

describe('this phone', () => {
  const x = who(room(2), 1)
  const play = (n: number, right = true) => {
    let m = mineFrom(SEED, x)
    for (let k = 0; k < n; k++) {
      const a = answerAt(m.me.i)
      m = pick(m, questionAt('mid', SEED, m.me.i, KINDS), right ? a : (a + 1) % 3, 1000 * (k + 1))
    }
    return m
  }
  it('sends what the host has not counted, and only up to the checkpoint', () => {
    const m = play(5)
    expect(reportOf(m, x, LEG)).toMatchObject({ from: 0, at: 5000 })
    expect(reportOf(m, x, 3500)).toMatchObject({ from: 0, at: 3000, picks: expect.stringMatching(/^\d{3}$/) })
    expect(reportOf(m, { ...x, i: 3, right: 3 }, LEG)).toMatchObject({ from: 3, picks: expect.stringMatching(/^\d{2}$/) })
    expect(reportOf(m, { ...x, i: 5, right: 5 }, LEG)).toBeNull()
  })
  it('agrees with the host about every pick', () => {
    const s = send(room(2), { 1: reportOf(play(6), x, LEG)! }, 9000)
    expect(who(s, 1)).toMatchObject({ i: 6, right: 6, at: 6000 })
    // Tapping on through a wait does nothing, here or there
    expect(play(3, false).picks).toHaveLength(1)
  })
  it('comes back from a reload where it was, waits and unsent picks included', () => {
    const m = play(2, false)
    expect(readMine(JSON.stringify(m), SEED, x)).toEqual(m)
    for (const raw of [null, '{', '{"seed":77}', JSON.stringify({ ...m, seed: 1 })]) expect(readMine(raw, SEED, { ...x, i: 4, right: 3 }).me).toMatchObject({ i: 4, right: 3 })
  })
})
