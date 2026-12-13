import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  DEFAULT_OPTIONS,
  KINDS,
  NETS,
  STUDY_MS,
  fits,
  fold,
  hasRowOfFour,
  isRight,
  kindsKey,
  makeRound,
  netStays,
  netsFor,
  playable,
  onTop,
  oppositeOf,
  readFoldOptions,
  roomPoints,
  touch,
  variants,
  views,
  writeFoldOptions,
  type Cell,
  type Cube,
  type FoldOptions,
  type Symbol,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 60 }, (_, i) => (i * 2654435761 + 13) >>> 0)

/*
  The cross, worked out by hand with paper:

      . A .
      B C D        C faces you; the rest fold away from you.
      . E .        A goes to the back, E to the front, B left, D right,
      . F .        and F, folded on past E, ends up underneath.

  Turn it so E faces you and D is on your right: C is on top.
*/
const CROSS: Cell[] = [
  [1, 1],
  [1, 0],
  [0, 1],
  [2, 1],
  [1, 2],
  [1, 3],
]
const crossCube = (): Cube => ({
  cells: CROSS,
  symbols: ['circle', 'ring', 'square', 'diamond', 'plus', 'cross'],
  normals: fold(CROSS)!,
})
// C, A, B, D, E, F in the drawing
const [C, A, B, D, E, F] = ['circle', 'ring', 'square', 'diamond', 'plus', 'cross'] as Symbol[]

describe('nets', () => {
  it('finds exactly the 11 cube nets among all shapes of six squares', () => {
    expect(NETS).toHaveLength(11)
  })
  it('six of them have four squares in a row, and shallow deals only those', () => {
    expect(NETS.filter(hasRowOfFour)).toHaveLength(6)
    expect(netsFor('shallow')).toHaveLength(6)
    expect(netsFor('mid')).toHaveLength(11)
    expect(netsFor('deep')).toHaveLength(11)
  })
  it('folds every net, however it is turned or flipped, to six different sides', () => {
    for (const net of NETS)
      for (const v of variants(net)) {
        const sides = fold(v)
        expect(sides).not.toBeNull()
        expect(new Set(sides!.map((s) => s.join(','))).size).toBe(6)
      }
  })
  it('refuses shapes that are not nets', () => {
    const row: Cell[] = [0, 1, 2, 3, 4, 5].map((x) => [x, 0])
    const block: Cell[] = [
      [0, 0],
      [1, 0],
      [2, 0],
      [0, 1],
      [1, 1],
      [2, 1],
    ]
    const square: Cell[] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
    ]
    expect(fold(row)).toBeNull()
    expect(fold(block)).toBeNull()
    expect(fold(square)).toBeNull()
  })
})

describe('the folded cross, as paper folds it', () => {
  const cube = crossCube()

  it('puts the right faces opposite each other', () => {
    expect(oppositeOf(cube, C)).toBe(F)
    expect(oppositeOf(cube, A)).toBe(E)
    expect(oppositeOf(cube, B)).toBe(D)
    expect(oppositeOf(cube, F)).toBe(C)
  })
  it('knows which faces touch', () => {
    expect(touch(cube, C, A)).toBe(true)
    expect(touch(cube, E, F)).toBe(true)
    expect(touch(cube, B, F)).toBe(true)
    expect(touch(cube, C, F)).toBe(false)
    expect(touch(cube, C, C)).toBe(false)
  })
  it('with the front face toward you and the next on your right, finds the top the way paper does', () => {
    expect(onTop(cube, E, D)).toBe(C)
    expect(onTop(cube, E, B)).toBe(F)
    expect(onTop(cube, D, E)).toBe(F)
  })
  it('draws it only the right way round', () => {
    expect(fits(cube, { top: C, left: E, right: D })).toBe(true)
    expect(fits(cube, { top: C, left: D, right: E })).toBe(false)
    expect(fits(cube, { top: C, left: E, right: B })).toBe(false)
    expect(fits(cube, { top: C, left: F, right: D })).toBe(false)
  })
})

describe('every way to draw a cube', () => {
  it('is 24 drawings per cube, each three touching faces, and never the mirror of one', () => {
    for (const net of NETS) {
      const cube: Cube = { cells: net, symbols: ['circle', 'ring', 'square', 'diamond', 'plus', 'cross'], normals: fold(net)! }
      const all = views(cube)
      expect(all).toHaveLength(24)
      for (const v of all) {
        expect(touch(cube, v.top, v.left) && touch(cube, v.top, v.right) && touch(cube, v.left, v.right)).toBe(true)
        expect(fits(cube, { top: v.top, left: v.right, right: v.left })).toBe(false)
        // The drawing and the on-top question agree: front left toward you, front right on your right
        expect(onTop(cube, v.left, v.right)).toBe(v.top)
      }
    }
  })
})

describe('options', () => {
  it('defaults to every kind of question and 20 seconds to answer', () => {
    expect(readFoldOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(DEFAULT_OPTIONS).toEqual({ kinds: [...KINDS], time: 20 })
    expect(kindsKey(KINDS)).toBe('otpc')
  })
  it('reads its own choices back and drops anything else', () => {
    const o: FoldOptions = { kinds: ['touch', 'cube'], time: 30 }
    expect(readFoldOptions(writeFoldOptions(o))).toEqual(o)
    expect(readFoldOptions({ kinds: 'cpt', time: '15' })).toEqual({ kinds: ['touch', 'top', 'cube'], time: 15 })
    expect(readFoldOptions({ kinds: 'o', time: '10' })).toEqual({ kinds: ['opposite'], time: 20 })
    expect(readFoldOptions({ kinds: 'xyz', time: '12' })).toEqual(DEFAULT_OPTIONS)
    expect(readFoldOptions({ kinds: '', time: '' })).toEqual(DEFAULT_OPTIONS)
  })
  it('keeps which cube for Deep: above it that kind drops out, and if it was the only one, every other kind comes on', () => {
    const o: FoldOptions = { kinds: ['touch', 'cube'], time: 20 }
    expect(playable('deep', o)).toEqual(o)
    expect(playable('mid', o).kinds).toEqual(['touch'])
    expect(playable('shallow', { kinds: ['cube'], time: 20 }).kinds).toEqual(['opposite', 'touch', 'top'])
  })
})

describe('dealing a round', () => {
  it('is the same for the same seed, depth and choices, on every phone', () => {
    expect(makeRound('mid', 42)).toEqual(makeRound('mid', 42))
    expect(makeRound('mid', 42)).not.toEqual(makeRound('mid', 43))
  })
  it('puts six different symbols on a real net, from the depth’s nets', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS) {
        const { cube } = makeRound(depth, seed)
        expect(new Set(cube.symbols).size).toBe(6)
        expect(fold(cube.cells)).toEqual(cube.normals)
        if (depth === 'shallow') expect(hasRowOfFour(cube.cells)).toBe(true)
      }
  })
  it('asks every kind of question across a match, and only the kinds chosen', () => {
    const seen = new Set(SEEDS.map((s) => makeRound('deep', s).question.kind))
    expect(seen).toEqual(new Set(KINDS))
    for (const depth of ['shallow', 'mid'] as const) {
      const easier = new Set(SEEDS.map((s) => makeRound(depth, s).question.kind))
      expect(easier).toEqual(new Set(['opposite', 'touch', 'top']))
    }
    const only: FoldOptions = { kinds: ['touch'], time: 15 }
    expect(new Set(SEEDS.map((s) => makeRound('mid', s, only).question.kind))).toEqual(new Set(['touch']))
  })
  it('always has exactly one right answer among the choices', () => {
    for (const depth of DEPTHS)
      for (const kind of KINDS)
        for (const seed of SEEDS.slice(0, 25)) {
          const { cube, question: q } = makeRound(depth, seed, { kinds: [kind], time: 15 })
          if (q.kind === 'opposite') {
            expect(q.choices).toHaveLength(5)
            expect(q.choices).not.toContain(q.of)
            expect(q.choices.filter((s) => s === oppositeOf(cube, q.of))).toEqual([q.answer])
          } else if (q.kind === 'touch') {
            expect(q.a).not.toBe(q.b)
            expect(q.answer).toBe(touch(cube, q.a, q.b) ? 'yes' : 'no')
          } else if (q.kind === 'top') {
            expect(touch(cube, q.front, q.right)).toBe(true)
            expect(q.choices).toHaveLength(4)
            expect(new Set(q.choices).size).toBe(4)
            expect(q.choices).toContain(q.answer)
            expect(q.answer).toBe(onTop(cube, q.front, q.right))
          } else {
            expect(q.choices).toHaveLength(4)
            const keys = q.choices.map((v) => `${v.top}${v.left}${v.right}`)
            expect(new Set(keys).size).toBe(4)
            expect(q.choices.map((v) => fits(cube, v))).toEqual(q.choices.map((_, i) => i === q.answer))
            // The mirror of the right drawing is always one of the wrong ones
            const real = q.choices[q.answer]
            expect(keys).toContain(`${real.top}${real.right}${real.left}`)
          }
        }
  })
  it('answers yes and no about as often as each other', () => {
    const yes = SEEDS.filter((s) => makeRound('mid', s, { kinds: ['touch'], time: 15 }).question.answer === 'yes').length
    expect(yes).toBeGreaterThan(SEEDS.length * 0.25)
    expect(yes).toBeLessThan(SEEDS.length * 0.75)
  })
  it('checks an answer as it travels', () => {
    const { question } = makeRound('mid', 7, { kinds: ['cube'], time: 15 })
    expect(isRight(question, String(question.answer))).toBe(true)
    expect(isRight(question, String((Number(question.answer) + 1) % 4))).toBe(false)
  })
})

describe('depth and scoring', () => {
  it('keeps the net up at Shallow, and gives less time to study the deeper it goes', () => {
    expect(netStays('shallow')).toBe(true)
    expect(netStays('mid') || netStays('deep')).toBe(false)
    expect(STUDY_MS.mid).toBeGreaterThan(STUDY_MS.deep)
    expect(STUDY_MS.deep).toBeGreaterThanOrEqual(9000)
  })
  it('scores a right answer 10, with up to 3 more for speed in a room', () => {
    expect(roomPoints(true, 0, 15000)).toBe(13)
    expect(roomPoints(true, 15000, 15000)).toBe(10)
    expect(roomPoints(false, 0, 15000)).toBe(0)
  })
})
