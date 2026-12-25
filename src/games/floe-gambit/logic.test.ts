import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'
import { aheadOf, canMove, moved, movesOf, startPosition, winOf, type Position, type Side } from './board'
import { DEFAULT_OPTIONS, MAX_QUESTIONS, RIVALS, TIME_CHOICES, isRoundChoice, pipAnswer, pipMove, pointsFor, readGambitOptions, writeGambitOptions } from './logic'
import { KINDS } from './questions'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']

/** Two Pips with an even race for every move */
function duel(seed: number, a: Depth, b: Depth) {
  const d = dice(seed)
  let p: Position = startPosition()
  for (let i = 0; i < MAX_QUESTIONS; i++) {
    const side: Side = d.chance(0.5) ? 0 : 1
    const m = pipMove(side ? b : a, seed + side, i, p, side)
    if (!m) continue
    expect(canMove(p, side, m)).toBe(true)
    p = moved(p, m)
    const w = winOf(p)
    if (w) return { side: w.side, how: w.how, n: i + 1 }
  }
  return { side: aheadOf(p), how: 'end', n: MAX_QUESTIONS }
}

describe('Pip as a rival', () => {
  it('plays better the deeper it gets, and duels are neither instant nor endless', () => {
    const wins = (a: Depth, b: Depth, n: number) => {
      let w = 0
      const all = Array.from({ length: n }, (_, i) => {
        // Each depth plays both ends
        const r = i % 2 ? duel(i * 31 + 7, a, b) : duel(i * 31 + 7, b, a)
        w += r.side === null ? 0.5 : r.side === (i % 2 ? 0 : 1) ? 1 : 0
        return r
      })
      return { share: w / n, all }
    }
    const mid = wins('mid', 'shallow', 200)
    const deep = wins('deep', 'mid', 60)
    const lens = [...mid.all, ...deep.all].map((r) => r.n).sort((x, y) => x - y)
    expect(mid.share).toBeGreaterThan(0.55)
    expect(deep.share).toBeGreaterThan(0.5)
    expect(lens[0]).toBeGreaterThanOrEqual(4)
    expect(lens[Math.floor(lens.length / 2)]).toBeLessThan(MAX_QUESTIONS)
  }, 30000)
  it('moves quickly enough not to be noticed', () => {
    let worst = 0
    for (let s = 0; s < 12; s++) {
      let p = startPosition()
      for (let i = 0; i < 6; i++) {
        const t = performance.now()
        const m = pipMove('deep', s, i, p, (i % 2) as Side)!
        worst = Math.max(worst, performance.now() - t)
        p = moved(p, m)
        if (winOf(p)) break
      }
    }
    expect(worst).toBeLessThan(600)
  }, 30000)
  it('answers as often and as fast as its depth says, or passes when time is short', () => {
    for (const depth of DEPTHS) {
      const all = Array.from({ length: 600 }, (_, i) => pipAnswer(depth, 11, i, 45)!)
      const share = all.filter((a) => a.right).length / all.length
      expect(Math.abs(share - RIVALS[depth].right)).toBeLessThan(0.07)
      expect(Math.min(...all.map((a) => a.ms))).toBeGreaterThanOrEqual(RIVALS[depth].takes[0] * 1000)
      expect(pipAnswer(depth, 11, 4, 30)).toEqual(pipAnswer(depth, 11, 4, 30))
    }
    expect(Array.from({ length: 100 }, (_, i) => pipAnswer('shallow', 1, i, 20)).some((a) => a === null)).toBe(true)
  })
})

describe('scoring and options', () => {
  it('pays a win and its survivors, a level duel, and nothing for a loss', () => {
    const p = startPosition()
    expect([pointsFor(p, 0, 0), pointsFor(p, 0, null), pointsFor(p, 0, 1)]).toEqual([14, 4, 0])
    expect(pointsFor(moved(p, movesOf(p, 1)[0]), 1, 1)).toBe(14)
  })
  it('reads options back, and falls back when it cannot', () => {
    for (const time of TIME_CHOICES) for (const k of KINDS) expect(readGambitOptions(writeGambitOptions({ kinds: [k], time }))).toEqual({ kinds: [k], time })
    for (const raw of [undefined, {}, { kinds: '', time: '5' }, { kinds: 'xyz', time: null }]) expect(readGambitOptions(raw)).toEqual(DEFAULT_OPTIONS)
    expect([0, 1, 2, 3, 4, 5].filter(isRoundChoice)).toEqual([1, 3, 5])
  })
})
