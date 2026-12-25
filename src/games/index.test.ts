import { describe, expect, it } from 'vitest'
import { GAMES } from '../data/games'
import { boardFor } from '.'

describe('the games', () => {
  it('each have a board, which plays the ways the catalog says', () => {
    for (const g of GAMES) expect([g.slug, !!boardFor(g.slug)?.Local, !!boardFor(g.slug)?.Room]).toEqual([g.slug, g.modes.includes('solo'), g.modes.includes('room')])
  })
})
