import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import { flipLR, type Pattern } from '../buzz-rush/tools'
import { KINDS, blocksInSight, cornered, isRight, kindAt, questionAt, topShows, type Kind, type Question } from './questions'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const deal = <K extends Kind>(kind: K, n = 120) =>
  DEPTHS.flatMap((depth) => Array.from({ length: n }, (_, i) => ({ depth, q: questionAt(depth, 1000 + i * 7919, i, [kind]) as Extract<Question, { kind: K }> })))

/** All the places and turns a piece can take on an n by n sheet, worked out apart from the game's own code */
function placings(n: number, piece: Pattern): string[] {
  let pts = piece.map((c) => [c % n, Math.floor(c / n)])
  const out: string[] = []
  for (let t = 0; t < 4; t++) {
    pts = pts.map(([x, y]) => [-y, x])
    for (let dx = -2 * n; dx <= 2 * n; dx++)
      for (let dy = -2 * n; dy <= 2 * n; dy++) {
        const p = pts.map(([x, y]) => [x + dx, y + dy])
        if (p.every(([x, y]) => x >= 0 && y >= 0 && x < n && y < n)) out.push(p.map(([x, y]) => y * n + x).sort((a, b) => a - b).join())
      }
  }
  return out
}

describe('questions', () => {
  it('have four different choices and an answer among them', () => {
    for (const kind of KINDS)
      for (const { q } of deal(kind, 60)) {
        expect(new Set(q.choices.map((c) => JSON.stringify(c))).size).toBe(4)
        expect([0, 1, 2, 3].filter((i) => isRight(q, i))).toEqual([q.answer])
      }
  })
  it('spread the answer over all four places', () => {
    for (const kind of KINDS) {
      const all = deal(kind).map(({ q }) => q.answer)
      for (let i = 0; i < 4; i++) expect(all.filter((a) => a === i).length / all.length, `${kind} ${i}`).toBeGreaterThan(0.12)
    }
  })
  it('turn: only the answer is the shape turned', () => {
    for (const { q } of deal('turn')) {
      const same = q.choices.map((c) => placings(q.n, q.shape).includes(cornered(q.n, c).join()))
      expect(same.map((s, i) => (s ? i : -1)).filter((i) => i >= 0)).toEqual([q.answer])
      // Not the shape as shown, which would need no turning
      expect(q.choices[q.answer].join()).not.toBe(q.shape.join())
    }
  })
  it('gap: only the answer fills it, however it is turned', () => {
    for (const { q, depth } of deal('gap')) {
      const hole = [...q.hole].sort((a, b) => a - b).join()
      expect(q.choices.map((c, i) => (placings(q.n, c).includes(hole) ? i : -1)).filter((i) => i >= 0)).toEqual([q.answer])
      expect(new Set(q.choices.map((c) => c.length)).size).toBe(1)
      if (depth === 'shallow') expect(q.choices[q.answer]).toEqual(cornered(q.n, q.hole))
      if (depth === 'deep') expect(q.choices.some((c) => placings(q.n, flipLR(q.n, c)).includes(hole))).toBe(true)
    }
  })
  it('cube: only the answer can be rolled out onto the net', () => {
    // A cube as [top, bottom, front, back, left, right], rolled over the net square by square,
    // printing the face it lands on. Seen from above, so the net is printed face up: rolling
    // under a mirror is avoided by reading the net's other side, its columns flipped
    const roll = {
      e: ([t, b, f, k, l, r]: string[]) => [l, r, f, k, b, t],
      w: ([t, b, f, k, l, r]: string[]) => [r, l, f, k, t, b],
      n: ([t, b, f, k, l, r]: string[]) => [f, k, b, t, l, r],
      s: ([t, b, f, k, l, r]: string[]) => [k, f, t, b, l, r],
    }
    for (const { q } of deal('cube', 60)) {
      const net = new Map(q.cells.map(([x, y], i) => [`${-x},${y}`, q.symbols[i] as string]))
      const start = [...net.keys()][0]
      // Print onto a blank cube by rolling it over the net
      const faces = ['t', 'b', 'f', 'k', 'l', 'r']
      const got: Record<string, string> = {}
      const seen = new Set<string>()
      const go = (at: string, cube: string[]) => {
        if (seen.has(at)) return
        seen.add(at)
        got[cube[1]] = net.get(at)!
        const [x, y] = at.split(',').map(Number)
        for (const [d, nx, ny] of [['e', x + 1, y], ['w', x - 1, y], ['n', x, y - 1], ['s', x, y + 1]] as const) if (net.has(`${nx},${ny}`)) go(`${nx},${ny}`, roll[d](cube))
      }
      go(start, faces)
      const cube = faces.map((f) => got[f])
      expect(new Set(cube).size).toBe(6)
      // Every way to stand it: top, front and right as drawn
      const stands = new Set<string>()
      const walk = (c: string[]) => {
        const id = c.join()
        if (stands.has(id)) return
        stands.add(id)
        for (const f of Object.values(roll)) walk(f(c))
      }
      walk(cube)
      expect(stands.size).toBe(24)
      const seenFrom = new Set([...stands].map((s) => s.split(',')).map(([t, , f, , , r]) => `${t},${f},${r}`))
      expect(q.choices.map((v, i) => (seenFrom.has(`${v.top},${v.left},${v.right}`) ? i : -1)).filter((i) => i >= 0)).toEqual([q.answer])
    }
  })
  it('blocks: the count is right, some are hidden, and no stack is out of sight', () => {
    // Looks at the stacks along the viewing line, point by point
    const solid = (size: number, h: number[], x: number, y: number, z: number) => x >= 0 && y >= 0 && x < size && y < size && z < h[Math.floor(y) * size + Math.floor(x)]
    for (const { q } of deal('blocks', 60)) {
      expect(q.choices[q.answer]).toBe(q.heights.reduce((a, b) => a + b, 0))
      if (q.answer > 0) expect(q.choices).toContain(blocksInSight(q.size, q.heights))
      expect(blocksInSight(q.size, q.heights)).toBeLessThan(q.choices[q.answer])
      expect(Math.min(...q.choices)).toBeGreaterThan(0)
      q.heights.forEach((h, i) => {
        const [x, y] = [i % q.size, Math.floor(i / q.size)]
        const seen = [[0.3, 0.62], [0.62, 0.3]].some(([a, b]) => {
          for (let t = 0.01; t < 6; t += 0.02) if (solid(q.size, q.heights, x + a + t, y + b + t, h + t)) return false
          return true
        })
        expect(seen).toBe(topShows(q.size, q.heights, i))
        expect(seen).toBe(true)
      })
    }
  })
  it('asks every kind before any again, and never one twice running', () => {
    for (let seed = 1; seed < 40; seed++) {
      const ks = Array.from({ length: 24 }, (_, i) => kindAt(seed, i, KINDS))
      for (let i = 0; i < 24; i += 4) expect(new Set(ks.slice(i, i + 4)).size).toBe(4)
      expect(ks.every((k, i) => !i || k !== ks[i - 1])).toBe(true)
    }
    expect(kindAt(1, 9, ['cube'])).toBe('cube')
  })
  it('is the same from the same seed, and new every time', () => {
    for (const depth of DEPTHS) expect(questionAt(depth, 5, 3, KINDS)).toEqual(questionAt(depth, 5, 3, KINDS))
    expect(new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(questionAt('mid', 9, i, KINDS)))).size).toBe(30)
  })
})
