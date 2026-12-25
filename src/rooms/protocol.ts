import { z } from 'zod'

/*
  What phones in a room say to each other.

  Everything travels over a public Realtime channel that anyone holding the room code
  can join, and nothing is stored. So every message from another phone is checked
  against these schemas before it touches the screen, and anything that does not fit
  is dropped. Rooms are for people who trust each other with a code: a modified client
  could still send moves it is not supposed to, so the host's phone is the single
  source of truth for scores and phases.
*/

// No 0/O or 1/I, so a code read aloud across a room is never ambiguous
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/

export function makeCode() {
  // 256 is a multiple of 32, so taking the byte modulo the alphabet length stays uniform
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

export const NAME_MAX = 16
/** Display names: trimmed, no angle brackets or control characters */
export function cleanName(raw: string) {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[<>\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, NAME_MAX)
}

export const MAX_ROOM = 30
/** If the host has been gone this long, the longest-standing player takes over */
export const HOST_GRACE_MS = 12000

export const clientId = z.string().regex(/^[a-z0-9]{12}$/)
const depth = z.enum(['shallow', 'mid', 'deep'])

/** One of a room's two teams, in the games that race teams */
const teamSchema = z.union([z.literal(0), z.literal(1)])
export type Team = z.infer<typeof teamSchema>

export const memberSchema = z.object({
  id: clientId,
  name: z.string().trim().min(1).max(NAME_MAX),
  scarf: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  joinedAt: z.number().int().positive(),
})
export type Member = z.infer<typeof memberSchema>

export const phaseSchema = z.enum(['lobby', 'countdown', 'playing', 'results', 'closed'])
export type RoomPhase = z.infer<typeof phaseSchema>

export const roomStateSchema = z.object({
  /** Goes up with every change, so a phone can tell newer state from older */
  rev: z.number().int().nonnegative(),
  hostId: clientId,
  game: z.string().regex(/^[a-z0-9-]{1,40}$/),
  depth,
  size: z.number().int().min(2).max(MAX_ROOM),
  phase: phaseSchema,
  kicked: z.array(clientId).max(60),
  round: z.number().int().min(0).max(99),
  rounds: z.number().int().min(1).max(20),
  scores: z.record(clientId, z.number().int().min(-99999).max(99999)),
  buzzed: clientId.nullable(),
  lockedOut: z.array(clientId).max(MAX_ROOM),
  /** Who is on which team: the host's picks in the lobby, everyone's team during a match */
  teams: z.record(clientId, teamSchema).optional(),
  /** A game's own setup choices, set in the lobby; each game reads them through its own checks */
  options: z.record(z.string().regex(/^[a-z]{1,16}$/), z.string().regex(/^[a-z0-9-]{0,40}$/)).optional(),
  /** A game's own shared state; each game checks it against its own schema before use */
  board: z.unknown().optional(),
})
export type RoomState = z.infer<typeof roomStateSchema>

/** Broadcast events. Every payload says who sent it */
export const messageSchemas = {
  /** A phone that just (re)connected asks the host for the current state */
  hello: z.object({ from: clientId }),
  /** The host's full state, sent on every change; small enough to resend whole */
  state: z.object({ from: clientId, state: roomStateSchema }),
  /** A player hits the buzzer */
  buzz: z.object({ from: clientId }),
  /**
   * The channel games plug into in later phases: each game validates its own data.
   * Kept small; Realtime caps a broadcast at 256 KB anyway.
   */
  game: z.object({ from: clientId, type: z.string().regex(/^[a-z0-9-]{1,32}$/), data: z.unknown() }),
} as const
export type MessageEvent = keyof typeof messageSchemas
export type Message<E extends MessageEvent> = z.infer<(typeof messageSchemas)[E]>

export function parseMessage(event: string, payload: unknown) {
  if (!(event in messageSchemas)) return null
  const result = messageSchemas[event as MessageEvent].safeParse(payload)
  return result.success ? { event: event as MessageEvent, data: result.data } : null
}

/** The room as it stands when someone opens it */
export function initialState(hostId: string, game: string, depthValue: RoomState['depth'], size: number, rounds = 5): RoomState {
  return {
    rev: 1,
    hostId,
    game,
    depth: depthValue,
    size: Math.max(2, Math.min(MAX_ROOM, size)),
    phase: 'lobby',
    kicked: [],
    round: 0,
    rounds: Math.max(1, Math.min(20, rounds)),
    scores: {},
    buzzed: null,
    lockedOut: [],
  }
}

/** Seat order: whoever has been in the room longest first; ties broken by id */
export function bySeat(a: Member, b: Member) {
  return a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1)
}
