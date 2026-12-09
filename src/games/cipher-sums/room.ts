import { z } from 'zod'
import { MAX_ROOM, NAME_MAX, clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { CHAIN, LETTERS, lettersOf, type Chain, type Guess } from './logic'

/* What Cipher Sums shares through a room, and the checks every phone runs on it */

/** Grace for progress still on its way when the clock runs out */
export const LATE_MS = 1500
/** How long the ranking and the key stay up before the next round */
export const REVEAL_MS = 10000

export const resultSchema = z.object({
  /** Kept with the result, so someone who left before the reveal still shows by name */
  name: z.string().max(NAME_MAX),
  cracked: z.number().int().min(0).max(CHAIN),
  points: z.number().int().min(0).max(1000),
  /** How long it took to crack that many, for the ranking; null when none were */
  ms: z.number().int().min(0).max(600000).nullable(),
})
export type Result = z.infer<typeof resultSchema>

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  /** Players who are done: every sum cracked, or stopped */
  answered: z.array(clientId).max(MAX_ROOM),
  reveal: z.object({ results: z.record(clientId, resultSchema) }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

/**
 * A player's progress: the digits they put on every letter of the sums they have cracked,
 * sent each time one checks out, and once more if they stop. The host checks the digits
 * against the key before any of it counts
 */
export const progressSchema = z.object({
  round: z.number().int().min(1).max(99),
  seed: z.number().int().min(0).max(0xffffffff),
  guess: z.record(z.string().regex(new RegExp(`^[${LETTERS}]$`)), z.number().int().min(0).max(9)),
  done: z.boolean(),
})

export const firstBoard = (): Board => ({ seed: newSeed(), answered: [], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/** How many sums in a row, from the first, a guess has every letter of right */
export function crackedBy(chain: Chain, guess: Readonly<Guess>): number {
  let n = 0
  while (n < CHAIN && lettersOf(chain.sums[n]).every((l) => guess[l] === chain.key[l])) n++
  return n
}

/** Most sums cracked first, quickest among equals; then everyone who cracked none, in name order */
export function ranked(results: Record<string, Result>): [string, Result][] {
  const far = Number.MAX_SAFE_INTEGER
  return Object.entries(results).sort(([, a], [, b]) => b.cracked - a.cracked || (a.ms ?? far) - (b.ms ?? far) || a.name.localeCompare(b.name))
}
