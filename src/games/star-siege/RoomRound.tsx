import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useLeavers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { PUZZLE_MS, puzzleAt } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, close, goesOn, nextBoard, readBoard, stuck, take, type Board, type Stars } from './room'
import { Art, Star } from './Art'
import { Choices, Standings } from './Board'
import { useSiegeText } from './text'

/*
  Star Siege in a room. Every phone deals the round's puzzle from the match's seed. Answers
  go to the host, who takes them in the order they arrive: the first right one raids
  everyone and ends the puzzle. A phone knows at once when its own pick is wrong, but only
  the host moves stars. Someone out of stars solves along on their own phone and sends
  nothing. The solved puzzle stays up a while with everyone's stars.
*/

export function SiegeRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board ss-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per puzzle, so nothing from the last one leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const say = useSiegeText()
  const state = room.state!
  const roundNo = state.round
  const { seed, end } = board
  const puzzle = useMemo(() => puzzleAt(state.depth, seed, roundNo - 1), [state.depth, seed, roundNo])
  const total = PUZZLE_MS[state.depth]
  const me = room.me.id
  const inMatch = me in state.scores
  const stars = state.scores[me] ?? 0
  // Someone this very puzzle put out was still playing it
  const [aliveAtStart] = useState(stars > 0)

  const [startedAt] = useState(() => Date.now())
  const [now, setNow] = useState(startedAt)
  const [endedAt, setEndedAt] = useState<number | null>(null)
  if (end && endedAt === null) setEndedAt(now)
  const [picked, setPicked] = useState<number | null>(null)
  const left = Math.max(0, startedAt + total - now)
  const nextIn = endedAt === null ? REVEAL_MS : Math.max(0, endedAt + REVEAL_MS - now)

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [])

  /* ---------- Host rules ---------- */

  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const here = () => members.current.map((m) => m.id)

  const apply = (fn: (b: Board, scores: Stars) => { board: Board; scores: Stars } | null) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.end || b.seed !== seed || s.round !== roundNo) return s
      const r = fn(b, s.scores)
      return r ? { ...s, ...r } : s
    })
  const accept = (from: string, choice: number) => apply((b, scores) => take(b, scores, from, choice === puzzle.answer, here()))

  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer' || !room.isHost) return
        const a = answerSchema.safeParse(msg.data)
        if (a.success && a.data.round === roundNo && a.data.seed === seed) accept(msg.from, a.data.choice)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: the clock runs out
  useEffect(() => {
    if (!room.isHost || end) return
    const id = window.setTimeout(() => apply((b, scores) => ({ board: close(b, scores, 'time'), scores })), Math.max(0, startedAt + total + LATE_MS - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, end === null])

  // Host: whoever could still have answered has left
  useLeavers(room, !end, null, (present) => {
    if (stuck(board, state.scores, present)) apply((b, scores) => ({ board: close(b, scores, 'missed'), scores }))
  })

  // Host: after the reveal, the next puzzle or the results
  const advance = () =>
    room.actions.update((s: RoomState) => {
      const b = readBoard(s)
      if (!b?.end || b.seed !== seed || s.round !== roundNo) return s
      if (!goesOn(b, s.scores, here(), s.round, s.rounds)) return { ...s, phase: 'results', buzzed: null }
      return { ...s, round: s.round + 1, board: nextBoard(b) }
    })
  useEffect(() => {
    if (!room.isHost || !end) return
    const id = window.setTimeout(advance, REVEAL_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, end === null])

  /* ---------- This phone ---------- */

  // The board remembers a miss that this phone forgot in a reload
  const missed = picked === null ? board.locked.includes(me) : picked !== puzzle.answer
  const live = inMatch && !end && picked === null && !missed && left > 0
  const pick = (choice: number) => {
    if (!live) return
    setPicked(choice)
    if (choice !== puzzle.answer) {
      play('wrong')
      buzzDevice(80)
    } else if (!aliveAtStart) play('correct')
    if (!aliveAtStart) return
    room.actions.sendGame('answer', { round: roundNo, seed, choice })
    if (room.isHost) accept(me, choice)
  }

  useEffect(() => {
    if (end) play(end.winner === me ? 'correct' : 'tap')
    // only the moment it ends makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end === null])

  const name = room.nameOf
  const standing = Object.keys(state.scores).filter((id) => state.scores[id] > 0)
  const over = Boolean(end?.over)
  const last = over || roundNo >= state.rounds

  // What Pip says
  useEffect(() => {
    const key = `${roundNo}:${end ? 'end' : 'go'}`
    if (!end) onPip({ text: t(roundNo === 1 ? 'siege.pipStart' : 'siege.pipNext'), key, pose: 'think' })
    else if (end.over && standing.length) onPip({ text: t('siege.pipOver', { name: name(standing[0]) }), key, pose: 'cheer' })
    else if (board.out.length) onPip({ text: t('siege.pipOut', { names: board.out.map(name).filter(Boolean).join(', ') }), key, pose: 'think' })
    else if (end.winner) onPip({ text: t('siege.pipWon', { name: name(end.winner) }), key, pose: 'cheer' })
    else onPip({ text: t(end.how === 'time' ? 'siege.pipTime' : 'siege.pipMissed'), key, pose: 'think' })
    // the rest is fixed once the puzzle ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end === null, roundNo, onPip, t])

  let status = t('siege.ready')
  if (!inMatch) status = t('siege.joined')
  else if (!aliveAtStart) status = picked === null ? t('siege.along') : t(picked === puzzle.answer ? 'siege.alongRight' : 'siege.alongWrong')
  else if (picked !== null || missed) status = t(missed ? 'siege.wrong' : 'siege.sent')
  else if (left === 0) status = t('iceberg.timeUp')

  let how = ''
  if (end) {
    const n = end.winner ? (board.change[end.winner] ?? 0) : 0
    if (!end.winner) how = t(end.how === 'time' ? 'siege.time' : 'siege.allMissed')
    else if (end.winner === me) how = n === 1 ? t('siege.youWonOne') : t('siege.youWon', { n })
    else how = n === 1 ? t('siege.wonOne', { name: name(end.winner) }) : t('siege.won', { name: name(end.winner), n })
  }

  const rows = room.members
    .filter((m) => m.id in state.scores)
    .map((m) => ({ id: m.id, name: m.name, stars: state.scores[m.id], change: board.change[m.id] ?? 0, me: m.id === me }))
    .sort((a, b) => b.stars - a.stars)

  return (
    <div className="ice-board ss-board" data-phase={end ? 'reveal' : 'solve'} data-kind={puzzle.kind}>
      <div className="ss-sky">
        <div className="ss-head">
          <div>
            <h2 className="ss-ask" id="ss-ask">
              {say.ask(puzzle)}
            </h2>
            <p className="ss-hint">{say.hint(puzzle)}</p>
          </div>
          <div className="ss-meters">
            {inMatch && (
              <p className="ss-mine">
                <Star size={22} />
                <span aria-hidden="true">{stars}</span>
                <span className="visually-hidden">{t('siege.mine', { n: stars })}</span>
              </p>
            )}
            {!end && <AnswerClock left={left} total={total} />}
          </div>
        </div>
        <Art puzzle={puzzle} solved={end !== null} />
      </div>

      <div className="ss-answer">
        {/* First, so nothing that appears at the end moves under a finger on its way to a choice */}
        <Choices puzzle={puzzle} picked={picked} solved={end !== null} onPick={live ? pick : undefined} />
        {end && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={end.winner === me ? 'right' : 'miss'} role="status">
              {how}
            </p>
            <p className="ice-next">{t(last ? 'iceberg.resultsIn' : 'siege.nextIn', { n: Math.ceil(nextIn / 1000) })}</p>
            {room.isHost && (
              <button type="button" className="btn btn-secondary" onClick={advance}>
                {t(last ? 'rooms.showResults' : 'siege.nextNow')}
              </button>
            )}
          </div>
        )}
        {!end ? (
          <p className="ss-status" role="status">
            {status}
            {board.locked.length > 0 && <span>{t('siege.missedCount', { n: board.locked.length })}</span>}
          </p>
        ) : (
          <Standings rows={rows} />
        )}
      </div>
    </div>
  )
}
