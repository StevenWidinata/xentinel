import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  ASK_KINDS,
  COLOURS,
  LEVELS,
  LIVES,
  QUESTIONS_PER_SCENE,
  THINGS,
  TURN_MS,
  answer,
  drop,
  finalists,
  isOver,
  isRoundChoice,
  knockoutPoints,
  makeQuestions,
  makeScene,
  nextAfter,
  standing,
  startPlay,
  validChoice,
  type Choice,
  type Question,
  type Scene,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761 + 9) >>> 0)

/** The true answer to a question, worked out from the scene on its own */
function truth(s: Scene, q: Question): Choice {
  const a = q.ask
  if (a.kind === 'count') return { t: 'n', v: a.what === 'bunting' ? s.bunting.length : s[a.what] }
  if (a.kind === 'buoys') return { t: 'n', v: s.buoys.filter((b) => b === a.colour).length }
  if (a.kind === 'boatNumber') return { t: 'n', v: s.boats.find((b) => b.hull === a.hull)!.number }
  if (a.kind === 'boatHull') return { t: 'c', v: s.boats.find((b) => b.number === a.number)!.hull }
  if (a.kind === 'boatFlag') return { t: 'c', v: s.boats.find((b) => b.number === a.number)!.flag }
  if (a.kind === 'end') return { t: 'c', v: (a.side === 'left' ? s.boats[0] : s.boats[s.boats.length - 1]).hull }
  if (a.kind === 'clock') return { t: 'h', v: s.clock }
  if (a.kind === 'lighthouse') return { t: 'c', v: s.lighthouse }
  throw new Error('there is checked on its own')
}

describe('dealing a harbour', () => {
  it('is the same for the same seed and depth, on every phone', () => {
    for (const depth of DEPTHS) for (const s of SEEDS.slice(0, 30)) expect(makeScene(depth, s)).toEqual(makeScene(depth, s))
  })

  it('fits the depth: its boats, its counts, its things', () => {
    for (const depth of DEPTHS) {
      const L = LEVELS[depth]
      for (const seed of SEEDS) {
        const s = makeScene(depth, seed)
        expect(s.boats).toHaveLength(L.boats)
        const within = (n: number, [lo, hi]: [number, number]) => n >= lo && n <= hi
        expect(within(s.penguins, L.penguins) && within(s.crates, L.crates) && within(s.gulls, L.gulls)).toBe(true)
        expect(within(s.buoys.length, L.buoys) && within(s.bunting.length, L.bunting)).toBe(true)
        expect(s.things).toHaveLength(L.things)
        expect(s.clock >= 1 && s.clock <= 12).toBe(true)
      }
    }
  })

  it('tells boats apart: no two share a hull or a number, and no flag matches its own hull', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const { boats } = makeScene(depth, seed)
        expect(new Set(boats.map((b) => b.hull)).size).toBe(boats.length)
        expect(new Set(boats.map((b) => b.number)).size).toBe(boats.length)
        for (const b of boats) {
          expect(b.flag).not.toBe(b.hull)
          expect(b.number >= 1 && b.number <= LEVELS[depth].numbers).toBe(true)
        }
      }
  })

  it('keeps white off the buoys and the lighthouse, where it would not show against the ice', () => {
    for (const seed of SEEDS) {
      const s = makeScene('deep', seed)
      expect(s.buoys).not.toContain('white')
      expect(s.lighthouse).not.toBe('white')
      for (const c of [...s.buoys, ...s.bunting, s.lighthouse]) expect(COLOURS).toContain(c)
    }
  })

  it('lays out each odd thing once', () => {
    for (const seed of SEEDS) {
      const { things } = makeScene('mid', seed)
      expect(new Set(things).size).toBe(things.length)
      for (const x of things) expect(THINGS).toContain(x)
    }
  })

  it('gives slower studies to shallower scenes', () => {
    expect(LEVELS.shallow.studyMs).toBeGreaterThan(LEVELS.mid.studyMs)
    expect(LEVELS.mid.studyMs).toBeGreaterThan(LEVELS.deep.studyMs)
    expect(DEPTHS.map((d) => LEVELS[d].studyMs)).toEqual([30000, 25000, 20000])
    expect(TURN_MS).toBe(20000)
  })

  it('keeps even the deepest harbour to three boats and a handful of each thing', () => {
    expect(Math.max(...DEPTHS.map((d) => LEVELS[d].boats))).toBe(3)
    expect(Math.max(...DEPTHS.map((d) => LEVELS[d].penguins[1]))).toBeLessThanOrEqual(7)
    expect(Math.max(...DEPTHS.map((d) => LEVELS[d].crates[1]))).toBeLessThanOrEqual(6)
  })
})

describe('asking about it', () => {
  it('is the same for the same scene and seed, on every phone', () => {
    for (const seed of SEEDS.slice(0, 30)) {
      const s = makeScene('mid', seed)
      expect(makeQuestions(s, seed)).toEqual(makeQuestions(s, seed))
    }
  })

  it('asks six different questions a scene, of many kinds', () => {
    const kinds = new Set<string>()
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const qs = makeQuestions(makeScene(depth, seed), seed)
        expect(qs).toHaveLength(QUESTIONS_PER_SCENE)
        expect(new Set(qs.map((q) => JSON.stringify(q.ask))).size).toBe(qs.length)
        expect(new Set(qs.map((q) => q.ask.kind)).size).toBeGreaterThanOrEqual(5)
        qs.forEach((q) => kinds.add(q.ask.kind))
      }
    expect([...kinds].sort()).toEqual([...ASK_KINDS].sort())
  })

  it('always offers four different choices, one of them right, and the right one is true to the scene', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const s = makeScene(depth, seed)
        for (const q of makeQuestions(s, seed)) {
          expect(q.choices).toHaveLength(4)
          expect(new Set(q.choices.map((c) => `${c.t}:${c.v}`)).size).toBe(4)
          expect(q.answer).toBeGreaterThanOrEqual(0)
          const right = q.choices[q.answer]
          if (q.ask.kind === 'there') {
            expect(right.t === 'thing' && s.things.includes(right.v)).toBe(true)
            // The other three were not lying about
            for (const c of q.choices) if (c !== right) expect(c.t === 'thing' && !s.things.includes(c.v)).toBe(true)
          } else expect(right).toEqual(truth(s, q))
        }
      }
  })

  it('never offers an impossible count or hour', () => {
    for (const seed of SEEDS)
      for (const q of makeQuestions(makeScene('shallow', seed), seed))
        for (const c of q.choices) {
          if (c.t === 'n') expect(c.v).toBeGreaterThanOrEqual(q.ask.kind === 'buoys' ? 0 : 1)
          if (c.t === 'h') expect(c.v >= 1 && c.v <= 12).toBe(true)
        }
  })

  it('offers the other boats as the wrong answers when it asks which boat', () => {
    for (const seed of SEEDS) {
      const s = makeScene('deep', seed)
      for (const q of makeQuestions(s, seed, 12)) {
        if (q.ask.kind === 'boatNumber') for (const b of s.boats) expect(q.choices).toContainEqual({ t: 'n', v: b.number })
        if (q.ask.kind === 'boatHull' || q.ask.kind === 'end') for (const b of s.boats) expect(q.choices).toContainEqual({ t: 'c', v: b.hull })
      }
    }
  })
})

describe('turns and lives', () => {
  const q: Question = { ask: { kind: 'clock' }, choices: [1, 2, 3, 4].map((v) => ({ t: 'h', v })), answer: 2 }
  const four = () => startPlay(['ana', 'budi', 'cita', 'dewi'])

  it('starts everyone on two lives, the first seat to answer', () => {
    const p = four()
    expect(Object.values(p.lives)).toEqual([LIVES, LIVES, LIVES, LIVES])
    expect([p.turn, p.q, p.crossed]).toEqual(['ana', 0, []])
  })

  it('moves a right answer on to the next question and the next player', () => {
    const s = answer(four(), q, 2)
    expect(s.outcome).toEqual({ kind: 'right' })
    expect([s.play.turn, s.play.q, s.play.crossed]).toEqual(['budi', 1, []])
    expect(s.play.lives.ana).toBe(LIVES)
  })

  it('takes a life for a miss and passes the same question on, the wrong choice crossed out', () => {
    const s = answer(four(), q, 0)
    expect(s.outcome).toEqual({ kind: 'miss', out: false })
    expect([s.play.turn, s.play.q, s.play.crossed, s.play.lives.ana]).toEqual(['budi', 0, [0], LIVES - 1])
  })

  it('counts a turn that runs out as a miss, crossing nothing out', () => {
    const s = answer(four(), q, null)
    expect([s.play.turn, s.play.q, s.play.crossed, s.play.lives.ana]).toEqual(['budi', 0, [], LIVES - 1])
  })

  it('shows the answer after three misses, and moves on with the next player', () => {
    let p = four()
    p = answer(p, q, 0).play
    p = answer(p, q, 1).play
    const s = answer(p, q, 3)
    expect(s.outcome).toEqual({ kind: 'revealed', out: false })
    expect([s.play.turn, s.play.q, s.play.crossed]).toEqual(['dewi', 1, []])
  })

  it('knocks a player out on their last life, and skips them after', () => {
    let p = four()
    p = { ...p, lives: { ...p.lives, ana: 1 } }
    const s = answer(p, q, 0)
    expect(s.out).toBe('ana')
    expect(s.outcome).toEqual({ kind: 'miss', out: true })
    expect(standing(s.play)).toEqual(['budi', 'cita', 'dewi'])
    expect(nextAfter(s.play, 'dewi')).toBe('budi')
  })

  it('scores a point for everyone still standing at each knockout', () => {
    const p = { ...four(), lives: { ana: 0, budi: 2, cita: 1, dewi: 0 } }
    expect(knockoutPoints({ ana: 0, budi: 1, cita: 1, dewi: 0 }, p)).toEqual({ ana: 0, budi: 2, cita: 2, dewi: 0 })
  })

  it('ends with two standing, or one when only two began', () => {
    expect(finalists(10)).toBe(2)
    expect(finalists(3)).toBe(2)
    expect(finalists(2)).toBe(1)
    const p = four()
    expect(isOver(p)).toBe(false)
    expect(isOver({ ...p, lives: { ana: 0, budi: 1, cita: 2, dewi: 0 } })).toBe(true)
    const two = startPlay(['ana', 'budi'])
    expect(isOver({ ...two, lives: { ana: 1, budi: 1 } })).toBe(false)
    expect(isOver({ ...two, lives: { ana: 0, budi: 1 } })).toBe(true)
  })

  it('leaves the last players standing level on points, so they share the win', () => {
    // Four play; knockouts in turn until two are left
    let scores: Record<string, number> = { ana: 0, budi: 0, cita: 0, dewi: 0 }
    let p = four()
    for (const id of ['cita', 'ana']) {
      p = { ...p, lives: { ...p.lives, [id]: 0 } }
      scores = knockoutPoints(scores, p)
    }
    expect(isOver(p)).toBe(true)
    expect(scores).toEqual({ ana: 1, budi: 2, cita: 0, dewi: 2 })
  })

  it('takes out a player who leaves, passing their turn on', () => {
    const p = drop(four(), 'ana')
    expect(p.lives.ana).toBe(0)
    expect(p.turn).toBe('budi')
    expect(drop(p, 'ana')).toBe(p)
    expect(drop(p, 'nobody')).toBe(p)
  })

  it('takes a choice from a room only if the question has it', () => {
    expect(validChoice(q, 0) && validChoice(q, 3) && validChoice(q, null)).toBe(true)
    expect(validChoice(q, 4) || validChoice(q, -1) || validChoice(q, 1.5)).toBe(false)
  })

  it('caps a match at 3, 5 or 8 scenes', () => {
    expect([3, 5, 8].every(isRoundChoice)).toBe(true)
    expect(isRoundChoice(10)).toBe(false)
  })
})
