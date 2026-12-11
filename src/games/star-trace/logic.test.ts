import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  COLOURS,
  DEFAULT_OPTIONS,
  LEAD_MS,
  LEVELS,
  MIN_GAP,
  SKY_H,
  SKY_W,
  WHOLE_BONUS,
  isRoundChoice,
  joinUp,
  makeSky,
  pointsFor,
  readTraceOptions,
  roomPoints,
  skyAt,
  trace,
  worth,
  writeTraceOptions,
  type Light,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 150 }, (_, i) => (i * 2654435761 + 11) >>> 0)

describe('dealing a sky', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 20)) expect(makeSky(depth, s)).toEqual(makeSky(depth, s))
  })

  it('has the depth’s constellations, each its size, in a shuffled place across the sky', () => {
    for (const depth of DEPTHS) {
      const { lengths, stars } = LEVELS[depth]
      const firstSizes = new Set<number>()
      for (const s of SEEDS) {
        const sky = makeSky(depth, s)
        expect(sky.constellations.map((c) => c.order.length).sort((a, b) => a - b)).toEqual([...lengths].sort((a, b) => a - b))
        for (const con of sky.constellations) expect(con.stars.length).toBe(stars[lengths.indexOf(con.order.length)])
        firstSizes.add(sky.constellations[0].order.length)
      }
      // The biggest is not always in the same place
      expect(firstSizes.size).toBeGreaterThan(1)
    }
  })

  it('keeps every star on the sky, apart from the others, and each constellation in its own band', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS) {
        const sky = makeSky(depth, s)
        const band = SKY_W / sky.constellations.length
        sky.constellations.forEach((con, c) => {
          for (const st of con.stars) {
            expect(st.x).toBeGreaterThanOrEqual(c * band)
            expect(st.x).toBeLessThanOrEqual((c + 1) * band)
            expect(st.y).toBeGreaterThan(0)
            expect(st.y).toBeLessThan(SKY_H)
          }
          for (let i = 0; i < con.stars.length; i++)
            for (let j = i + 1; j < con.stars.length; j++) expect(Math.hypot(con.stars[i].x - con.stars[j].x, con.stars[i].y - con.stars[j].y)).toBeGreaterThanOrEqual(MIN_GAP)
        })
      }
  })

  it('joins every constellation with one line fewer than it has stars, reaching them all', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS.slice(0, 50))
        for (const con of makeSky(depth, s).constellations) {
          expect(con.lines).toHaveLength(con.stars.length - 1)
          const reached = new Set([0])
          for (let k = 0; k < con.lines.length; k++) for (const [a, b] of con.lines) if (reached.has(a)) reached.add(b)
          expect(reached.size).toBe(con.stars.length)
        }
    expect(joinUp([{ x: 0, y: 0 }])).toEqual([])
  })

  it('lights every star at least once, never one star twice running, never one colour twice running', () => {
    for (const depth of DEPTHS)
      for (const s of SEEDS)
        for (const con of makeSky(depth, s).constellations) {
          const lit = new Set(con.order.map((l) => l.star))
          expect(lit.size).toBe(con.stars.length)
          con.order.forEach((l, i) => {
            expect(COLOURS).toContain(l.colour)
            if (i) {
              expect(l.star).not.toBe(con.order[i - 1].star)
              expect(l.colour).not.toBe(con.order[i - 1].colour)
            }
          })
        }
  })

  it('only lights a star more than once at hard', () => {
    for (const depth of ['shallow', 'mid'] as const)
      for (const s of SEEDS) for (const con of makeSky(depth, s).constellations) expect(con.order.length).toBe(con.stars.length)
    expect(SEEDS.some((s) => makeSky('deep', s).constellations.some((c) => c.order.length > c.stars.length))).toBe(true)
  })

  it('plays one constellation after another, with a breath between, quicker the deeper', () => {
    for (const depth of DEPTHS) {
      const sky = makeSky(depth, SEEDS[0])
      expect(sky.timeline[0].at).toBe(LEAD_MS)
      expect(sky.timeline).toHaveLength(LEVELS[depth].lengths.reduce((a, b) => a + b, 0))
      for (let k = 1; k < sky.timeline.length; k++) {
        const [a, b] = [sky.timeline[k - 1], sky.timeline[k]]
        expect(b.c).toBeGreaterThanOrEqual(a.c)
        expect(b.at - a.at).toBe(b.c === a.c ? sky.stepMs : sky.stepMs * 2.5)
      }
      expect(sky.doneAt).toBe(sky.timeline[sky.timeline.length - 1].at + sky.stepMs)
    }
    expect(LEVELS.shallow.stepMs).toBeGreaterThan(LEVELS.mid.stepMs)
    expect(LEVELS.mid.stepMs).toBeGreaterThan(LEVELS.deep.stepMs)
  })
})

describe('playing the sky', () => {
  it('shows each light for most of its step, then a dark moment, and knows whose turn it is', () => {
    const sky = makeSky('shallow', SEEDS[0])
    expect(skyAt(sky, 0)).toEqual({ playing: null, lit: null })
    const [first, second] = sky.timeline
    expect(skyAt(sky, first.at)).toEqual({ playing: first.c, lit: { c: first.c, i: first.i } })
    expect(skyAt(sky, first.at + sky.stepMs * 0.9).lit).toBeNull()
    expect(skyAt(sky, second.at + 1).lit).toEqual({ c: second.c, i: second.i })
    expect(skyAt(sky, sky.doneAt)).toEqual({ playing: sky.constellations.length - 1, lit: null })
  })
})

describe('tracing a constellation', () => {
  const order: Light[] = [0, 2, 1, 3].map((star, i) => ({ star, colour: COLOURS[i] }))

  it('counts the stars tapped right before the first slip', () => {
    expect(trace(order, [])).toEqual({ right: 0, whole: false, slipped: false })
    expect(trace(order, [0, 2])).toEqual({ right: 2, whole: false, slipped: false })
    expect(trace(order, [0, 2, 3])).toEqual({ right: 2, whole: false, slipped: true })
    expect(trace(order, [0, 2, 1, 3])).toEqual({ right: 4, whole: true, slipped: false })
    // A slip ends it: taps after it count for nothing even if they happen to match
    expect(trace(order, [1, 2, 1, 3])).toEqual({ right: 0, whole: false, slipped: true })
  })

  it('scores a point a star, and 5 more for a whole constellation', () => {
    expect(pointsFor(trace(order, [0, 2, 3]))).toBe(2)
    expect(pointsFor(trace(order, [0, 2, 1, 3]))).toBe(4 + WHOLE_BONUS)
  })

  it('makes a bigger constellation worth more', () => {
    for (const s of SEEDS.slice(0, 20)) {
      const cons = makeSky('mid', s).constellations
      const byLength = [...cons].sort((a, b) => a.order.length - b.order.length)
      expect(worth(byLength[0])).toBeLessThan(worth(byLength[byLength.length - 1]))
    }
  })

  it('adds up to 3 in a room for a whole constellation done quickly, and nothing for a part', () => {
    const whole = trace(order, [0, 2, 1, 3])
    expect(roomPoints(whole, 0, 20000)).toBe(4 + WHOLE_BONUS + 3)
    expect(roomPoints(whole, 10000, 20000)).toBe(4 + WHOLE_BONUS + 2)
    expect(roomPoints(whole, 20000, 20000)).toBe(4 + WHOLE_BONUS)
    expect(roomPoints(trace(order, [0, 2]), 0, 20000)).toBe(2)
  })
})

describe('options', () => {
  it('defaults to 20 seconds to tap a constellation out', () => {
    expect(DEFAULT_OPTIONS).toEqual({ time: 20 })
    expect(readTraceOptions(undefined)).toEqual(DEFAULT_OPTIONS)
  })

  it('reads its own choices back and drops anything else', () => {
    expect(readTraceOptions(writeTraceOptions({ time: 30 }))).toEqual({ time: 30 })
    expect(readTraceOptions({ time: '12' })).toEqual(DEFAULT_OPTIONS)
  })

  it('offers 3, 5 or 8 rounds', () => {
    expect([3, 5, 8].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(4)).toBe(false)
  })
})
