import { describe, expect, it } from 'vitest'
import { DIRS, MAX_MOVES, distances, isOpen, makeMaze, route, step } from './logic'
import { LATE_MS, answerSchema, boardSchema, firstBoard, ranked, scoreWalk, type Result } from './room'

const maze = makeMaze('mid', 21)
const ROUND = 60000
const way = route(maze, maze.start, maze.exit)
const out = way
  .slice(1)
  .map((cell, i) => DIRS.find((d) => step(maze.size, way[i], d) === cell)!)
  .join('')
const wall = DIRS.find((d) => !isOpen(maze, maze.start, d))!

describe('what travels through a room', () => {
  it('takes a walk, for a round and seed, even one that never moved', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: out }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: '' }).success).toBe(true)
  })
  it('throws out other letters, other types and endless walks', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: 'NX' }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: 'N\n' }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: ['N'] }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 21, moves: 'N'.repeat(MAX_MOVES + 1) }).success).toBe(false)
  })
  it('starts every match on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect(b.answered).toEqual([])
    expect(b.reveal).toBeNull()
  })
})

describe('scoring a walk', () => {
  it('replays it: 10 for getting out, less a point a bump, whatever the time', () => {
    expect(scoreWalk('shallow', maze, { moves: out, ms: 4000 }, ROUND, 'Ana')).toEqual({ name: 'Ana', reached: true, bumps: 0, away: 0, points: 10, ms: 4000 })
    expect(scoreWalk('shallow', maze, { moves: wall + wall + out, ms: 50000 }, ROUND, 'Ana')).toMatchObject({ bumps: 2, points: 8 })
    expect(scoreWalk('mid', maze, { moves: wall + wall + out, ms: 50000 }, ROUND, 'Ana')).toMatchObject({ bumps: 2, points: 9 })
    expect(scoreWalk('shallow', maze, { moves: wall.repeat(30) + out, ms: 4000 }, ROUND, 'Ana').points).toBe(2)
  })
  it('gives nothing for a walk still inside, and says how far it had to go', () => {
    expect(scoreWalk('shallow', maze, { moves: wall + out.slice(0, -2), ms: ROUND }, ROUND, 'Budi')).toEqual({ name: 'Budi', reached: false, bumps: 1, away: 2, points: 0, ms: ROUND })
  })
  it('counts nothing sent, a walk that goes on past the exit, and one past the grace, as nothing', () => {
    const none = { name: 'Cita', reached: false, bumps: 0, away: distances(maze, maze.exit)[maze.start], points: 0, ms: null }
    expect(scoreWalk('shallow', maze, undefined, ROUND, 'Cita')).toEqual(none)
    expect(scoreWalk('shallow', maze, { moves: out + 'N', ms: 100 }, ROUND, 'Cita')).toEqual(none)
    expect(scoreWalk('shallow', maze, { moves: out, ms: ROUND + LATE_MS + 1 }, ROUND, 'Cita')).toEqual(none)
    expect(scoreWalk('shallow', maze, { moves: out, ms: ROUND + 1000 }, ROUND, 'Cita').reached).toBe(true)
  })
})

describe('the ranking', () => {
  it('puts fewest bumps first, then the quicker, then the closest to the exit, then nothing sent', () => {
    const r = (name: string, reached: boolean, bumps: number, away: number, ms: number | null): Result => ({ name, reached, bumps, away, points: 0, ms })
    const order = ranked({
      still: r('Ana', false, 0, 12, 60000),
      late: r('Eka', false, 0, 12, null),
      bumpy: r('Budi', true, 4, 0, 5000),
      slow: r('Cita', true, 1, 0, 40000),
      quick: r('Dewi', true, 1, 0, 20000),
      near: r('Fajar', false, 9, 2, 60000),
      absent: r('Bayu', false, 0, 12, null),
    }).map(([id]) => id)
    expect(order).toEqual(['quick', 'slow', 'bumpy', 'near', 'still', 'absent', 'late'])
  })
})
