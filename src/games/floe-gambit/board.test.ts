import { describe, expect, it } from 'vitest'
import { dice } from '../buzz-rush/tools'
import { COLS, ROWS, aheadOf, bestMove, canMove, countOf, moved, movesOf, reaches, rivalOf, startPosition, winOf, type Piece, type Position, type Rank, type Side } from './board'

/** A board from pieces at [column, row] */
const put = (...ps: [Side, Rank, number, number][]): Position => {
  const b: (Piece | null)[] = Array(COLS * ROWS).fill(null)
  for (const [side, rank, c, r] of ps) b[r * COLS + c] = { side, rank }
  return b
}
const at = (c: number, r: number) => r * COLS + c
const spots = (p: Position, c: number, r: number) => reaches(p, at(c, r)).map((i) => `${i % COLS},${Math.floor(i / COLS)}`).sort()

describe('moves', () => {
  it('starts even: each side sees the same from its own end', () => {
    const p = startPosition()
    expect(p.filter(Boolean)).toHaveLength(8)
    p.forEach((x, i) => {
      const y = p[p.length - 1 - i]
      expect(y).toEqual(x && { side: rivalOf(x.side), rank: x.rank })
    })
    expect(movesOf(p, 0)).toHaveLength(movesOf(p, 1).length)
    expect(winOf(p)).toBeNull()
  })
  it('moves each rank its own way', () => {
    expect(spots(put([0, 'leader', 1, 3]), 1, 3)).toEqual(['0,2', '0,3', '0,4', '1,2', '1,4', '2,2', '2,3', '2,4'])
    expect(spots(put([0, 'glider', 1, 3]), 1, 3)).toEqual(['0,3', '1,1', '1,2', '1,4', '1,5', '2,3', '3,3'])
    expect(spots(put([0, 'skater', 1, 3]), 1, 3)).toEqual(['0,2', '0,4', '2,2', '2,4', '3,1', '3,5'])
    expect(spots(put([0, 'hopper', 1, 3]), 1, 3)).toEqual(['0,1', '0,5', '2,1', '2,5', '3,2', '3,4'])
    expect(reaches(put(), 5)).toEqual([])
  })
  it('stops sliders at others, takes rivals, and never friends', () => {
    const p = put([0, 'glider', 1, 3], [1, 'skater', 1, 4], [0, 'hopper', 2, 3], [1, 'leader', 1, 5])
    expect(spots(p, 1, 3)).toEqual(['0,3', '1,1', '1,2', '1,4'])
    expect(canMove(p, 0, { from: at(1, 3), to: at(1, 5) })).toBe(false)
    expect(canMove(p, 1, { from: at(1, 3), to: at(1, 4) })).toBe(false)
    const q = moved(p, { from: at(1, 3), to: at(1, 4) })
    expect([countOf(q, 0), countOf(q, 1), countOf(p, 1)]).toEqual([2, 1, 2])
    // The hopper goes over whatever is between
    expect(spots(put([0, 'hopper', 1, 0], [1, 'glider', 1, 1], [0, 'skater', 2, 1]), 1, 0)).toEqual(['0,2', '2,2', '3,1'])
  })
  it('is won by taking the leader, or the leader reaching the far row; no other penguin wins there', () => {
    expect(winOf(put([0, 'leader', 0, 0], [1, 'glider', 0, 3]))).toEqual({ side: 0, how: 'taken' })
    expect(winOf(put([1, 'leader', 0, 4]))).toEqual({ side: 1, how: 'taken' })
    expect(winOf(put([0, 'leader', 2, 6], [1, 'leader', 0, 5]))).toEqual({ side: 0, how: 'edge' })
    expect(winOf(put([0, 'leader', 2, 4], [1, 'leader', 0, 0]))).toEqual({ side: 1, how: 'edge' })
    expect(winOf(put([0, 'leader', 2, 1], [1, 'leader', 0, 5], [0, 'hopper', 3, 6]))).toBeNull()
  })
  it('takes at least four moves running to win from the start', () => {
    let seen = new Set([JSON.stringify(startPosition())])
    for (let n = 1; n <= 3; n++) {
      const next = new Set<string>()
      for (const s of seen)
        for (const m of movesOf(JSON.parse(s), 0)) {
          const q = moved(JSON.parse(s), m)
          expect(winOf(q), `in ${n}`).toBeNull()
          next.add(JSON.stringify(q))
        }
      seen = next
    }
  })
  it('counts penguins when the questions run out', () => {
    expect(aheadOf(startPosition())).toBeNull()
    expect(aheadOf(put([0, 'leader', 0, 0], [1, 'leader', 0, 5], [1, 'hopper', 0, 4]))).toBe(1)
  })
})

describe('the computer’s move', () => {
  const d = () => dice(3)
  it('wins when it can', () => {
    const p = put([0, 'leader', 0, 0], [0, 'hopper', 1, 3], [1, 'leader', 2, 5], [1, 'glider', 1, 4])
    for (const ahead of [0, 1, 2]) expect(bestMove(p, 0, ahead, d())).toEqual({ from: at(1, 3), to: at(2, 5) })
    const q = put([0, 'leader', 0, 0], [1, 'leader', 3, 1])
    expect(winOf(moved(q, bestMove(q, 1, 1, d())!))).toEqual({ side: 1, how: 'edge' })
  })
  it('saves its leader when looking ahead', () => {
    // The glider would take the leader next, so taking the free skater with the skater loses
    const p = put([0, 'leader', 1, 1], [0, 'skater', 3, 0], [1, 'glider', 1, 3], [1, 'skater', 2, 1], [1, 'leader', 3, 6])
    const lost = moved(p, { from: at(3, 0), to: at(2, 1) })
    expect(movesOf(lost, 1).some((m) => winOf(moved(lost, m))?.side === 1)).toBe(true)
    const q = moved(p, bestMove(p, 0, 1, d())!)
    expect(movesOf(q, 1).some((m) => winOf(moved(q, m))?.side === 1)).toBe(false)
  })
  it('has nothing to say with no penguin to move', () => {
    expect(bestMove(put([1, 'leader', 0, 3]), 0, 1, d())).toBeNull()
  })
})
