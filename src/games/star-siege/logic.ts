import type { Depth } from '../../store/settings'
import { dice } from '../buzz-rush/tools'
import { PUZZLE_KINDS, makePuzzle, type Puzzle, type PuzzleKind } from './puzzles'

/*
  Star Siege: rooms only. Everyone starts with ten stars and gets the same logic puzzle at
  the same time. The first right answer takes a star from every rival still in and ends the
  puzzle. A wrong answer costs a star, which goes to nobody, and locks its player out of
  that puzzle. Without stars a player is out: they can solve along, but move nothing.

  A match is a set number of puzzles, and the most stars wins; it ends sooner once only one
  player is still in.
*/

export const START_STARS = 10

/** Puzzles in a match */
export const ROUND_CHOICES = [8, 12, 16] as const
export const DEFAULT_ROUNDS = 12

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/** The clock on each puzzle */
export const PUZZLE_MS: Record<Depth, number> = { shallow: 60000, mid: 75000, deep: 90000 }

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- A match's puzzles ---------- */

/** The kind of a match's puzzle, counted from 0: all six come round before one repeats, and never the same twice running */
export function kindAt(seed: number, index: number): PuzzleKind {
  const d = dice(seed ^ 0x57a2)
  let bag: PuzzleKind[] = []
  let last: PuzzleKind | undefined
  for (let left = index; ; left -= PUZZLE_KINDS.length) {
    do bag = d.shuffle(PUZZLE_KINDS)
    while (bag[0] === last)
    if (left < PUZZLE_KINDS.length) return bag[left]
    last = bag[bag.length - 1]
  }
}

/** A match's puzzle, counted from 0, the same on every phone from the match's one seed */
export const puzzleAt = (depth: Depth, seed: number, index: number): Puzzle => makePuzzle(depth, kindAt(seed, index), (seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0)

/* ---------- Stars ---------- */

export interface Siege {
  /** Stars by player; at 0 they are out */
  stars: Record<string, number>
  /** Who has answered this puzzle wrong */
  locked: string[]
}

export const startSiege = (players: readonly string[]): Siege => ({ stars: Object.fromEntries(players.map((id) => [id, START_STARS])), locked: [] })

export const standing = (s: Pick<Siege, 'stars'>) => Object.keys(s.stars).filter((id) => s.stars[id] > 0)

/** With one player still in, nobody is left to raid */
export const isOver = (s: Pick<Siege, 'stars'>) => standing(s).length <= 1

export interface Turn {
  siege: Siege
  /** What this answer gained or lost its player */
  change: number
  /** Whoever it put out */
  out: string[]
  /** The puzzle is over: solved, or everyone still in has missed it */
  done: boolean
}

/** Takes one answer in the order it arrived, or null when it does not count: from someone out, locked out, or unknown */
export function takeAnswer(s: Siege, id: string, right: boolean): Turn | null {
  const mine = s.stars[id] ?? 0
  if (mine <= 0 || s.locked.includes(id)) return null
  if (right) {
    const rivals = standing(s).filter((x) => x !== id)
    const stars = { ...s.stars, [id]: mine + rivals.length }
    for (const x of rivals) stars[x]--
    return { siege: { ...s, stars }, change: rivals.length, out: rivals.filter((x) => stars[x] === 0), done: true }
  }
  const siege = { stars: { ...s.stars, [id]: mine - 1 }, locked: [...s.locked, id] }
  return { siege, change: -1, out: mine === 1 ? [id] : [], done: isOver(siege) || allLocked(siege) }
}

/** Whether nobody still in can answer this puzzle any more */
export const allLocked = (s: Siege) => standing(s).every((id) => s.locked.includes(id))

/** On to the next puzzle: everyone may answer again */
export const unlock = (s: Siege): Siege => ({ ...s, locked: [] })

/** Someone left the room for good: their stars go with them */
export const leave = (s: Siege, id: string): Siege => (s.stars[id] ? { ...s, stars: { ...s.stars, [id]: 0 } } : s)
