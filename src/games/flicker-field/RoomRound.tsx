import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { makeField, readFieldOptions, roomPoints } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { FieldSea, Ranking } from './Board'

/*
  Flicker Field in a room. Every phone deals the same grid from the round's seed, and
  everyone adds it up on their own phone and types one total. Totals are broadcast to
  every phone, so whoever hosts (even one who takes over mid-round) has them all; only
  the host scores, reveals and moves on. An exact total gets up to 3 more for speed,
  and the reveal ranks everyone closest first.
*/

export function FieldRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board ff-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The choices are fixed for the whole match, so every phone deals the same grid
  const o = useMemo(() => readFieldOptions(state.options), [state.options])
  const field = useMemo(() => makeField(depth, seed, o), [depth, seed, o])
  const { total } = field
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const answers = useRef(new Map<string, { value: number; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [mine, setMine] = useState<number | null>(null)
  const [left, setLeft] = useState(roundMs)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Scores everyone's total against the grid, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const value = a?.value ?? null
      const ms = a ? Math.max(0, Math.min(600000, a.at - startedAt)) : null
      const points = roomPoints(value, total, ms ?? roundMs, roundMs)
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, value, off: value === null ? null : Math.abs(value - total), points, ms }
      scores[id] = (scores[id] ?? 0) + points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // Marks a player as answered, and reveals as soon as everyone still here has
  const accept = (from: string) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      const done = present.every((id) => next.board.answered.includes(id))
      return done ? score(next) : next
    })

  // Hear everyone's totals for this round
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from)) return
        answers.current.set(msg.from, { value: a.data.value, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, startedAt + roundMs + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(score), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, startedAt])

  // Host: a player who left, or a change of host, must not leave the rest waiting for the clock
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => answers.current.keys(), accept, finish: () => room.actions.update(score) })

  // Host: after the reveal, on to the next round or the results
  const advance = () =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b?.reveal || b.seed !== seed || s.round !== roundNo) return s
      if (s.round >= s.rounds) return { ...s, phase: 'results', buzzed: null }
      return { ...s, round: s.round + 1, board: firstBoard() }
    })
  useEffect(() => {
    if (!revealed) return
    const started = Date.now()
    const tick = window.setInterval(() => setNextIn(Math.max(0, REVEAL_MS - (Date.now() - started))), 250)
    const id = room.isHost ? window.setTimeout(advance, REVEAL_MS) : 0
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, room.isHost])

  /* ---------- This phone ---------- */

  // The round clock
  useEffect(() => {
    if (revealed || mine !== null) return
    const id = window.setInterval(() => setLeft(Math.max(0, startedAt + roundMs - Date.now())), 100)
    return () => window.clearInterval(id)
  }, [revealed, mine, startedAt, roundMs])

  // The room puts focus on its own heading as the round starts; the total field takes it straight after
  const [focusReady, setFocusReady] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setFocusReady(true), 50)
    return () => window.clearTimeout(id)
  }, [])

  const answer = (value: number) => {
    if (mine !== null || !playing || revealed) return
    setMine(value)
    answers.current.set(room.me.id, { value, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, value })
    if (room.isHost) accept(room.me.id)
    play('tap')
  }

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult && myResult.points > 0 ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(
    () => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []),
    [revealed, room.members],
  )
  const exact = rows.filter((r) => r.off === 0)
  const top = rows[0]
  const timeUp = !revealed && mine === null && left === 0
  const halfGone = left <= roundMs / 2

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (exact.length) onPip({ text: t('flicker.pipRoomExact', { name: exact[0].name, n: exact.length, total }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.points > 0) onPip({ text: t('flicker.pipRoomNear', { name: top.name, off: top.off ?? 0 }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('flicker.pipFar', { total }), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (halfGone) onPip({ text: t('flicker.pipHalf'), key: `h${roundNo}`, pose: 'think' })
    else onPip({ text: t('flicker.pipStart'), key: `s${roundNo}`, pose: 'think' })
    // exact and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, halfGone, roundNo, total, onPip, t])

  const live = !revealed && playing && mine === null && !timeUp
  const answered = board.answered.length
  const players = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    if (myResult.value === null) resultText = t('flicker.timeUp', { total })
    else if (myResult.off === 0) resultText = t('flicker.exact', { total, n: myResult.points })
    else if (myResult.points > 0) resultText = t('flicker.near', { value: myResult.value, off: myResult.off ?? 0, total, n: myResult.points })
    else resultText = t('flicker.far', { value: myResult.value, off: myResult.off ?? 0, total })
  }

  return (
    <div className="ice-board ff-board" data-phase={revealed ? 'reveal' : 'play'}>
      <div className="ice-stage">
        <FieldSea field={field} depth={depth} revealed={!!revealed} startedAt={startedAt} />
      </div>

      <div className="ice-panel ff-panel">
        {live && (
          <div className="ice-answer-wrap">
            <AnswerForm label={t('flicker.yourTotal')} onAnswer={answer} focus={focusReady} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null ? t('flicker.lockedIn', { value: mine }) : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="ff-reveal">
            <div className="ice-reveal">
              {playing && (
                <p className="ice-result" data-kind={myResult && myResult.points > 0 ? 'right' : 'miss'} role="status">
                  {resultText}
                </p>
              )}
              <p className="ice-next">
                {state.round >= state.rounds ? t('iceberg.resultsIn', { n: Math.ceil(nextIn / 1000) }) : t('iceberg.nextIn', { n: Math.ceil(nextIn / 1000) })}
              </p>
              {room.isHost && (
                <button type="button" className="btn btn-secondary" onClick={advance}>
                  {state.round >= state.rounds ? t('rooms.showResults') : t('iceberg.nextNow')}
                </button>
              )}
            </div>
            <Ranking rows={rows} me={room.me.id} />
          </div>
        )}
      </div>
    </div>
  )
}
