import type { Depth } from '../../store/settings'
import { aheadOf, canMove, moved, movesOf, startPosition, winOf, type Move, type Position, type Side } from './board'
import { MAX_QUESTIONS, MOVE_MS, pipAnswer, pipMove, type Time } from './logic'
import { isRight, questionAt, type Kind } from './questions'

/*
  A duel against Pip, step by step. Everything that can happen is a plain function from one
  state to the next: time passing, the player's answer, the player's move. The player is
  side 0 and Pip side 1.

  ask      both are working on question `i`
  move     the player answered first and picks a move
  pip      Pip answered first and is about to move
  between  the right answer stays up a moment
  over     somebody won, or the questions ran out
*/

export const ME: Side = 0
export const PIP: Side = 1

/** Once the player is out, Pip answers within this, so nobody sits and watches a clock */
export const HURRY_MS = 1500
/** Pip's answer shows this long before the move */
export const PIP_MOVE_MS = 1500
export const BETWEEN_MS = 2600
/** After your own move there is nothing new to read */
export const AFTER_MOVE_MS = 900

export type End = { winner: Side | null; how: 'taken' | 'edge' | 'count' }
/** How a question ended: who earned the move, a move not made in time, or nobody */
export type How = 'me' | 'pip' | 'late' | 'nobody' | 'time'

export interface Duel {
  depth: Depth
  seed: number
  time: Time
  kinds: readonly Kind[]
  board: Position
  i: number
  phase: 'ask' | 'move' | 'pip' | 'between' | 'over'
  /** Time gone in this phase */
  ms: number
  /** The player's choice on this question; a wrong one sits it out */
  pick: number | null
  /** When Pip answers, and whether rightly; pushed forward once the player is out */
  pip: { ms: number; right: boolean }
  pipOut: boolean
  how: How | null
  last: (Move & { side: Side }) | null
  end: End | null
}

export const questionOf = (d: Duel) => questionAt(d.depth, d.seed, d.i, d.kinds)

function ask(d: Duel, i: number): Duel {
  // No answer in time is the same as a wrong one that never comes
  const pip = pipAnswer(d.depth, d.seed, i, d.time) ?? { ms: d.time * 1000 + 1, right: false }
  return { ...d, i, phase: 'ask', ms: 0, pick: null, pip, pipOut: false, how: null }
}

export const newDuel = (depth: Depth, seed: number, time: Time, kinds: readonly Kind[]): Duel =>
  ask({ depth, seed, time, kinds, board: startPosition(), i: 0, phase: 'ask', ms: 0, pick: null, pip: { ms: 0, right: false }, pipOut: false, how: null, last: null, end: null }, 0)

const settle = (d: Duel, how: How, ms = 0): Duel => ({ ...d, phase: 'between', ms, how })

function make(d: Duel, side: Side, m: Move): Duel {
  const board = moved(d.board, m)
  const win = winOf(board)
  const next = { ...d, board, last: { ...m, side } }
  if (win) return { ...next, phase: 'over', ms: 0, how: side === ME ? 'me' : 'pip', end: { winner: win.side, how: win.how } }
  return side === ME ? settle(next, 'me', BETWEEN_MS - AFTER_MOVE_MS) : settle(next, 'pip', BETWEEN_MS - AFTER_MOVE_MS)
}

/** The player's answer. One each question */
export function answer(d: Duel, choice: number): Duel {
  if (d.phase !== 'ask' || d.pick !== null) return d
  if (isRight(questionOf(d), choice)) {
    const next = { ...d, pick: choice }
    return movesOf(d.board, ME).length ? { ...next, phase: 'move', ms: 0, how: 'me' } : settle(next, 'me')
  }
  if (d.pipOut) return settle({ ...d, pick: choice }, 'nobody')
  return { ...d, pick: choice, pip: { ...d.pip, ms: Math.min(d.pip.ms, d.ms + HURRY_MS) } }
}

export const move = (d: Duel, m: Move): Duel => (d.phase === 'move' && canMove(d.board, ME, m) ? make(d, ME, m) : d)

/** Time passes. Small steps: one step crosses at most one change */
export function tick(d: Duel, dt: number): Duel {
  const n = { ...d, ms: d.ms + dt }
  switch (d.phase) {
    case 'ask':
      if (!n.pipOut && n.ms >= n.pip.ms) {
        if (n.pip.right) return { ...n, phase: 'pip', ms: 0, how: 'pip' }
        return n.pick !== null ? settle({ ...n, pipOut: true }, 'nobody') : { ...n, pipOut: true }
      }
      return n.ms >= n.time * 1000 ? settle(n, 'time') : n
    case 'move':
      return n.ms >= MOVE_MS ? settle(n, 'late') : n
    case 'pip': {
      if (n.ms < PIP_MOVE_MS) return n
      const m = pipMove(d.depth, d.seed, d.i, d.board, PIP)
      return m ? make(n, PIP, m) : settle(n, 'pip')
    }
    case 'between':
      if (n.ms < BETWEEN_MS) return n
      return d.i + 1 >= MAX_QUESTIONS ? { ...n, phase: 'over', end: { winner: aheadOf(d.board), how: 'count' } } : ask(n, d.i + 1)
    case 'over':
      return d
  }
}
