import { describe, expect, it } from 'vitest'
import { GAMES } from '../data/games'
import { isBuilt } from './built'
import { boardFor } from '.'

describe('which games are built', () => {
  it('marks exactly the games that have their own board', () => {
    for (const g of GAMES) expect([g.slug, isBuilt(g.slug)]).toEqual([g.slug, boardFor(g.slug) !== null])
  })
})
