import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { isSolved, makePuzzle, readLatticeOptions, roomPoints, type Grid } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { FillBar, LatticeSea, Ranking, SmallGrid } from './Board'
import { useFill } from './fill'

/*
  Sum Lattice in a room. Every phone deals the same puzzle from the round's seed, and
  everyone fills it in on their own phone. A grid goes in the moment it hits every total;
  a player who can't see it can pass. The host checks every grid before it counts and
  is the only one who scores, reveals and moves on. Everyone who solves it scores, more
  the sooner their grid lands, and the reveal ranks them fastest first.
*/

export function LatticeRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board lat-board">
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
  // The choices are fixed for the whole match, so every phone deals the same puzzle
  const o = useMemo(() => readLatticeOptions(state.options), [state.options])
  const puzzle = useMemo(() => makePuzzle(state.depth, seed), [state.depth, seed])
  const roundMs = o.time * 1000
  // A grid goes in the moment it hits every total, through a ref to this render's send
  const onSolved = useRef<(grid: Grid) => void>(() => {})
  const fill = useFill(puzzle, (grid) => onSolved.current(grid))
  const [startedAt] = useState(() => Date.now())
  const answers = useRef(new Map<string, { grid: Grid | null; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [mine, setMine] = useState<'solved' | 'passed' | null>(null)
  const [left, setLeft] = useState(roundMs)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks everyone's grid and scores it, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const solved = !!a?.grid && isSolved(puzzle, a.grid)
      const ms = solved ? Math.max(0, Math.min(600000, a!.at - startedAt)) : null
      const points = roomPoints(solved, ms ?? roundMs, roundMs)
      results[id] = { name: members.current.find((m) => m.id === id)?.name ?? '', solved, points, ms }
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

  // Hear everyone's grids for this round
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from)) return
        answers.current.set(msg.from, { grid: a.data.grid, at: Date.now() })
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

  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => {
      const now = Math.max(0, startedAt + roundMs - Date.now())
      setLeft(now)
      if (now === 0) window.clearInterval(id)
    }, 100)
    return () => window.clearInterval(id)
  }, [revealed, startedAt, roundMs])

  const timeUp = !revealed && left === 0
  const live = !revealed && playing && !mine && !timeUp

  const send = (grid: Grid | null) => {
    setMine(grid ? 'solved' : 'passed')
    answers.current.set(room.me.id, { grid, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, grid })
    if (room.isHost) accept(room.me.id)
  }
  useEffect(() => {
    onSolved.current = (grid) => {
      if (live) send(grid)
    }
  })

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult?.solved ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(() => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []), [revealed, room.members])
  const winners = rows.filter((r) => r.solved)

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (winners.length) onPip({ text: t('lattice.pipRoom', { name: winners[0].name, n: winners.length }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('lattice.pipNobody'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else onPip({ text: t('lattice.pipStart'), key: `s${roundNo}`, pose: 'think' })
    // winners is rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, roundNo, onPip, t])

  const answered = board.answered.length
  const total = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    if (myResult.solved) resultText = t('lattice.solvedIn', { s: ((myResult.ms ?? 0) / 1000).toFixed(1), n: myResult.points })
    else resultText = mine === 'passed' ? t('lattice.passed') : t('lattice.timeUp')
  }

  return (
    <div className="ice-board lat-board" data-phase={revealed ? 'reveal' : 'play'}>
      <div className="ice-stage">
        {/* The grid as this phone left it; someone watching never touched theirs, so it is the deal */}
        <LatticeSea puzzle={puzzle} fill={live ? fill : null} grid={fill.grid} />
      </div>

      <div className="ice-panel lat-panel">
        {live && (
          <div className="lat-panel-play">
            <FillBar fill={fill}>
              <button type="button" className="btn btn-secondary lat-tool" onClick={() => send(null)}>
                {t('lattice.pass')}
              </button>
            </FillBar>
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine === 'solved' ? t('lattice.lockedSolved') : mine === 'passed' ? t('lattice.lockedPassed') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total })}</span>
          </p>
        )}

        {revealed && (
          <div className="lat-reveal">
            <div className="ice-reveal">
              {playing && (
                <p className="ice-result" data-kind={myResult?.solved ? 'right' : 'miss'} role="status">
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
            <div className="lat-ways">
              <Ranking rows={rows} me={room.me.id} />
              {!myResult?.solved && <SmallGrid title={t('lattice.oneWay')} grid={puzzle.solution} givens={puzzle.givens} tone="way" />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
