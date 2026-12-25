import { describe, expect, it } from 'vitest'
import { countOf, movesOf, type Position } from './board'
import { HURRY_MS, ME, PIP, PIP_MOVE_MS, answer, move, newDuel, questionOf, tick, type Duel } from './duel'
import { MAX_QUESTIONS, MOVE_MS } from './logic'
import { KINDS } from './questions'

const start = (seed = 5) => newDuel('mid', seed, 30, KINDS)
/** Pip's answer set by hand, so each path can be walked */
const pip = (d: Duel, ms: number, right: boolean): Duel => ({ ...d, pip: { ms, right } })
const run = (d: Duel, until: (d: Duel) => boolean, most = 60000) => {
  for (let t = 0; t < most && !until(d); t += 100) d = tick(d, 100)
  expect(until(d)).toBe(true)
  return d
}
const wrong = (d: Duel) => (questionOf(d).answer + 1) % 4

describe('a duel', () => {
  it('gives the player the move for the first right answer, then asks again', () => {
    let d = answer(pip(start(), 9000, true), questionOf(start()).answer)
    expect(d.phase).toBe('move')
    // Pip does not answer while the player moves
    d = tick(d, 9500)
    expect(d.phase).toBe('move')
    expect(move(d, { from: 0, to: 27 })).toBe(d)
    const m = movesOf(d.board, ME)[0]
    d = move(d, m)
    expect([d.phase, d.how, d.last]).toEqual(['between', 'me', { ...m, side: ME }])
    d = run(d, (x) => x.phase === 'ask', 1500)
    expect([d.i, d.pick, d.ms, d.pipOut]).toEqual([1, null, 0, false])
  })
  it('gives Pip the move when Pip is first', () => {
    let d = run(pip(start(), 9000, true), (x) => x.phase === 'pip', 9100)
    expect(answer(d, questionOf(d).answer)).toBe(d)
    d = run(d, (x) => x.phase !== 'pip', PIP_MOVE_MS)
    expect([d.phase, d.last?.side]).toEqual(['between', PIP])
  })
  it('sits a wrong answer out, and Pip answers soon after', () => {
    let d = pip(start(), 25000, true)
    d = answer(d, wrong(d))
    expect(d.phase).toBe('ask')
    expect(answer(d, questionOf(d).answer)).toBe(d)
    expect(run(d, (x) => x.phase !== 'ask', HURRY_MS).phase).toBe('pip')
    // Pip is not slowed down either
    expect(answer(pip(start(), 500, true), wrong(d)).pip.ms).toBe(500)
  })
  it('moves nobody when both are wrong, in either order', () => {
    let d = answer(pip(start(), 25000, false), wrong(start()))
    d = run(d, (x) => x.phase !== 'ask', HURRY_MS)
    expect([d.phase, d.how]).toEqual(['between', 'nobody'])
    let e = run(pip(start(), 5000, false), (x) => x.pipOut, 5000)
    expect(e.phase).toBe('ask')
    e = answer(e, wrong(e))
    expect([e.phase, e.how, e.last]).toEqual(['between', 'nobody', null])
  })
  it('runs out of time for an answer, and for a move', () => {
    const d = run(pip(start(), 5000, false), (x) => x.phase === 'between', 30000)
    expect(d.how).toBe('time')
    const e = run(answer(start(), questionOf(start()).answer), (x) => x.phase === 'between', MOVE_MS)
    expect([e.how, e.last]).toEqual(['late', null])
  })
  it('ends when a leader is taken, or by count after the last question', () => {
    const board: Position = start().board.map((x, i) => (i === 1 ? x : i === 5 ? { side: PIP, rank: 'leader' as const } : i === 26 ? null : x))
    let d = answer({ ...start(), board }, questionOf(start()).answer)
    d = move(d, { from: 1, to: 5 })
    expect([d.phase, d.end]).toEqual(['over', { winner: ME, how: 'taken' }])
    expect(tick(d, 5000)).toBe(d)
    const less = start().board.map((x, i) => (i === 27 ? null : x))
    expect(countOf(less, PIP)).toBe(3)
    expect(run({ ...start(), board: less, i: MAX_QUESTIONS - 1, phase: 'between' }, (x) => x.phase === 'over').end).toEqual({ winner: ME, how: 'count' })
    expect(run({ ...start(), i: MAX_QUESTIONS - 1, phase: 'between' }, (x) => x.phase === 'over').end).toEqual({ winner: null, how: 'count' })
  })
  it('always comes to an end when nobody touches it', () => {
    for (let s = 0; s < 6; s++) expect(run(newDuel('shallow', s, 20, KINDS), (x) => x.phase === 'over', 30 * 60000).end).not.toBeNull()
  })
})
