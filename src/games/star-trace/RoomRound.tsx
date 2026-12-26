import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { LEVELS, makeSky, readTraceOptions, replay, runPoints } from './logic'
import { LATE_MS, REVEAL_MS, ROOM_LIMIT_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { ChainBar, Ranking, StarSky } from './Board'
import { useChainRun } from './useChainRun'

/*
  Star Trace in a room. Every phone deals the same sky and chain from the round's seed,
  and everyone plays their own run of it at their own pace. A run goes in when it ends,
  or where it got to when the room's time is up, as the list of every tap and wait, and
  travels to every phone, so whoever hosts (even one who takes over mid-round) has them
  all. Only the host plays each run back against its own sky and scores it, reveals and
  moves on. The ranking puts the longest chain first, then whoever finished sooner.
*/

export function TraceRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board st-board">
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
  // The lives are fixed for the whole match, so every phone plays the same run
  const o = useMemo(() => readTraceOptions(state.options), [state.options])
  const sky = useMemo(() => makeSky(depth, seed), [depth, seed])
  const { top } = LEVELS[depth]
  const limitMs = ROOM_LIMIT_MS[depth]
  const [startedAt] = useState(() => Date.now())
  const answers = useRef(new Map<string, { events: number[]; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(() => Date.now())
  const [sent, setSent] = useState(false)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Plays back and scores everyone's run, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const run = a ? replay(depth, sky, o.lives, a.events) : null
      const ms = a ? Math.max(0, Math.min(600000, a.at - startedAt)) : null
      const best = run?.best ?? 0
      const points = run ? runPoints(depth, run) : 0
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, best, top: best >= top, points, ms }
      scores[id] = (scores[id] ?? 0) + points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // Marks a player as done, and reveals as soon as everyone still here is
  const accept = (from: string) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      const done = present.every((id) => next.board.answered.includes(id))
      return done ? score(next) : next
    })

  // Hear everyone's runs for this round; one that could not have happened on this sky is dropped
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from) || !replay(depth, sky, o.lives, a.data.events)) return
        answers.current.set(msg.from, { events: a.data.events, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed, sky, o.lives],
  )

  // Host: when the room's time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, startedAt + limitMs + LATE_MS - Date.now())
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

  // Someone watching, or whose run is in, has nothing to play: the run holds still
  const chain = useChainRun(depth, sky, o.lives, !playing || sent, {
    onClear: () => play('correct'),
    onMiss: () => play('wrong'),
  })
  const { run, phase, flash } = chain

  // The room's clock, for the time left in the round
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [revealed])
  const roomLeft = Math.max(0, startedAt + limitMs - now)

  const send = () => {
    if (sent || !playing || revealed) return
    setSent(true)
    const events = [...chain.events.current]
    answers.current.set(room.me.id, { events, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, events })
    if (room.isHost) accept(room.me.id)
  }

  // The run goes in as it ends, or where it got to when the room's time is up
  const timeUp = !revealed && roomLeft === 0
  useEffect(() => {
    if (phase === 'over' || timeUp) send()
    // send reads the run as it ended
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, timeUp])

  // A soft tick as each light comes up
  const litKey = chain.litIndex === null ? '' : `${run.length}-${chain.litIndex}`
  useEffect(() => {
    if (litKey) play('tap')
  }, [litKey])

  const live = playing && !sent && !revealed && phase === 'tap'
  const tap = (star: number) => {
    if (!live) return
    chain.tap(star)
    play('tap')
  }

  const myResult = revealed?.results[room.me.id]
  const rows = useMemo(
    () => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []),
    [revealed, room.members],
  )
  const first = rows[0]

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (first && first.top) onPip({ text: t('trace.pipRoomTop', { name: first.name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (first && first.best > 0) onPip({ text: t('trace.pipRoomBest', { name: first.name, k: first.best }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('trace.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (sent) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!playing) onPip({ text: t('trace.pipRoomWatch'), key: `v${roundNo}`, pose: 'think' })
    else if (flash?.kind === 'cleared') onPip({ text: t('trace.pipCleared', { k: flash.length }), key: `c${roundNo}-${flash.length}`, pose: 'cheer' })
    else if (flash?.kind === 'missed') onPip({ text: run.lives === 1 ? t('trace.pipMissedLast') : t('trace.pipMissed', { n: run.lives }), key: `m${roundNo}-${run.lives}`, pose: 'think' })
    else if (phase === 'tap') onPip({ text: t('trace.pipTap'), key: `t${roundNo}-${run.length}`, pose: 'stand' })
    else onPip({ text: t('trace.pipWatch', { k: run.length }), key: `w${roundNo}-${run.length}-${run.lives}`, pose: 'think' })
    // first is rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, sent, playing, flash, phase, run.length, run.lives, roundNo, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.top) resultText = t('trace.top', { k: myResult.best, n: myResult.points })
    else if (myResult.best > 0) resultText = t('trace.over', { k: myResult.best, n: myResult.points })
    else resultText = t('trace.none')
  }

  let hint = t('trace.watch', { k: run.length })
  if (phase === 'tap') hint = t('trace.hintTap')
  else if (flash?.kind === 'cleared') hint = t('trace.cleared', { k: flash.length })
  else if (flash?.kind === 'missed') hint = flash.tapped === null ? t('trace.waited') : t('trace.missed')
  const showRun = playing && !sent && !revealed

  return (
    <div className="ice-board st-board" data-phase={revealed ? 'reveal' : showRun ? phase : 'wait'}>
      <div className="ice-stage">
        <StarSky
          sky={sky}
          lit={showRun ? chain.litStar : null}
          litIndex={chain.litIndex}
          pressed={chain.pressed}
          flash={showRun ? flash : null}
          onTap={live ? tap : undefined}
          order={revealed || sent ? run.length : undefined}
        />
      </div>

      <div className="ice-panel st-panel">
        {playing && !revealed && (
          <ChainBar length={phase === 'over' ? run.best : run.length} taps={live ? run.taps : 0} lives={run.lives} of={o.lives} best={run.best} />
        )}

        {showRun && (
          <div className="st-turn">
            <p className="st-hint" role="status">
              {hint}
            </p>
            {phase === 'tap' && <AnswerClock left={chain.idle} total={chain.idleMs} />}
          </div>
        )}

        {!showRun && !revealed && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : t('trace.lockedIn')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="st-reveal">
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
