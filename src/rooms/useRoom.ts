import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { connect, roomsBackend, type LinkStatus, type Transport } from './transport'
import { isRace, type Teams } from './teams'
import {
  HOST_GRACE_MS,
  bySeat,
  initialState,
  parseMessage,
  type Member,
  type Message,
  type RoomState,
} from './protocol'

export type RoomExit = 'kicked' | 'full' | 'closed' | 'empty' | 'offline' | null

/** From Start to the board opening: 3, 2, 1, with a moment for the message to travel */
const COUNTDOWN_MS = 3200

/** Something worth Pip saying out loud in the lobby or during play */
export type RoomEvent = { kind: 'join' | 'leave' | 'buzz' | 'host'; name: string; id: number; at: number }

export interface HostedRoom {
  game: string
  depth: RoomState['depth']
  size: number
  rounds?: number
  joinedAt: number
}

type GameListener = (msg: Message<'game'>) => void

/**
 * What a phone answered this round, kept so it can be sent again: a host who reloads, drops
 * out or is replaced has not heard it. Games name the round and take each answer once, so a
 * second copy changes nothing. Buzzes and paid repeats are not like that, and are left out
 */
const KEPT = new Set(['answer', 'progress', 'move'])
const MOST_KEPT = 20
/** Long enough for a phone that just reloaded to have the game open again */
const RESEND_MS = 2000
interface Sent {
  round: number
  list: { type: string; data: unknown }[]
}
const sentKey = (code: string) => `xentinel-sent-${code}`

function readSent(code: string): Sent {
  try {
    const s = JSON.parse(sessionStorage.getItem(sentKey(code)) ?? 'null') as Sent | null
    if (s && Array.isArray(s.list)) return s
  } catch {
    // Unreadable: nothing to send again
  }
  return { round: 0, list: [] }
}

/* ---------- Who this tab is ---------- */

const ID_KEY = 'xentinel-client-id'
const roomKey = (code: string) => `xentinel-room-${code}`

/** One id per tab, so two tabs are two players and a reload keeps your seat */
export function clientId() {
  try {
    let id = sessionStorage.getItem(ID_KEY)
    if (!id || !/^[a-z0-9]{12}$/.test(id)) {
      const bytes = crypto.getRandomValues(new Uint8Array(12))
      id = Array.from(bytes, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
      sessionStorage.setItem(ID_KEY, id)
    }
    return id
  } catch {
    return Math.random().toString(36).slice(2, 14).padEnd(12, '0')
  }
}

/** Remembers that this tab opened the room, and when, so a reload comes back as host */
export function rememberHosting(code: string, room: HostedRoom) {
  try {
    sessionStorage.setItem(roomKey(code), JSON.stringify({ ...room, host: true }))
  } catch {
    // Without storage a reload simply rejoins as a player
  }
}

function readSeat(code: string): (Partial<HostedRoom> & { host?: boolean }) | null {
  try {
    return JSON.parse(sessionStorage.getItem(roomKey(code)) ?? 'null')
  } catch {
    return null
  }
}

function keepSeat(code: string, joinedAt: number) {
  try {
    const prev = readSeat(code) ?? {}
    sessionStorage.setItem(roomKey(code), JSON.stringify({ ...prev, joinedAt }))
  } catch {
    // ignore
  }
}

/* ---------- The hook ---------- */

export function useRoom(code: string, profile: { name: string; scarf: string }) {
  // Who this phone is in this room, fixed for the life of the page (the page is keyed by room code)
  const [seat] = useState(() => readSeat(code))
  const [me] = useState<Member>(() => {
    const joinedAt = seat?.joinedAt ?? Date.now()
    keepSeat(code, joinedAt)
    return { id: clientId(), name: profile.name, scarf: profile.scarf, joinedAt }
  })

  const [link, setLink] = useState<LinkStatus | 'unavailable'>(roomsBackend ? 'connecting' : 'unavailable')
  const [members, setMembers] = useState<Member[]>([])
  const [state, setState] = useState<RoomState | null>(null)
  const [exit, setExit] = useState<RoomExit>(null)
  const [event, setEvent] = useState<RoomEvent | null>(null)
  const [countdownFrom, setCountdownFrom] = useState<number | null>(null)

  const transport = useRef<Transport | null>(null)
  const stateRef = useRef<RoomState | null>(null)
  const membersRef = useRef<Member[]>([])
  const gameListeners = useRef(new Set<GameListener>())
  const eventSeq = useRef(0)
  /** Everyone seen in this room, so someone who left still shows by name */
  const names = useRef(new Map<string, string>())
  const sent = useRef<Sent | null>(null)
  const resendTimer = useRef(0)

  /** Gives the host, new or just back, what this phone answered this round */
  const resend = useCallback(() => {
    window.clearTimeout(resendTimer.current)
    // Spread out, so a full room does not talk all at once
    const wait = RESEND_MS + Math.random() * membersRef.current.length * 150
    resendTimer.current = window.setTimeout(() => {
      const s = stateRef.current
      const mine = sent.current ?? readSent(code)
      if (s?.phase !== 'playing' || s.round !== mine.round) return
      for (const msg of mine.list) {
        // A phone does not hear itself: as host it takes its own answers straight in
        if (s.hostId === me.id) for (const fn of gameListeners.current) fn({ from: me.id, ...msg })
        else transport.current?.send('game', { from: me.id, ...msg })
      }
    }, wait)
  }, [me.id, code])
  useEffect(() => () => window.clearTimeout(resendTimer.current), [])

  const say = useCallback((e: Omit<RoomEvent, 'id' | 'at'>) => {
    eventSeq.current += 1
    setEvent({ ...e, id: eventSeq.current, at: Date.now() })
  }, [])

  /** Adopts a state, from this phone (as host) or from the host's phone */
  const adopt = useCallback((next: RoomState) => {
    const prev = stateRef.current
    stateRef.current = next
    setState(next)
    if (next.phase === 'countdown' && prev?.phase !== 'countdown') setCountdownFrom(Date.now())
    if (next.phase !== 'countdown') setCountdownFrom(null)
    if (next.phase === 'playing' && next.hostId !== prev?.hostId) resend()
    if (next.buzzed && next.buzzed !== prev?.buzzed) {
      const who = membersRef.current.find((m) => m.id === next.buzzed)
      if (who) say({ kind: 'buzz', name: who.name })
    }
    if (prev && next.hostId !== prev.hostId) {
      const who = membersRef.current.find((m) => m.id === next.hostId)
      if (who) say({ kind: 'host', name: who.name })
    }
  }, [say, resend])

  /** Host only: change the room and tell everyone */
  const publish = useCallback((change: (s: RoomState) => RoomState) => {
    const cur = stateRef.current
    if (!cur || cur.hostId !== me.id) return
    const next = { ...change(cur), rev: cur.rev + 1, hostId: me.id }
    adopt(next)
    transport.current?.send('state', { from: me.id, state: next })
  }, [adopt, me.id])

  // Connect, listen, and leave cleanly
  useEffect(() => {
    if (!roomsBackend) return
    let alive = true
    let gotState = false
    let live = false
    let startTimer = 0
    // The room this phone started by itself, until something happens in it
    let started: RoomState | null = null
    const recent = new Map<string, number[]>()

    const onMessage = (event: string, payload: unknown) => {
      const msg = parseMessage(event, payload)
      if (!msg) return
      // A phone sending more than 30 messages in 2 seconds is ignored for a while
      const now = Date.now()
      const times = (recent.get(msg.data.from) ?? []).filter((t) => now - t < 2000)
      times.push(now)
      recent.set(msg.data.from, times)
      if (times.length > 30) return

      const cur = stateRef.current
      const iAmHost = cur?.hostId === me.id
      if (msg.event === 'hello') {
        // A host who reloads has lost the room: whoever has been here longest hands it back
        const others = membersRef.current.filter((m) => m.id !== msg.data.from)
        const handBack = cur?.hostId === msg.data.from && others[0]?.id === me.id
        if (iAmHost || (cur && handBack)) transport.current?.send('state', { from: me.id, state: cur })
        if (cur?.hostId === msg.data.from) resend()
      } else if (msg.event === 'state') {
        const next = (msg.data as Message<'state'>).state
        // Only the phone a state names as host may send it, unless this phone is that host, just
        // back with nothing; and only newer state counts
        const mineBack = (!cur || cur === started) && next.hostId === me.id
        if (next.hostId !== msg.data.from && !mineBack) return
        if (cur && next.rev <= cur.rev) return
        gotState = true
        adopt(next)
      } else if (msg.event === 'game') {
        for (const fn of gameListeners.current) fn(msg.data as Message<'game'>)
      }
    }

    let prevIds = new Set<string>()
    const onPresence = (list: Member[]) => {
      const sorted = [...list].sort(bySeat)
      const ids = new Set(sorted.map((m) => m.id))
      if (prevIds.size) {
        for (const m of sorted) if (!prevIds.has(m.id) && m.id !== me.id) say({ kind: 'join', name: m.name })
        for (const m of membersRef.current) if (!ids.has(m.id) && m.id !== me.id) say({ kind: 'leave', name: m.name })
      }
      prevIds = ids
      membersRef.current = sorted
      for (const m of sorted) names.current.set(m.id, m.name)
      setMembers(sorted)
    }

    const onStatus = (s: LinkStatus) => {
      if (!alive) return
      setLink(s)
      live = s === 'live'
      // Every time the link comes up, ask for the room as it stands now
      if (s !== 'live') return
      transport.current?.send('hello', { from: me.id })
      resend()
      if (opened && !startTimer) startTimer = window.setTimeout(start, 1200)
    }

    // The phone that opened the room starts it, unless the room already moved on without it. The
    // wait runs from the link coming up: a host who reloads on a slow line needs time to be answered
    const opened = seat?.host && seat.game && seat.depth && seat.size
    const start = () => {
      if (!alive || gotState || stateRef.current || !opened) return
      started = initialState(me.id, seat.game!, seat.depth!, seat.size!, seat.rounds)
      adopt(started)
      transport.current?.send('state', { from: me.id, state: started })
    }

    connect(code, me, { onStatus, onPresence, onMessage })
      .then((t) => {
        if (!alive) return void t.leave()
        transport.current = t
        t.send('hello', { from: me.id })
      })
      .catch(() => alive && setLink('unavailable'))

    // A player who finds nobody here after a while is told so, or that the room can't be reached at all
    const emptyTimer = window.setTimeout(() => {
      // A host whose link only just came up is about to start the room
      if (opened && live) return
      if (alive && !stateRef.current && membersRef.current.filter((m) => m.id !== me.id).length === 0) setExit(live ? 'empty' : 'offline')
    }, 9000)

    return () => {
      alive = false
      window.clearTimeout(startTimer)
      window.clearTimeout(emptyTimer)
      void transport.current?.leave()
      transport.current = null
    }
  }, [code, me, seat, adopt, say, resend])

  // If the host is gone for a while, whoever has been here longest takes over
  useEffect(() => {
    let missingSince: number | null = null
    const timer = window.setInterval(() => {
      const s = stateRef.current
      if (!s || s.phase === 'closed') return
      const list = membersRef.current
      if (list.some((m) => m.id === s.hostId)) {
        missingSince = null
        return
      }
      missingSince ??= Date.now()
      if (Date.now() - missingSince < HOST_GRACE_MS) return
      const next = list.filter((m) => !s.kicked.includes(m.id)).sort(bySeat)[0]
      if (next?.id !== me.id) return
      missingSince = null
      const taken = { ...s, hostId: me.id, rev: s.rev + 1, buzzed: null }
      adopt(taken)
      transport.current?.send('state', { from: me.id, state: taken })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [adopt, me.id])

  // Seats: everyone not removed, longest-standing first, up to the room size
  const kicked = state?.kicked
  const seated = useMemo(() => members.filter((m) => !kicked?.includes(m.id)), [members, kicked])

  // Removed, full or closed: this phone leaves, and stays out even if a seat frees up later
  let mustLeave: RoomExit = null
  if (state && !exit) {
    if (state.kicked.includes(me.id)) mustLeave = 'kicked'
    else if (state.phase === 'closed' && state.hostId !== me.id) mustLeave = 'closed'
    else if (seated.length > state.size && seated.findIndex((m) => m.id === me.id) >= state.size) mustLeave = 'full'
  }
  if (mustLeave) setExit(mustLeave)

  useEffect(() => {
    if (!exit) return
    void transport.current?.leave()
    transport.current = null
  }, [exit])

  const isHost = !!state && state.hostId === me.id
  const host = members.find((m) => m.id === state?.hostId)

  /* ---------- Actions ---------- */

  // Whoever hosts ends the countdown, so a host who reloads or drops out halfway through it
  // doesn't leave the room counting for good
  const counting = isHost && state.phase === 'countdown'
  useEffect(() => {
    if (!counting) return
    const id = window.setTimeout(() => publish((s) => (s.phase === 'countdown' ? { ...s, phase: 'playing' } : s)), COUNTDOWN_MS)
    return () => window.clearTimeout(id)
  }, [counting, publish])

  const actions = useMemo(() => ({
    /** Every game brings its own round count, and the most players it can seat */
    setGame: (game: string, rounds: number, most: number) => publish((s) => ({ ...s, game, rounds, size: Math.min(s.size, most), options: undefined })),
    /** A game's own choices, such as Iceberg Sum's operations; each game reads them through its own checks */
    setOption: (id: string, value: string) => publish((s) => ({ ...s, options: { ...s.options, [id]: value } })),
    setRounds: (rounds: number) => publish((s) => ({ ...s, rounds: Math.max(1, Math.min(20, rounds)) })),
    setDepth: (depth: RoomState['depth']) => publish((s) => ({ ...s, depth })),
    /** Who plays with whom, for the games that race teams */
    setTeams: (teams: Teams) => publish((s) => ({ ...s, teams })),
    setSize: (size: number) => publish((s) => ({ ...s, size })),
    kick: (who: string) =>
      publish((s) => {
        const scores = { ...s.scores }
        delete scores[who]
        return { ...s, kicked: [...s.kicked, who].slice(-60), scores, buzzed: s.buzzed === who ? null : s.buzzed }
      }),
    /** Starts the match; a game passes its board's first state, what scores start at, and its teams */
    start: (board: unknown, startScore = 0, teams?: Teams) =>
      publish((s) => ({
        ...s,
        board,
        teams: teams ?? s.teams,
        phase: 'countdown',
        round: 1,
        scores: Object.fromEntries(membersRef.current.filter((m) => !s.kicked.includes(m.id)).slice(0, s.size).map((m) => [m.id, startScore])),
        buzzed: null,
        lockedOut: [],
      })),
    end: () => publish((s) => ({ ...s, phase: 'results', buzzed: null })),
    // A match played as one team says nothing about how to split a bigger room
    backToLobby: () => publish((s) => ({ ...s, teams: isRace(s.teams) ? s.teams : undefined, phase: 'lobby', round: 0, scores: {}, buzzed: null, lockedOut: [], board: undefined })),
    /** Host only: a game changes the room (its board, scores, round) and every phone follows */
    update: (change: (s: RoomState) => RoomState) => publish(change),
    close: () => publish((s) => ({ ...s, phase: 'closed' })),
    /** Sends a move or an update to every phone */
    sendGame: (type: string, data: unknown) => {
      transport.current?.send('game', { from: me.id, type, data })
      if (!KEPT.has(type)) return
      const round = stateRef.current?.round ?? 0
      const last = sent.current ?? readSent(code)
      const before = last.round === round ? last.list : []
      sent.current = { round, list: [...before, { type, data }].slice(-MOST_KEPT) }
      try {
        sessionStorage.setItem(sentKey(code), JSON.stringify(sent.current))
      } catch {
        // Without storage only a reload of this phone loses them
      }
    },
  }), [publish, me.id, code])

  /** Someone's name, even after they have left */
  const nameOf = useCallback((id: string) => names.current.get(id) ?? '', [])

  /** Hears every other phone's game messages */
  const onGame = useCallback((fn: GameListener) => {
    gameListeners.current.add(fn)
    return () => void gameListeners.current.delete(fn)
  }, [])

  return { link, me, members: seated, state, isHost, host, exit, event, countdownFrom, actions, onGame, nameOf }
}
