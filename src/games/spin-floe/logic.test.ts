import { describe, expect, it } from 'vitest'
import { FACES, MIN_GAP_MS, PER_CHOICES, RANGE, ROUND_MS, SIDE, TURN_MS, bounceWave, isRight, makeCube, pickKind, pickPoints, readSpinOptions, spinAt, spinPoints, toCss } from './logic'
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

describe('drift', () => {
  const cubes = Array.from({ length: 400 }, (_, i) => makeCube('mid', (i * 2654435761) >>> 0, 4))

  it('bounces between -1 and 1 like a ball between walls', () => {
    expect(bounceWave(0)).toBe(0)
    expect(bounceWave(1)).toBe(1)
    expect(bounceWave(2)).toBe(0)
    expect(bounceWave(3)).toBe(-1)
    expect(bounceWave(-1)).toBe(-1)
    expect(bounceWave(0.5)).toBeCloseTo(0.5)
    expect(bounceWave(1.5)).toBeCloseTo(0.5)
  })

  it('stays inside the sea, and every turn is a whole rotation', () => {
    for (const cube of cubes.slice(0, 40)) {
      for (let ms = 0; ms < ROUND_MS * 2; ms += 137) {
        const s = spinAt(cube, ms)
        for (const v of [s.x, s.y, s.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-9)
        expect(Math.hypot(...s.q)).toBeCloseTo(1)
      }
    }
    expect(toCss(spinAt(cubes[0], 1234).q)).toMatch(/^rotate3d\(/)
  })

  it('turns a new face to the players at every bounce, never two bounces too close', () => {
    for (const cube of cubes) {
      const b = cube.motion.bounces
      b.forEach((x, i) => {
        expect(x.face).toBe(cube.order[(i + 1) % 6])
        expect(x.turn).toBeGreaterThan(0)
        expect(x.turn).toBeLessThanOrEqual(TURN_MS)
        if (i > 0) expect(x.at - b[i - 1].at).toBeGreaterThanOrEqual(MIN_GAP_MS)
        if (b[i + 1]) expect(x.at + x.turn).toBeLessThan(b[i + 1].at)
      })
      // Settled after a turn, the face that bounce brought round is at the front
      const settled = spinAt(cube, b[2].at + b[2].turn + 1)
      expect(settled.front).toBe(b[2].face)
      expect(settled.turn).toBe(0)
    }
  })

  it('shows every face well inside a round', () => {
    for (const cube of cubes) {
      expect(cube.motion.lapMs).toBeLessThan(18000)
      const seen = new Set<string>()
      for (let ms = 0; ms <= cube.motion.lapMs; ms += 50) seen.add(spinAt(cube, ms).front)
      expect(seen.size).toBe(6)
    }
  })

  it('keeps bouncing long after the clock, for a round held up by buzzes', () => {
    for (const cube of cubes.slice(0, 20)) expect(cube.motion.bounces[cube.motion.bounces.length - 1].at).toBeGreaterThan(ROUND_MS * 3)
  })

  it('drifts the same way on every phone', () => {
    const a = makeCube('deep', 4242, 6)
    const b = makeCube('deep', 4242, 6)
    expect(spinAt(a, 7777)).toEqual(spinAt(b, 7777))
  })

  it('scores the full 150 until every face has been shown, then less', () => {
    const cube = cubes[0]
    expect(spinPoints(cube, cube.motion.lapMs - 1)).toBe(150)
    expect(spinPoints(cube, ROUND_MS)).toBe(100)
  })
})

describe('answers and options', () => {
  it('gives a second heaviest face half, and any lighter one nothing', () => {
    for (let s = 0; s < 60; s++) {
      const cube = makeCube('mid', s * 7919, 4)
      const sums = [...new Set(cube.faces.map((f) => f.sum))].sort((a, b) => b - a)
      for (const f of cube.faces) {
        const kind = f.sum === sums[0] ? 'right' : f.sum === sums[1] ? 'close' : 'miss'
        expect(pickKind(cube, 'face', f.id)).toBe(kind)
        expect(pickPoints(cube, 'face', f.id, null, 0)).toBe({ right: 150, close: 75, miss: 0 }[kind])
        // With totals asked for, the face alone earns nothing
        expect(pickKind(cube, 'total', f.id, f.sum)).toBe(kind)
        expect(pickPoints(cube, 'total', f.id, f.sum + 1, 0)).toBe(0)
      }
    }
  })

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
