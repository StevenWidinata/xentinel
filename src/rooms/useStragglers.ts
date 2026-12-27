import { useEffect, useRef } from 'react'
import type { Member } from './protocol'
import type { Room } from '../games/types'

/** How long someone may drop out of the room before the rest stop waiting for them */
export const GONE_MS = 2500

/** Whose answers were heard but never marked, and whether everyone still here is in */
export function stragglers(members: readonly Pick<Member, 'id'>[], scores: Record<string, number>, answered: readonly string[], heard: Iterable<string>) {
  return {
    missed: [...heard].filter((id) => id in scores && !answered.includes(id)),
    allIn: members.every((m) => !(m.id in scores) || answered.includes(m.id)),
  }
}

interface Round {
  /** Answers are still being taken */
  open: boolean
  answered: readonly string[]
  /** Who this phone has heard from */
  heard: () => Iterable<string>
  /** Marks one player as in, and moves on if that was the last */
  accept: (id: string) => void
  /** Moves on with whatever came in */
  finish: () => void
}

/**
 * Host: a round moves on as the last answer comes in, but two things can leave it waiting for
 * a clock with nobody left to answer: the last player leaves, or the host does, and the phone
 * that takes over heard answers the old host never marked. This catches both
 */
export function useStragglers(room: Room, round: Round) {
  const { isHost, members } = room
  const { open, answered } = round
  const latest = useRef(() => {})
  useEffect(() => {
    latest.current = () => {
      const { missed, allIn } = stragglers(room.members, room.state?.scores ?? {}, round.answered, round.heard())
      if (missed.length) missed.forEach(round.accept)
      else if (allIn) round.finish()
    }
  })
  useEffect(() => {
    if (!isHost || !open) return
    const id = window.setTimeout(() => latest.current(), GONE_MS)
    return () => window.clearTimeout(id)
  }, [isHost, open, members, answered])
}

/**
 * Host: checks a round once someone may have left it for good. Phones drop out for a moment
 * all the time, so the rule only runs when who is here has held for a while; `turn` starts the
 * wait again as whoever the room waits for changes. The rule changes nothing if nobody left
 */
export function useLeavers(room: Room, open: boolean, turn: string | null, rule: (present: string[]) => void) {
  const { isHost, members } = room
  const latest = useRef(rule)
  useEffect(() => {
    latest.current = rule
  })
  useEffect(() => {
    if (!isHost || !open) return
    const id = window.setTimeout(() => latest.current(members.map((m) => m.id)), GONE_MS)
    return () => window.clearTimeout(id)
  }, [isHost, open, turn, members])
}
