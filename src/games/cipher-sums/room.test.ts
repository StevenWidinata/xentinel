import { describe, expect, it } from 'vitest'
import { lettersOf, makeChain } from './logic'
import { crackedBy, progressSchema, ranked, type Result } from './room'

describe('what a player has cracked', () => {
  const chain = makeChain('mid', 7, { sub: true, terms: 2, time: 120 })
  const upTo = (n: number) => Object.fromEntries(chain.sums.slice(0, n).flatMap(lettersOf).map((l) => [l, chain.key[l]]))

  it('counts the sums in a row from the first that every digit gets right', () => {
    expect(crackedBy(chain, {})).toBe(0)
    expect(crackedBy(chain, upTo(1))).toBe(1)
    expect(crackedBy(chain, upTo(2))).toBe(2)
    expect(crackedBy(chain, chain.key)).toBe(3)
  })
  it('stops at the first sum with a wrong digit, whatever comes after', () => {
    const [first] = lettersOf(chain.sums[0])
    const wrong = { ...chain.key, [first]: (chain.key[first] + 1) % 10 }
    expect(crackedBy(chain, wrong)).toBe(0)
    const fresh = chain.fresh[1][0]
    expect(crackedBy(chain, { ...chain.key, [fresh]: (chain.key[fresh] + 1) % 10 })).toBe(1)
  })
  it('takes only progress that fits: letters from the cipher alphabet, digits 0 to 9', () => {
    const ok = { round: 1, seed: 7, guess: { A: 4, B: 0 }, done: false }
    expect(progressSchema.safeParse(ok).success).toBe(true)
    expect(progressSchema.safeParse({ ...ok, guess: { O: 1 } }).success).toBe(false)
    expect(progressSchema.safeParse({ ...ok, guess: { A: 10 } }).success).toBe(false)
    expect(progressSchema.safeParse({ ...ok, guess: { AB: 1 } }).success).toBe(false)
  })
})

describe('the ranking', () => {
  const r = (name: string, cracked: number, ms: number | null): Result => ({ name, cracked, points: cracked * 10, ms })

  it('puts the most cracked first, the quickest among equals, then those with none by name', () => {
    const order = ranked({
      a: r('Dewi', 1, 20000),
      b: r('Ana', 3, 50000),
      c: r('Budi', 3, 40000),
      d: r('Eka', 0, null),
      e: r('Cita', 0, null),
    }).map(([id]) => id)
    expect(order).toEqual(['c', 'b', 'a', 'e', 'd'])
  })
})
