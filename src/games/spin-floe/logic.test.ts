import { describe, expect, it } from 'vitest'
import { FACES, PER_CHOICES, RANGE, SIDE, STEP_MS, DWELL_MS, facing, isRight, makeCube, readSpinOptions, spinAt, toCss } from './logic'
import type { Depth } from '../../store/settings'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const OPP: Record<string, string> = { front: 'back', back: 'front', left: 'right', right: 'left', top: 'bottom', bottom: 'top' }

describe('makeCube', () => {
  for (const depth of DEPTHS) {
    for (const per of PER_CHOICES) {
      it(`${depth}, ${per} per face: one heaviest face, close runner-up, numbers in range`, () => {
        const [lo, hi] = RANGE[depth]
        for (let seed = 0; seed < 1500; seed++) {
          const cube = makeCube(depth, seed * 2654435761, per)
          expect(cube.faces.map((f) => f.id)).toEqual(FACES)
          for (const f of cube.faces) {
            expect(f.nums.length).toBe(per)
            expect(f.nums.every((n) => Number.isInteger(n) && n >= lo && n <= hi)).toBe(true)
            expect(f.sum).toBe(f.nums.reduce((a, b) => a + b, 0))
          }
          const sums = cube.faces.map((f) => f.sum).sort((a, b) => b - a)
          expect(sums[0] - sums[1]).toBeGreaterThanOrEqual(1)
          expect(sums[0] - sums[1]).toBeLessThanOrEqual(Math.max(2, Math.ceil(hi / 3)))
          expect(cube.faces.find((f) => f.id === cube.winner)!.sum).toBe(sums[0])
          // A lap shows every face once, and never turns a face straight to its far side
          expect([...cube.order].sort()).toEqual([...FACES].sort())
          cube.order.forEach((f, i) => expect(OPP[SIDE[f]]).not.toBe(SIDE[cube.order[(i + 1) % 6]]))
        }
      })
    }
  }

  it('deals the same cube from the same seed', () => {
    expect(makeCube('mid', 99, 6)).toEqual(makeCube('mid', 99, 6))
  })
})

describe('spin', () => {
  it('rests on each face of the lap in turn, then loops', () => {
    const cube = makeCube('mid', 7, 4)
    for (let i = 0; i < 12; i++) {
      const s = spinAt(cube.order, i * STEP_MS + DWELL_MS / 2)
      expect(s.front).toBe(cube.order[i % 6])
      expect(s.turn).toBe(0)
      expect(s.q).toEqual(facing(cube.order[i % 6]))
    }
  })
  it('turns smoothly between faces', () => {
    const cube = makeCube('mid', 7, 4)
    const mid = spinAt(cube.order, DWELL_MS + 300)
    expect(mid.turn).toBeCloseTo(0.5)
    expect(Math.hypot(...mid.q)).toBeCloseTo(1)
    expect(toCss(mid.q)).toMatch(/^rotate3d\(/)
  })
})

describe('answers and options', () => {
  it('needs the face, and in total mode its total too', () => {
    const cube = makeCube('shallow', 3, 4)
    const win = cube.faces.find((f) => f.id === cube.winner)!
    const other = FACES.find((f) => f !== cube.winner)!
    expect(isRight(cube, 'face', win.id)).toBe(true)
    expect(isRight(cube, 'face', other)).toBe(false)
    expect(isRight(cube, 'total', win.id, win.sum)).toBe(true)
    expect(isRight(cube, 'total', win.id, win.sum + 1)).toBe(false)
  })
  it('reads options, falling back to defaults', () => {
    expect(readSpinOptions({ per: '9', answer: 'total' })).toEqual({ per: 9, answer: 'total' })
    expect(readSpinOptions({ per: '5', answer: 'x' })).toEqual({ per: 4, answer: 'face' })
    expect(readSpinOptions(undefined)).toEqual({ per: 4, answer: 'face' })
  })
})
