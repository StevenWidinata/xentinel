import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Card Current: a shuffled run of playing cards turns over one at a time, then sinks,
  and the player rebuilds the order from a tray of the same cards. Every card that lands
  in its right place scores, even after a slip earlier on.

  Pure and seeded like the other games, so every phone in a room deals the same deck.
  Depth sets how many cards there are and how quickly they turn.
*/

/* ---------- Cards ---------- */

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const
export type Suit = (typeof SUITS)[number]
export const SUIT_SIGN: Record<Suit, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' }
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const
export type Rank = (typeof RANKS)[number]

/** A card as a number, 0 to 51: suit by suit, ace to king */
export type Card = number
export const DECK_SIZE = 52

export const suitOf = (c: Card): Suit => SUITS[Math.floor(c / 13)]
export const rankOf = (c: Card): Rank => RANKS[c % 13]
export const isRed = (c: Card) => suitOf(c) === 'hearts' || suitOf(c) === 'diamonds'
/** "10♥", for labels and tests */
export const cardName = (c: Card) => `${rankOf(c)}${SUIT_SIGN[suitOf(c)]}`
export const isCard = (c: unknown): c is Card => Number.isInteger(c) && (c as number) >= 0 && (c as number) < DECK_SIZE

/* ---------- Depth ---------- */

/** How many cards a round deals, by depth */
export const DECK: Record<Depth, number> = { shallow: 8, mid: 13, deep: 20 }
/** How long each card shows while the deck turns, in milliseconds, by depth */
export const PACE: Record<Depth, number> = { shallow: 3000, mid: 2200, deep: 1500 }
/** How long the whole deck takes to turn over */
export const studyMs = (depth: Depth) => DECK[depth] * PACE[depth]

/* ---------- Options ---------- */

/** Seconds to rebuild the deck once it sinks */
export const TIME_CHOICES = [60, 90, 120] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 90

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 3

export interface CurrentOptions {
  time: Time
}

export const DEFAULT_OPTIONS: CurrentOptions = { time: DEFAULT_TIME }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readCurrentOptions(raw: Partial<Record<string, string | null>> | undefined): CurrentOptions {
  const n = Number(raw?.time)
  return { time: raw?.time && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeCurrentOptions = (o: CurrentOptions): Record<string, string> => ({ time: String(o.time) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Dealing ---------- */

export interface Deal {
  /** The order the cards turn over in, the order to rebuild */
  order: Card[]
  /** The same cards as the tray lays them out: by suit, then ace to king, so where a card sits gives nothing away */
  tray: Card[]
}

/** Deals a deck from a seed: the same seed and depth give the same deck on every phone */
export function makeDeal(depth: Depth, seed: number): Deal {
  const r = rng(seed)
  const all = Array.from({ length: DECK_SIZE }, (_, i) => i)
  for (let i = DECK_SIZE - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  const order = all.slice(0, DECK[depth])
  return { order, tray: [...order].sort((a, b) => a - b) }
}

/** Which card is showing this many milliseconds into the study, or null once the deck has sunk */
export function cardAt(depth: Depth, ms: number): number | null {
  if (ms < 0) return 0
  const i = Math.floor(ms / PACE[depth])
  return i < DECK[depth] ? i : null
}

/* ---------- Rebuilding ---------- */

/** A rebuild: one slot per card, in order; null for a slot left empty */
export type Rebuild = (Card | null)[]

/**
 * Whether a rebuild could have come from this deal: one slot per card, and only the
 * deal's own cards, each at most once. Anything else is thrown out, in a room too
 */
export function validRebuild(deal: Deal, rebuild: readonly unknown[]): rebuild is Rebuild {
  if (rebuild.length !== deal.order.length) return false
  const seen = new Set<Card>()
  for (const c of rebuild) {
    if (c === null) continue
    if (!isCard(c) || !deal.order.includes(c) || seen.has(c)) return false
    seen.add(c)
  }
  return true
}

/** Puts a card in the first empty slot. A card already placed, or one not in the tray, changes nothing */
export function place(rebuild: Rebuild, card: Card): Rebuild {
  if (rebuild.includes(card)) return rebuild
  const i = rebuild.indexOf(null)
  if (i < 0) return rebuild
  const next = [...rebuild]
  next[i] = card
  return next
}

/** Takes the card out of a slot, back to the tray; the slot stays empty for the next card placed */
export function lift(rebuild: Rebuild, slot: number): Rebuild {
  if (rebuild[slot] == null) return rebuild
  const next = [...rebuild]
  next[slot] = null
  return next
}

export const emptyRebuild = (deal: Deal): Rebuild => deal.order.map(() => null)

/** Slot by slot, whether the card there is the one that turned over there */
export const marks = (deal: Deal, rebuild: Rebuild): boolean[] => deal.order.map((c, i) => rebuild[i] === c)

/** How many cards sit in their right place */
export const inPlace = (deal: Deal, rebuild: Rebuild) => marks(deal, rebuild).filter(Boolean).length

/* ---------- Scoring ---------- */

/** What a whole deck in order adds on top of its cards */
export const PERFECT_BONUS = 5

/** A point for every card in its right place, and 5 more when every card is */
export function pointsFor(deal: Deal, rebuild: Rebuild): number {
  const n = inPlace(deal, rebuild)
  return n + (n === deal.order.length ? PERFECT_BONUS : 0)
}

/** The most a whole deck in a room can add for speed */
export const ROOM_BONUS = 3

/**
 * Points in a room: the same, and a whole deck in order adds up to 3 more the sooner
 * it goes in, so the quickest perfect rebuild scores a little more than a slow one
 */
export function roomPoints(deal: Deal, rebuild: Rebuild, msTaken: number, roundMs: number): number {
  const base = pointsFor(deal, rebuild)
  if (inPlace(deal, rebuild) !== deal.order.length) return base
  const share = Math.max(0, Math.min(1, 1 - msTaken / roundMs))
  return base + Math.round(ROOM_BONUS * share)
}
