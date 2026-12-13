import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  DEFAULT_OPTIONS,
  LEAD_MS,
  LEVELS,
  MIN_GAP,
  SKY_H,
  SKY_W,
  WAITED,
  WHOLE_BONUS,
  clearPoints,
  litAt,
  makeSky,
  maxEvents,
  miss,
  playMs,
  readTraceOptions,
  replay,
  runPoints,
  startRun,
  stepFor,
  tapStar,
  writeTraceOptions,
  type Run,
  type Sky,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 30 }, (_, i) => (i * 2654435761 + 11) >>> 0)

/** Taps the chain back whole, turn after turn, until the run is over */
function playPerfect(depth: Depth, sky: Sky, lives = 3) {
  let run = startRun(depth, lives)
  const events: number[] = []
  let cleared = 0
  while (!run.over) {
    const star = sky.chain[run.taps]
    events.push(star)
    const r = tapStar(depth, sky, run, star)
    if (r.step === 'cleared' || r.step === 'top') cleared += clearPoints(depth, run.length)
    run = r.run
  }
  return { run, events, cleared }
}

describe('options', () => {
  it('defaults to 3 lives, and offers 5', () => {
    expect(readTraceOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(DEFAULT_OPTIONS).toEqual({ lives: 3 })
    expect(readTraceOptions(writeTraceOptions({ lives: 5 }))).toEqual({ lives: 5 })
    expect(readTraceOptions({ lives: '4' })).toEqual(DEFAULT_OPTIONS)
  })
})

describe('the sky', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    expect(makeSky('mid', 5)).toEqual(makeSky('mid', 5))
    expect(makeSky('mid', 5).chain).not.toEqual(makeSky('mid', 6).chain)
  })
  it('has 6, 8 or 10 stars, inside the sky and spread apart, joined into one constellation', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const sky = makeSky(depth, seed)
        expect(sky.stars).toHaveLength(LEVELS[depth].stars)
        expect(sky.lines).toHaveLength(sky.stars.length - 1)
        for (const s of sky.stars) {
          expect(s.x).toBeGreaterThan(0)
          expect(s.x).toBeLessThan(SKY_W)
          expect(s.y).toBeGreaterThan(0)
          expect(s.y).toBeLessThan(SKY_H)
        }
        for (let a = 0; a < sky.stars.length; a++)
          for (let b = a + 1; b < sky.stars.length; b++) expect(Math.hypot(sky.stars[a].x - sky.stars[b].x, sky.stars[a].y - sky.stars[b].y)).toBeGreaterThanOrEqual(MIN_GAP)
      }
  })
  it('gives neighbouring stars in the list different colours', () => {
    for (const seed of SEEDS) {
      const { colours } = makeSky('shallow', seed)
      expect(new Set(colours).size).toBe(6)
    }
  })
  it('deals a chain as long as the top, never the same star twice running', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const { chain, stars } = makeSky(depth, seed)
        expect(chain).toHaveLength(LEVELS[depth].top)
        chain.forEach((s, i) => {
          expect(s).toBeGreaterThanOrEqual(0)
          expect(s).toBeLessThan(stars.length)
          if (i) expect(s).not.toBe(chain[i - 1])
        })
      }
  })
})

describe('depth', () => {
  it('starts short and slow at Shallow, longer and quicker deeper down', () => {
    expect(LEVELS.shallow.start).toBeLessThanOrEqual(LEVELS.mid.start)
    expect(LEVELS.shallow.top).toBeLessThan(LEVELS.mid.top)
    expect(LEVELS.mid.top).toBeLessThan(LEVELS.deep.top)
    expect(LEVELS.shallow.stepMs).toBeGreaterThan(LEVELS.mid.stepMs)
    expect(LEVELS.shallow.idleMs).toBeGreaterThan(LEVELS.deep.idleMs)
  })
  it('plays each chain a little quicker as it grows, never quicker than the floor', () => {
    for (const depth of DEPTHS) {
      const { start, top, fastestMs } = LEVELS[depth]
      for (let k = start; k < top; k++) expect(stepFor(depth, k + 1)).toBeLessThanOrEqual(stepFor(depth, k))
      expect(stepFor(depth, top)).toBeGreaterThanOrEqual(fastestMs)
    }
  })
})

describe('playing a chain', () => {
  it('lights each link in turn after a short lead, with a gap before the next', () => {
    const step = stepFor('mid', 3)
    expect(litAt('mid', 3, 0)).toBeNull()
    expect(litAt('mid', 3, LEAD_MS)).toBe(0)
    expect(litAt('mid', 3, LEAD_MS + step - 1)).toBeNull()
    expect(litAt('mid', 3, LEAD_MS + step)).toBe(1)
    expect(litAt('mid', 3, LEAD_MS + 2 * step + 10)).toBe(2)
    expect(litAt('mid', 3, playMs('mid', 3))).toBeNull()
  })
})

describe('a run', () => {
  const depth: Depth = 'shallow'
  const sky = makeSky(depth, 42)
  const wrong = (run: Run) => (sky.chain[run.taps] + 1) % sky.stars.length

  it('starts on the depth’s first chain with every life', () => {
    expect(startRun('mid', 3)).toEqual({ length: 3, taps: 0, lives: 3, best: 0, over: false })
  })
  it('grows the chain by one after a whole chain, and holds it as the best', () => {
    let run = startRun(depth, 3)
    let r = tapStar(depth, sky, run, sky.chain[0])
    expect(r.step).toBe('next')
    run = r.run
    r = tapStar(depth, sky, run, sky.chain[1])
    expect(r.step).toBe('cleared')
    expect(r.run).toEqual({ length: 3, taps: 0, lives: 3, best: 2, over: false })
  })
  it('takes a life for a wrong star or a long wait, and plays the same chain again', () => {
    let run = tapStar(depth, sky, startRun(depth, 3), sky.chain[0]).run
    const r = tapStar(depth, sky, run, wrong(run))
    expect(r.step).toBe('missed')
    expect(r.run).toEqual({ length: 2, taps: 0, lives: 2, best: 0, over: false })
    run = miss(r.run).run
    expect(run.lives).toBe(1)
    const last = miss(run)
    expect(last.step).toBe('out')
    expect(last.run.over).toBe(true)
  })
  it('ends at the top of the sky, scoring the chain and the bonus', () => {
    for (const d of DEPTHS)
      for (const seed of SEEDS.slice(0, 5)) {
        const s = makeSky(d, seed)
        const { run, cleared } = playPerfect(d, s)
        expect(run.best).toBe(LEVELS[d].top)
        expect(runPoints(d, run)).toBe(LEVELS[d].top + WHOLE_BONUS)
        // What each chain adds as it goes sums to the run's score
        expect(cleared).toBe(runPoints(d, run))
      }
  })
  it('scores the longest chain held, with nothing for none', () => {
    expect(runPoints('mid', { best: 0 })).toBe(0)
    expect(runPoints('mid', { best: 6 })).toBe(6)
  })
})

describe('playing a run back', () => {
  const depth: Depth = 'mid'
  const sky = makeSky(depth, 9)

  it('gives where a real run got to', () => {
    const { run, events } = playPerfect(depth, sky)
    expect(replay(depth, sky, 3, events)).toEqual(run)
    expect(replay(depth, sky, 3, [])).toEqual(startRun(depth, 3))
    // Three waits end it with nothing held
    expect(replay(depth, sky, 3, [WAITED, WAITED, WAITED])).toMatchObject({ over: true, best: 0 })
  })
  it('throws out stars that are not there and anything after the end', () => {
    expect(replay(depth, sky, 3, [sky.stars.length])).toBeNull()
    expect(replay(depth, sky, 3, [-2])).toBeNull()
    expect(replay(depth, sky, 3, [0.5])).toBeNull()
    expect(replay(depth, sky, 3, [WAITED, WAITED, WAITED, sky.chain[0]])).toBeNull()
  })
  it('never has a real run longer than the most events allowed', () => {
    for (const d of DEPTHS) {
      const { events } = playPerfect(d, makeSky(d, 3), 5)
      expect(events.length).toBeLessThanOrEqual(maxEvents(d, 5))
    }
  })
})
