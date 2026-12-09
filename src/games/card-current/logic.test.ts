import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  DECK,
  DEFAULT_OPTIONS,
  PACE,
  PERFECT_BONUS,
  cardAt,
  cardName,
  emptyRebuild,
  inPlace,
  isRed,
  lift,
  makeDeal,
  marks,
  place,
  pointsFor,
  rankOf,
  readCurrentOptions,
  roomPoints,
  studyMs,
  suitOf,
  validRebuild,
  writeCurrentOptions,
  type Rebuild,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 30 }, (_, i) => (i * 2654435761 + 7) >>> 0)

describe('cards', () => {
  it('runs suit by suit, ace to king', () => {
    expect(cardName(0)).toBe('A♠')
    expect(cardName(12)).toBe('K♠')
    expect(cardName(13 + 9)).toBe('10♥')
    expect(cardName(51)).toBe('K♣')
    expect(suitOf(26)).toBe('diamonds')
    expect(rankOf(26 + 10)).toBe('J')
  })
  it('knows the red suits', () => {
    expect([0, 13, 26, 39].map(isRed)).toEqual([false, true, true, false])
  })
})

describe('options', () => {
  it('defaults to 90 seconds to rebuild', () => {
    expect(readCurrentOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(DEFAULT_OPTIONS).toEqual({ time: 90 })
  })
  it('reads its own choices back and drops anything else', () => {
    expect(readCurrentOptions(writeCurrentOptions({ time: 120 }))).toEqual({ time: 120 })
    expect(readCurrentOptions({ time: '75' })).toEqual(DEFAULT_OPTIONS)
    expect(readCurrentOptions({ time: '' })).toEqual(DEFAULT_OPTIONS)
  })
})

describe('dealing', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    expect(makeDeal('mid', 42)).toEqual(makeDeal('mid', 42))
    expect(makeDeal('mid', 42).order).not.toEqual(makeDeal('mid', 43).order)
  })
  it('deals 8, 13 or 20 different cards by depth', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const { order } = makeDeal(depth, seed)
        expect(order).toHaveLength(DECK[depth])
        expect(new Set(order).size).toBe(order.length)
        expect(order.every((c) => c >= 0 && c < 52)).toBe(true)
      }
  })
  it('lays the tray out by suit and rank, the same cards as the deck', () => {
    for (const seed of SEEDS) {
      const { order, tray } = makeDeal('deep', seed)
      expect([...tray]).toEqual([...order].sort((a, b) => a - b))
    }
  })
  it('shuffles: across many deals, every card turns up and the first card varies', () => {
    const seen = new Set<number>()
    const firsts = new Set<number>()
    for (let s = 0; s < 300; s++) {
      const { order } = makeDeal('deep', s)
      order.forEach((c) => seen.add(c))
      firsts.add(order[0])
    }
    expect(seen.size).toBe(52)
    expect(firsts.size).toBeGreaterThan(30)
  })
})

describe('the study', () => {
  it('turns one card per beat, quicker the deeper it goes', () => {
    expect(PACE.shallow).toBeGreaterThan(PACE.mid)
    expect(PACE.mid).toBeGreaterThan(PACE.deep)
    expect(cardAt('mid', 0)).toBe(0)
    expect(cardAt('mid', PACE.mid - 1)).toBe(0)
    expect(cardAt('mid', PACE.mid)).toBe(1)
    expect(cardAt('mid', studyMs('mid') - 1)).toBe(DECK.mid - 1)
  })
  it('sinks once every card has shown', () => {
    for (const depth of DEPTHS) expect(cardAt(depth, studyMs(depth))).toBeNull()
  })
  it('never gives a card less than a second and a half', () => {
    for (const depth of DEPTHS) expect(PACE[depth]).toBeGreaterThanOrEqual(1500)
  })
})

describe('rebuilding', () => {
  const deal = makeDeal('shallow', 11)
  const [a, b, c] = deal.order

  it('places each card in the next empty slot', () => {
    let r = emptyRebuild(deal)
    r = place(r, a)
    r = place(r, c)
    expect(r.slice(0, 3)).toEqual([a, c, null])
  })
  it('places a card only once', () => {
    const r = place(place(emptyRebuild(deal), a), a)
    expect(r.filter((x) => x === a)).toHaveLength(1)
  })
  it('lifts a card back out, and the next card fills the gap', () => {
    let r = place(place(place(emptyRebuild(deal), a), c), b)
    r = lift(r, 1)
    expect(r.slice(0, 3)).toEqual([a, null, b])
    r = place(r, c)
    expect(r.slice(0, 3)).toEqual([a, c, b])
  })
  it('does nothing once every slot is full', () => {
    const full = [...deal.order]
    expect(place(full, a)).toBe(full)
  })
})

describe('checking a rebuild', () => {
  const deal = makeDeal('mid', 5)

  it('takes a full or part-filled rebuild of the deal’s own cards', () => {
    expect(validRebuild(deal, deal.order)).toBe(true)
    expect(validRebuild(deal, emptyRebuild(deal))).toBe(true)
    expect(validRebuild(deal, [...deal.order].reverse())).toBe(true)
  })
  it('throws out the wrong length, repeats, strangers and junk', () => {
    expect(validRebuild(deal, deal.order.slice(1))).toBe(false)
    expect(validRebuild(deal, [deal.order[0], ...deal.order.slice(0, -1)])).toBe(false)
    const stranger = Array.from({ length: 52 }, (_, i) => i).find((x) => !deal.order.includes(x))!
    expect(validRebuild(deal, [stranger, ...deal.order.slice(1)])).toBe(false)
    expect(validRebuild(deal, ['A♠', ...deal.order.slice(1)])).toBe(false)
    expect(validRebuild(deal, [52, ...deal.order.slice(1)])).toBe(false)
    expect(validRebuild(deal, [1.5, ...deal.order.slice(1)])).toBe(false)
  })
})

describe('scoring', () => {
  const deal = makeDeal('mid', 9)
  const n = deal.order.length

  it('gives a point per card in place, and 5 more for the whole deck', () => {
    expect(pointsFor(deal, deal.order)).toBe(n + PERFECT_BONUS)
    expect(pointsFor(deal, emptyRebuild(deal))).toBe(0)
  })
  it('still counts cards in place after a slip earlier on', () => {
    const r: Rebuild = [...deal.order]
    ;[r[0], r[1]] = [r[1], r[0]]
    expect(marks(deal, r).slice(0, 3)).toEqual([false, false, true])
    expect(inPlace(deal, r)).toBe(n - 2)
    expect(pointsFor(deal, r)).toBe(n - 2)
  })
  it('counts a part-filled deck by what is in place', () => {
    const r: Rebuild = deal.order.map((c, i) => (i % 2 ? null : c))
    expect(pointsFor(deal, r)).toBe(Math.ceil(n / 2))
  })
  it('in a room, adds up to 3 for a quick whole deck, and nothing for speed otherwise', () => {
    expect(roomPoints(deal, deal.order, 0, 90000)).toBe(n + PERFECT_BONUS + 3)
    expect(roomPoints(deal, deal.order, 90000, 90000)).toBe(n + PERFECT_BONUS)
    expect(roomPoints(deal, deal.order, 45000, 90000)).toBe(n + PERFECT_BONUS + 2)
    const r: Rebuild = [...deal.order]
    ;[r[0], r[1]] = [r[1], r[0]]
    expect(roomPoints(deal, r, 0, 90000)).toBe(n - 2)
  })
})
