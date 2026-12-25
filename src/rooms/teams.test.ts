import { describe, expect, it } from 'vitest'
import { isRace, shuffleTeams, teamScore, teamsOf } from './teams'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)
const sizes = (t: Record<string, number>) => [0, 1].map((k) => Object.values(t).filter((v) => v === k).length)

describe('teams', () => {
  it('is one team below four players, whatever was picked', () => {
    for (const n of [1, 2, 3]) expect(sizes(teamsOf(ids(n), { p0: 1 }))).toEqual([n, 0])
    expect(isRace(teamsOf(ids(3)))).toBe(false)
    expect(isRace(undefined)).toBe(false)
  })
  it('splits evenly from four', () => {
    for (let n = 4; n <= 16; n++) expect(Math.abs(sizes(teamsOf(ids(n)))[0] - n / 2)).toBeLessThanOrEqual(0.5)
  })
  it('keeps the host’s picks and sends newcomers to the smaller team', () => {
    expect(teamsOf(ids(5), { p0: 1, p1: 1, p2: 1, gone: 0 })).toEqual({ p0: 1, p1: 1, p2: 1, p3: 0, p4: 0 })
  })
  it('shuffles into even teams that differ', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const t = shuffleTeams(ids(7))
      expect(sizes(t).sort()).toEqual([3, 4])
      seen.add(ids(7).map((id) => t[id]).join(''))
    }
    expect(seen.size).toBeGreaterThan(10)
  })
  it('scores a team by its best member, so a late swap or a leaver changes nothing', () => {
    expect(teamScore(1, { a: 0, b: 1, c: 1 }, { a: 50, b: 20, c: 20 })).toBe(20)
    expect(teamScore(1, { a: 0 }, { a: 50 })).toBe(0)
  })
})
