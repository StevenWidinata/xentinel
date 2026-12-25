import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'
import { bestMove, countOf, movesOf, type Move, type Position, type Side } from './board'
import { KINDS, type Kind } from './questions'

/*
  Floe Gambit: a duel on ice where every move is earned. Both players get the same spatial
  question at once; the first right answer moves a penguin, and a wrong one sits that
  question out. The board and its moves are in board.ts, the questions in questions.ts.
  Here are the choices, the clocks, the scoring, and the rival Pip plays alone.
*/

/* ---------- Options ---------- */

const LETTER: Record<Kind, string> = { turn: 't', cube: 'c', gap: 'g', blocks: 'b' }

/** Seconds to answer a question */
export const TIME_CHOICES = [20, 30, 45] as const
export type Time = (typeof TIME_CHOICES)[number]
/** Duels in a match */
export const ROUND_CHOICES = [1, 3, 5] as const
export const DEFAULT_ROUNDS = 1
export const isRoundChoice = (n: number): n is (typeof ROUND_CHOICES)[number] => (ROUND_CHOICES as readonly number[]).includes(n)

export interface GambitOptions {
  kinds: Kind[]
  time: Time
}
export const DEFAULT_OPTIONS: GambitOptions = { kinds: [...KINDS], time: 30 }

/** "tcgb": the kinds in a short, fixed order */
export const kindsKey = (kinds: readonly Kind[]) =>
  KINDS.filter((k) => kinds.includes(k))
    .map((k) => LETTER[k])
    .join('')

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults; there is always at least one kind */
export function readGambitOptions(raw: Partial<Record<string, string | null>> | undefined): GambitOptions {
  const k = raw?.kinds
  return {
    kinds: k && /^[tcgb]{1,4}$/.test(k) ? KINDS.filter((x) => k.includes(LETTER[x])) : [...KINDS],
    time: TIME_CHOICES.find((n) => String(n) === raw?.time) ?? DEFAULT_OPTIONS.time,
  }
}
export const writeGambitOptions = (o: GambitOptions): Record<string, string> => ({ kinds: kindsKey(o.kinds), time: String(o.time) })

/* ---------- Clocks and length ---------- */

/** The time to make an earned move; after it, the move is lost */
export const MOVE_MS = 20000
/** A duel nobody has won after this many questions goes to whoever has more penguins left */
export const MAX_QUESTIONS = 30

/* ---------- Scoring ---------- */

export const WIN_POINTS = 10
export const LEVEL_POINTS = 4

/** 10 for a duel won and 1 for each penguin still standing; 4 for a level one, nothing for a lost one */
export function pointsFor(p: Position, side: Side, winner: Side | null): number {
  if (winner === null) return LEVEL_POINTS
  return winner === side ? WIN_POINTS + countOf(p, side) : 0
}

/* ---------- Pip, the rival ---------- */

interface Rival {
  /** How many earned moves Pip looks past the one being made */
  ahead: number
  /** How often Pip plays any old move instead */
  slips: number
  /** How often Pip's answer is right */
  right: number
  /** Seconds Pip takes, at least and at most */
  takes: readonly [number, number]
}
export const RIVALS: Record<Depth, Rival> = {
  shallow: { ahead: 0, slips: 0.35, right: 0.6, takes: [12, 24] },
  mid: { ahead: 1, slips: 0.1, right: 0.75, takes: [9, 20] },
  deep: { ahead: 2, slips: 0, right: 0.88, takes: [8, 17] },
}

/** When Pip answers question i, and whether rightly. Pip never answers after the time is up: that is a pass */
export function pipAnswer(depth: Depth, seed: number, i: number, time: Time): { ms: number; right: boolean } | null {
  const d = dice((seed ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0)
  const { right, takes } = RIVALS[depth]
  const ms = Math.round((takes[0] + d.next() * (takes[1] - takes[0])) * 1000)
  const ok = d.chance(right)
  return ms < time * 1000 ? { ms, right: ok } : null
}

/** The move Pip makes on question i */
export function pipMove(depth: Depth, seed: number, i: number, p: Position, side: Side): Move | null {
  const d = dice((seed ^ Math.imul(i + 1, 0xc2b2ae35)) >>> 0)
  const { ahead, slips } = RIVALS[depth]
  const all = movesOf(p, side)
  return all.length && d.chance(slips) ? d.pick(all) : bestMove(p, side, ahead, d)
}
