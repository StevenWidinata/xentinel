import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { blocks, emptyBuild, isRight, makeShape, match, readViewsOptions, tap, viewsOf, type Heights } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, scoreBuild, type Board, type Result } from './room'
import { Ranking, ViewsSea } from './Board'

/*
  Three Views in a room. Every phone deals the same shape from the round's seed and starts
  the same clock when the round begins. Everyone builds on their own phone; a build goes in
  the moment it matches all three views, or by itself when the clock runs out, and travels
  to every phone, so whoever hosts (even one who takes over mid-round) has them all. Only
  the host checks and scores them, reveals and moves on. The reveal ranks everyone by
  points, then by how quickly they built.
*/

export function ViewsRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board tv-board">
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
  const roundNo = state.round
  const { seed } = board
  // The clock is fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readViewsOptions(state.options), [state.options])
  const shape = useMemo(() => makeShape(state.depth, seed), [state.depth, seed])
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const heard = useRef(new Map<string, { build: number[]; ms: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(startedAt)
  const [build, setBuild] = useState<Heights>(() => emptyBuild(shape))
  const [mine, setMine] = useState<Heights | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks and scores everyone's build, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = scoreBuild(shape, heard.current.get(id), roundMs, name)
      scores[id] = (scores[id] ?? 0) + results[id].points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // Marks a player as in, and reveals as soon as everyone still here is
  const accept = (from: string) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      return present.every((id) => next.board.answered.includes(id)) ? score(next) : next
    })

  // Hear everyone's builds for this round, the first from each
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed || heard.current.has(msg.from)) return
        heard.current.set(msg.from, { build: a.data.build, ms: Date.now() - startedAt })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const id = window.setTimeout(() => room.actions.update(score), Math.max(0, startedAt + roundMs + LATE_MS - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed])

  // Host: a player who left, or a change of host, must not leave the rest waiting for the clock
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => heard.current.keys(), accept, finish: () => room.actions.update(score) })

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

  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [revealed])
  const left = Math.max(0, startedAt + roundMs - now)

  const send = (b: Heights) => {
    if (mine !== null || !playing || revealed) return
    setMine(b)
    heard.current.set(room.me.id, { build: b, ms: Date.now() - startedAt })
    room.actions.sendGame('answer', { round: roundNo, seed, build: b })
    if (room.isHost) accept(room.me.id)
  }

  const live = playing && !revealed && mine === null && left > 0

  // A build goes in the moment all three views match
  const change = (b: Heights) => {
    if (!live) return
    setBuild(b)
    play('tap')
    if (isRight(shape, b)) send(b)
  }
  const onTap = (c: number) => change(tap(build, c, shape.maxH))
  const onSet = (c: number, h: number) => {
    if (h !== build[c]) change(build.map((x, i) => (i === c ? h : x)))
  }

  // When the clock runs out, the build as it stands goes in, as it would solo
  const timeUp = playing && !revealed && mine === null && left === 0
  useEffect(() => {
    if (timeUp) send(build)
    // send reads the build as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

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
  const rights = rows.filter((r) => r.right)

  // What Pip says
  const m = match(shape.views, viewsOf(shape.size, build))
  const viewsRight = [m.top, m.front, m.side].filter(Boolean).length
  const close = viewsRight === 2
  useEffect(() => {
    if (revealed) {
      if (rights.length) onPip({ text: t('views.pipRoomRight', { n: rights.length, name: rights[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('views.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (close) onPip({ text: t('views.pipClose'), key: `c${roundNo}`, pose: 'stand' })
    else onPip({ text: t('views.pipBuild'), key: `b${roundNo}`, pose: 'think' })
    // rights is rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, close, roundNo, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length
  const n = blocks(build)
  const seconds = (ms: number) => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })

  // At the reveal each phone shows its own build against the views, and for a miss one build that fits.
  // Someone watching sees the shape itself
  const shownBuild = playing ? (mine ?? build) : revealed ? shape.heights : emptyBuild(shape)
  const missed = revealed && !(playing && myResult?.right)
  let resultText = ''
  if (myResult) {
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.right) resultText = t('views.right', { s: seconds(myResult.ms), p: myResult.points })
    else resultText = t('views.timeUp', { k: myResult.views })
  }

  return (
    <div className="ice-board tv-board" data-phase={revealed ? 'reveal' : 'build'}>
      <div className="ice-stage">
        <ViewsSea
          shape={shape}
          build={shownBuild}
          shown={missed ? shape.heights : undefined}
          caption={!playing ? t('views.theShape') : missed ? t('views.oneThatFits') : t('views.yourBuild')}
          onTap={live ? onTap : undefined}
          onSet={live ? onSet : undefined}
        />
      </div>

      <div className="ice-panel tv-panel">
        {live && (
          <div className="tv-bar">
            <p className="tv-hint" aria-live="polite">
              {n ? t(n === 1 ? 'views.countOne' : 'views.count', { n, k: viewsRight }) : t('views.hint')}
            </p>
            <div className="tv-bar-end">
              <button type="button" className="btn btn-quiet" disabled={!n} onClick={() => change(emptyBuild(shape))}>
                {t('views.clear')}
              </button>
              <AnswerClock left={left} total={roundMs} />
            </div>
          </div>
        )}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null && isRight(shape, mine) ? t('views.lockedIn') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="tv-reveal">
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
