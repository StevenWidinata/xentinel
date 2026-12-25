import { describe, expect, it } from 'vitest'
import { GUARD_MS, ME, choose, field, newMatch, shownAt, standings, stop, tick, waiting, type Match } from './match'
import { KINDS, QUESTIONS, questionAt } from './questions'

const start = (seed = 4) => newMatch('shallow', seed, { kinds: KINDS, leg: 1 })
const right = (m: Match) => questionAt(m.depth, m.seed, m.me.i, m.kinds).answer
/** Plays on, one right answer every `every` ms (never, when 0) */
function play(m: Match, every: number, until = Infinity) {
  let last = 0
  while (!m.end && m.now < until) {
    m = tick(m, 100)
    if (every && m.now - last >= every && !m.end) {
      m = choose(m, right(m))
      last = m.now
    }
  }
  return m
}

describe('a match', () => {
  it('counts a right answer and goes straight on', () => {
    const m = tick(start(), 1000)
    const n = choose(m, right(m))
    expect([n.me.right, shownAt(n), waiting(n)]).toEqual([1, 1, false])
    expect(standings(n)[0]).toEqual({ id: ME, right: 1, at: 1000 })
  })
  it('keeps a missed question up for the wait, and takes no answer meanwhile', () => {
    const m = tick(start(), 1000)
    let n = choose(m, (right(m) + 1) % 3)
    expect([n.me.right, n.missed, waiting(n), shownAt(n)]).toEqual([0, 1, true, 0])
    expect(choose(n, right(n))).toBe(n)
    n = tick(n, 3000)
    expect([waiting(n), shownAt(n)]).toEqual([false, 1])
  })
  it('ignores a double tap, and a key for a choice that is not there', () => {
    const m = tick(start(), 1000)
    const n = choose(m, right(m))
    expect(choose(n, right(n))).toBe(n)
    const later = tick(n, GUARD_MS)
    expect(choose(later, right(later)).me.right).toBe(2)
    expect(choose(later, 4)).toBe(later)
  })
  it('puts one out at each checkpoint, and you win by outlasting them all', () => {
    let m = start()
    for (let k = 1; k <= 6; k++) {
      m = play(m, 2500, k * 60000)
      expect([m.passed, Object.keys(m.out).length, field(m).length]).toEqual([k, k, 7 - k])
    }
    expect(m.end).toEqual({ how: 'won', place: 1, of: 7 })
    expect(m.now).toBe(360000)
    expect(tick(m, 1000)).toBe(m)
  })
  it('puts you out first when you do nothing', () => {
    expect(play(start(), 0).end).toEqual({ how: 'out', place: 7, of: 7 })
  })
  it('settles a checkpoint as it stood then, however late the tick, and freezes who left', () => {
    const m = play(start(), 3000, 59900)
    const slow = tick(m, 3000)
    const exact = tick(tick(m, 100), 2900)
    expect(slow.out).toEqual(exact.out)
    const gone = Object.keys(slow.out)[0]
    const count = (x: Match) => standings(x).find((s) => s.id === gone)!.right
    expect(count(tick(slow, 20000))).toBe(count(slow))
  })
  it('can be stopped, keeping the count and the place', () => {
    const m = stop(play(start(), 2500, 30000))
    expect(m.end).toMatchObject({ how: 'stopped', place: 1 })
    expect(m.me.right).toBeGreaterThan(8)
    expect(choose(m, 0)).toBe(m)
  })
  it('runs dry after the last question without ending', () => {
    const m = { ...tick(start(), 1000), me: { ...start().me, i: QUESTIONS, right: 400 } }
    expect(choose(m, 0)).toBe(m)
    expect(m.end).toBeNull()
  })
})
