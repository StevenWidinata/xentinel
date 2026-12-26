import { useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/usePreferences'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { MazeSea, Ranking, WalkBar } from './Board'
import { useWalking } from './hooks'
import { makeMaze, readMazeOptions, walk } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, scoreWalk, type Board, type Result } from './room'
import { useBumpText } from './text'

/*
  Ghost Maze in a room. Every phone deals the same maze from the round's seed and starts the
  same clock when the round begins. Everyone walks alone; a walk goes in the moment it
  reaches the exit, or by itself when the clock runs out, and travels to every phone, so
  whoever hosts (even one who takes over mid-round) has them all. A phone that is out stays
  dark until the reveal, so the walls can't be read off it. Only the host replays and scores
  the walks, reveals and moves on.
*/

export function MazeRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board gm-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const bumpText = useBumpText()
  const state = room.state!
  const roundNo = state.round
  const { seed } = board
  // The clock is fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readMazeOptions(state.options), [state.options])
  const maze = useMemo(() => makeMaze(state.depth, seed), [state.depth, seed])
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const heard = useRef(new Map<string, { moves: string; ms: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(startedAt)
  const [mine, setMine] = useState<string | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal
  const left = Math.max(0, startedAt + roundMs - now)
  const live = playing && !revealed && mine === null && left > 0
  const { moves, walked, lit, go } = useWalking(maze, live)

  /* ---------- Host rules ---------- */

  // Replays and scores everyone's walk, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = scoreWalk(maze, heard.current.get(id), roundMs, name)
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

  // Hear everyone's walks for this round, the first from each
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed || heard.current.has(msg.from)) return
        heard.current.set(msg.from, { moves: a.data.moves, ms: Date.now() - startedAt })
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

  // The lobby or the last reveal may leave a phone scrolled away from the maze, with the
  // clock already running: each round starts with the maze and its arrows in view
  const boardRef = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    if (box.top < parseFloat(getComputedStyle(el).scrollMarginTop) || box.bottom > window.innerHeight) el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    // only as the round begins
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [revealed])

  // The walk goes in at the exit, or as it stands when the clock runs out
  const done = playing && !revealed && mine === null && (walked.reached || left === 0)
  useEffect(() => {
    if (!done) return
    setMine(moves)
    heard.current.set(room.me.id, { moves, ms: Date.now() - startedAt })
    room.actions.sendGame('answer', { round: roundNo, seed, moves })
    if (room.isHost) accept(room.me.id)
    // Runs once, as the walk ends, with the walk as it stood
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult?.reached ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(
    () => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []),
    [revealed, room.members],
  )
  const outs = rows.filter((r) => r.reached)

  // What Pip says
  const bumped = lit.length > 0
  const moved = walked.steps > 0
  useEffect(() => {
    if (revealed) {
      if (outs.length) onPip({ text: t(outs.length === 1 ? 'maze.pipRoomOne' : 'maze.pipRoomOut', { n: outs.length, name: outs[0].name, bumps: bumpText(outs[0].bumps).toLocaleLowerCase() }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('maze.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (bumped) onPip({ text: t('maze.pipBump'), key: `b${roundNo}`, pose: 'think' })
    else if (moved) onPip({ text: t('maze.pipWalk'), key: `w${roundNo}`, pose: 'stand' })
    else onPip({ text: t('maze.pipStart'), key: `s${roundNo}`, pose: 'think' })
    // outs is rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, bumped, moved, roundNo, onPip, t])

  const seconds = (ms: number) => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })
  let resultText = ''
  if (myResult) {
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.reached) resultText = t('maze.out', { s: seconds(myResult.ms), bumps: bumpText(myResult.bumps).toLocaleLowerCase(), p: myResult.points })
    else resultText = t(myResult.away === 1 ? 'maze.timeUpOne' : 'maze.timeUp', { n: myResult.away })
  }

  return (
    <div ref={boardRef} className="ice-board gm-board" data-phase={revealed ? 'reveal' : 'walk'}>
      <div className="ice-stage">
        <MazeSea maze={maze} walked={mine === null ? walked : walk(maze, mine)} lit={lit} revealed={!!revealed} onMove={live ? go : undefined} />
      </div>

      <div className="ice-panel gm-panel">
        {live && <WalkBar maze={maze} walked={walked} lit={lit} onMove={go} clock={<AnswerClock left={left} total={roundMs} />} />}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : walked.reached ? t('maze.lockedIn') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: board.answered.length, total: Object.keys(state.scores).length })}</span>
          </p>
        )}

        {revealed && (
          <div className="gm-reveal">
            <div className="ice-reveal">
              {playing && (
                <p className="ice-result" data-kind={myResult?.reached ? 'right' : 'miss'} role="status">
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
