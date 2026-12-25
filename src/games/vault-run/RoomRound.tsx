import { useEffect, useMemo, useRef, useState } from 'react'
import type { PipPose } from '../../components/Pip'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { Team } from '../../rooms/protocol'
import { isRace } from '../../rooms/teams'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { Clues, Dials, Door, VaultClock } from './Board'
import { useSharedClocks } from './hooks'
import { makeVault, pointsFor, readVaultOptions, shareOut } from './logic'
import { LATE_MS, REVEAL_MS, STAMP_MS, advance, codeSchema, readBoard, stamp, takeCode, timeUp, type Board } from './room'
import { clock } from './text'

/*
  Vault Run in a room. Every phone deals the same vault from the board, and shows its player
  the pieces they hold. The pieces go to whoever is here now, so someone who leaves never
  takes one along. Codes go to every phone; only the host's rules on them.
*/

export function VaultRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') return <div className="vr-board" />
  // A fresh component per vault, so nothing from the last one leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

const TEAMS: readonly Team[] = [0, 1]

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const me = room.me.id
  const { depth, options, teams = {}, scores } = state
  const { seed, sides, reveal } = board
  const ask = useMemo(() => ({ round: state.round, seed }), [state.round, seed])
  const o = readVaultOptions(options)
  const total = o.time * 60000
  const locks = useMemo(() => makeVault(depth, seed, o.locks), [depth, seed, o.locks])
  const { left, jams, read } = useSharedClocks(board, total)

  const race = isRace(teams)
  const playing = me in scores && me in teams
  // Someone who only watches sees the door of whoever is ahead, and no clues
  const mine: Team = playing ? teams[me] : sides[1].opened > sides[0].opened ? 1 : 0
  const side = sides[mine]
  const rival = sides[mine === 0 ? 1 : 0]
  const teamName = (k: Team) => t(k ? 'rooms.teamB' : 'rooms.teamA')
  const open = side.opened === locks.length
  const at = Math.min(side.opened, locks.length - 1)
  const lock = locks[at]
  const jam = jams[mine]

  const mates = room.members.filter((m) => m.id in scores && teams[m.id] === mine)
  const hand = shareOut(lock.clues.length, Math.max(1, mates.length), at)[Math.max(0, mates.findIndex((m) => m.id === me))]

  /* ---------- Dials: each phone turns its own ---------- */

  const zeros = () => lock.code.map(() => 0)
  const [dials, setDials] = useState({ at, values: zeros() })
  if (dials.at !== at) setDials({ at, values: zeros() })
  const door = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A new lock starts from its first dial, for whoever was at the dials
    const el = door.current
    if (el?.contains(document.activeElement)) el.querySelector<HTMLElement>('.vr-wheel')?.focus({ preventScroll: true })
  }, [at])

  /* ---------- Host rules ---------- */

  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const nameOf = (id: string) => members.current.find((m) => m.id === id)?.name ?? ''
  const { isHost, actions, onGame } = room
  useEffect(
    () =>
      onGame((msg) => {
        if (!isHost || msg.type !== 'code' || !members.current.some((m) => m.id === msg.from)) return
        const c = codeSchema.safeParse(msg.data)
        if (c.success) actions.update((s) => takeCode(s, msg.from, nameOf(msg.from), c.data, locks, read))
      }),
    [onGame, isHost, actions, locks, read],
  )

  const revealed = !!reveal
  useEffect(() => {
    if (!isHost || revealed) return
    const id = window.setInterval(() => actions.update((s) => stamp(s, ask, read)), STAMP_MS)
    return () => window.clearInterval(id)
  }, [isHost, revealed, actions, ask, read])

  // A code still on its way gets a moment to land
  const clockOut = left === 0 && !revealed
  useEffect(() => {
    if (!isHost || !clockOut) return
    const id = window.setTimeout(() => actions.update((s) => timeUp(s, ask)), LATE_MS)
    return () => window.clearTimeout(id)
  }, [isHost, clockOut, actions, ask])

  const next = () => actions.update((s) => advance(s, ask))
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  useEffect(() => {
    if (!revealed) return
    const started = Date.now()
    const tick = window.setInterval(() => setNextIn(Math.max(0, REVEAL_MS - (Date.now() - started))), 250)
    const id = isHost ? window.setTimeout(() => actions.update((s) => advance(s, ask)), REVEAL_MS) : 0
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(id)
    }
  }, [revealed, isHost, actions, ask])

  /* ---------- This phone ---------- */

  const attempt = () => {
    if (!playing || revealed || jam > 0 || left === 0) return
    const msg = { ...ask, lock: at, code: dials.values }
    if (isHost) actions.update((s) => takeCode(s, me, nameOf(me), msg, locks, read))
    else actions.sendGame('code', msg)
  }

  // Every code a teammate tries is heard by the whole team
  const heard = useRef(side.tries)
  const lastOk = !!side.last?.ok
  useEffect(() => {
    if (side.tries === heard.current) return
    heard.current = side.tries
    play(lastOk ? 'correct' : 'wrong')
    buzzDevice(lastOk ? 25 : 80)
  }, [side.tries, lastOk])
  const lost = revealed && !open
  useEffect(() => {
    if (lost) play('wrong')
  }, [lost])

  /* ---------- Words ---------- */

  const jammed = jam > 0 && !revealed
  const said = side.last && { name: side.last.name, code: side.last.code.join(' '), n: side.opened }
  let status = t(mates.length > 1 ? 'vault.room.start' : 'vault.status.start')
  if (!playing) status = t('iceberg.watching')
  else if (left === 0) status = t('vault.timeUp')
  else if (said) status = side.last!.ok ? t('vault.room.opened', said) : t(jammed ? 'vault.room.jammed' : 'vault.room.again', said)

  let headline = ''
  if (reveal) {
    if (race && reveal.team === null) headline = t('vault.room.level')
    else if (race) headline = t(reveal.how === 'door' ? 'vault.room.teamOut' : 'vault.room.teamAhead', { team: teamName(reveal.team!) })
    else headline = t(reveal.how === 'door' ? 'vault.door' : 'vault.timeUp')
  }

  let line = t(mates.length > 1 ? 'vault.room.pipStart' : 'vault.status.start')
  let pose: PipPose = 'wave'
  if (reveal) {
    line = headline
    pose = open ? 'cheer' : 'think'
  } else if (!playing) line = t('iceberg.watching')
  else if (jammed) {
    line = t('vault.room.pipJam')
    pose = 'think'
  } else if (race && rival.opened > side.opened) {
    line = t('vault.room.pipBehind', { team: teamName(mine ? 0 : 1), n: rival.opened })
    pose = 'think'
  } else if (side.last?.ok) {
    line = t('vault.room.pipOpened', said!)
    pose = 'cheer'
  }
  useEffect(() => {
    onPip({ text: line, key: `${ask.round}-${line}`, pose })
  }, [onPip, line, pose, ask.round])

  const lastRound = state.round >= state.rounds
  const secs = Math.ceil(nextIn / 1000)

  return (
    <div className="vr-board" ref={door} data-phase={revealed ? 'reveal' : 'play'}>
      <Door locks={locks.length} opened={side.opened} open={open} jammed={jammed}>
        {!open && playing && (
          <>
            <Dials lock={lock} values={revealed ? lock.code : dials.values} onChange={(values) => setDials({ at, values })} onTry={attempt} fixed={revealed} />
            {!revealed && (
              <button type="button" className="btn btn-primary vr-try" aria-disabled={jammed || undefined} onClick={attempt}>
                {jammed ? t('vault.jammed', { n: Math.ceil(jam / 1000) }) : t('vault.try')}
              </button>
            )}
          </>
        )}
      </Door>

      <div className="vr-panel">
        {reveal ? (
          <div className="vr-end">
            <h2 className="vr-title">{headline}</h2>
            <p className="ice-result" data-kind={open || (race && reveal.team === mine) ? 'right' : 'miss'} role="status">
              {t('vault.result', { n: side.opened, total: locks.length, points: pointsFor(side.opened, locks.length, board.left ?? 0) })}
            </p>
            {reveal.how === 'door' && <p className="vr-rule">{t('vault.doorLeft', { time: clock(board.left ?? 0) })}</p>}
            {!open && playing && <p className="vr-rule">{t('vault.itWas', { n: at + 1, code: lock.code.join(' ') })}</p>}
            <p className="ice-next">{lastRound ? t('iceberg.resultsIn', { n: secs }) : t('iceberg.nextIn', { n: secs })}</p>
            {isHost && (
              <button type="button" className="btn btn-secondary" onClick={next}>
                {lastRound ? t('rooms.showResults') : t('vault.next')}
              </button>
            )}
          </div>
        ) : (
          <VaultClock left={left} total={total} />
        )}
        {race && (
          <ul className="vr-race" aria-label={t('vault.room.race')}>
            {TEAMS.map((k) => (
              <li key={k} data-me={(playing && k === mine) || undefined}>
                <span className="vr-race-name">{teamName(k)}</span>
                <span className="vr-race-bolts" aria-hidden="true">
                  {locks.map((_, i) => (
                    <span key={i} data-in={i < sides[k].opened || undefined} />
                  ))}
                </span>
                <span className="vr-race-n">{t('vault.room.of', { n: sides[k].opened, total: locks.length })}</span>
              </li>
            ))}
          </ul>
        )}
        {!reveal && playing && <Clues lock={lock} at={at} locks={locks.length} before={at ? locks[at - 1].code : undefined} hand={hand} />}
        {!reveal && (
          <p className="vr-status" role="status">
            {status}
          </p>
        )}
      </div>
    </div>
  )
}
