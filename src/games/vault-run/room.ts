import { z } from 'zod'
import { NAME_MAX, type RoomState, type Team } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { JAM_MS, opens, pointsFor, type Lock } from './logic'

/*
  Vault Run in a room: two teams race through the same vault, or one team races the clock.
  Every teammate holds some of a lock's pieces and any of them may try a code. A wrong one
  jams the lock for their whole team. The first team through the door ends the round.

  The room's own `teams` says who plays with whom. The host's phone keeps the clock and the
  jams and stamps both into the board with every change, so a phone that reloads, or takes
  over as host, picks up where they stand. Only the host applies these rules.
*/

/** Grace for a code still on its way when the clock runs out */
export const LATE_MS = 1200
export const REVEAL_MS = 15000
/** How often the host stamps the clock when nothing else changes */
export const STAMP_MS = 10000

const seed32 = z.number().int().min(0).max(0xffffffff)
const code = z.array(z.number().int().min(0).max(9)).min(3).max(4)

const sideSchema = z.object({
  opened: z.number().int().min(0).max(8),
  /** Codes tried so far, so the same wrong code twice still counts as news */
  tries: z.number().int().min(0).max(9999),
  /** Time left on the jam when the board was stamped */
  jam: z.number().int().min(0).max(JAM_MS),
  /** The latest code. The name is kept, so someone who left still shows */
  last: z.object({ name: z.string().max(NAME_MAX), code, ok: z.boolean() }).nullable(),
})
export type Side = z.infer<typeof sideSchema>

export const boardSchema = z.object({
  seed: seed32,
  /** Goes up whenever the clocks below are set anew */
  stamp: z.number().int().min(0),
  /** Time left when the board was stamped; null before the first stamp: all of it */
  left: z.number().int().min(0).max(3600000).nullable(),
  sides: z.tuple([sideSchema, sideSchema]),
  /** `team` is who won: nobody when time ran out level, or on a lone team */
  reveal: z.object({ how: z.enum(['door', 'time']), team: z.union([z.literal(0), z.literal(1)]).nullable() }).nullable(),
})
export type Board = z.infer<typeof boardSchema>

export interface Ask {
  round: number
  seed: number
}
/** A code for one lock. Naming the lock keeps a slow phone's code from jamming the next one */
export const codeSchema = z.object({ round: z.number().int().min(1).max(99), seed: seed32, lock: z.number().int().min(0).max(7), code })
export type CodeMessage = z.infer<typeof codeSchema>

/** The clocks as they stand on the host's phone right now */
export interface Clocks {
  left: number
  jams: readonly [number, number]
}

const newSide = (): Side => ({ opened: 0, tries: 0, jam: 0, last: null })
export const firstBoard = (): Board => ({ seed: newSeed(), stamp: 0, left: null, sides: [newSide(), newSide()], reveal: null })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

const live = (s: RoomState, ask: Ask) => {
  const b = readBoard(s)
  return b && !b.reveal && b.seed === ask.seed && s.round === ask.round && s.phase === 'playing' ? b : null
}

const ms = (n: number) => Math.max(0, Math.round(n))
const stamped = (b: Board, c: Clocks): Board => ({
  ...b,
  stamp: b.stamp + 1,
  left: ms(c.left),
  sides: [
    { ...b.sides[0], jam: ms(c.jams[0]) },
    { ...b.sides[1], jam: ms(c.jams[1]) },
  ],
})

/** Sets the clocks into the board, for phones that come in late */
export function stamp(s: RoomState, ask: Ask, clocks: (b: Board) => Clocks): RoomState {
  const b = live(s, ask)
  return b ? { ...s, board: stamped(b, clocks(b)) } : s
}

/** Any player in the match may try a code for the lock their own team is at */
export function takeCode(s: RoomState, who: string, name: string, msg: CodeMessage, locks: readonly Lock[], clocks: (b: Board) => Clocks): RoomState {
  const b = live(s, msg)
  const team = s.teams?.[who]
  if (!b || team === undefined || !(who in s.scores)) return s
  const c = clocks(b)
  const side = b.sides[team]
  if (msg.lock !== side.opened || c.jams[team] > 0) return s

  const ok = opens(locks[side.opened], msg.code)
  const opened = side.opened + (ok ? 1 : 0)
  const next = stamped(b, c)
  next.sides[team] = { opened, tries: Math.min(9999, side.tries + 1), jam: ok ? 0 : JAM_MS, last: { name, code: msg.code, ok } }
  if (!ok) return { ...s, board: next }

  // Everyone on the team scores as the lock opens, so ending the game early loses nothing
  const gain = pointsFor(opened, locks.length, c.left) - pointsFor(side.opened, locks.length, c.left)
  const scores = Object.fromEntries(Object.entries(s.scores).map(([id, n]) => [id, s.teams?.[id] === team ? n + gain : n]))
  return { ...s, scores, board: opened === locks.length ? { ...next, reveal: { how: 'door', team } } : next }
}

/** The clock ran out on both teams: whoever opened more locks wins */
export function timeUp(s: RoomState, ask: Ask): RoomState {
  const b = live(s, ask)
  if (!b) return s
  const [x, y] = b.sides.map((side) => side.opened)
  const race = Object.values(s.teams ?? {}).includes(1)
  const team: Team | null = !race || x === y ? null : x > y ? 0 : 1
  return { ...s, board: { ...stamped(b, { left: 0, jams: [0, 0] }), reveal: { how: 'time', team } } }
}

/** After the reveal: the next vault, or the results */
export function advance(s: RoomState, ask: Ask): RoomState {
  const b = readBoard(s)
  if (!b?.reveal || b.seed !== ask.seed || s.round !== ask.round) return s
  if (s.round >= s.rounds) return { ...s, phase: 'results' }
  return { ...s, round: s.round + 1, board: firstBoard() }
}
