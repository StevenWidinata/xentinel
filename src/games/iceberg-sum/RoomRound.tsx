import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { ANSWER_MS, flashLength, makeRound, pointsFor, readCount, readOps } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, readBoard, type Board } from './room'
import { AnswerClock, AnswerForm, Berg, FlashRun } from './Board'

/*
  Iceberg Sum in a room. Every phone deals the same numbers from the round's seed and
  everyone types their own sum. Answers are broadcast to every phone, so whoever hosts
  (even one who takes over mid-round) has them all; only the host scores and moves on.
*/

export function RoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board">
        <div className="ice-stage">
          <Berg depth={state.depth} view={{ kind: 'idle' }} />
        </div>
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
  // The operations and count are fixed for the whole match, so every phone deals the same round
  const opsRaw = state.options?.ops
  const countRaw = state.options?.count
  const round = useMemo(() => {
    const ops = readOps(opsRaw)
    return makeRound(depth, seed, ops, readCount(countRaw, ops))
  }, [depth, seed, opsRaw, countRaw])
  const [startedAt] = useState(() => Date.now())
  const flashEnd = startedAt + flashLength(depth, round.terms.length)
  const answers = useRef(new Map<string, { value: number; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [flashed, setFlashed] = useState(false)
  const [mine, setMine] = useState<number | null>(null)
  const [left, setLeft] = useState(ANSWER_MS)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Reveals the sum and scores everyone, once
  const settle = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: NonNullable<Board['reveal']>['results'] = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const right = a?.value === round.sum
      const points = right ? pointsFor(Math.max(0, a.at - flashEnd)) : 0
      results[id] = { value: a?.value ?? null, points }
      scores[id] = (scores[id] ?? 0) + points
    }
    return { ...s, scores, board: { ...b, reveal: { sum: round.sum, results } } }
  }

  // Marks a player as answered, and reveals as soon as everyone still here has
  const accept = (from: string) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      const done = present.every((id) => next.board.answered.includes(id))
      return done ? settle(next) : next
    })

  // Hear everyone's answers for this round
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
    const wait = Math.max(0, flashEnd + ANSWER_MS + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(settle), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, flashEnd])

  // Host: a player who left, or a change of host, must not leave the rest waiting for the clock
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => answers.current.keys(), accept, finish: () => room.actions.update(settle) })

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

  // The clock to answer, from when this phone's numbers finished
  useEffect(() => {
    if (!flashed || revealed || mine !== null) return
    const end = Date.now() + ANSWER_MS
    const id = window.setInterval(() => setLeft(Math.max(0, end - Date.now())), 100)
    return () => window.clearInterval(id)
  }, [flashed, revealed, mine])

  const answer = (value: number) => {
    setMine(value)
    answers.current.set(room.me.id, { value, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, value })
    if (room.isHost) accept(room.me.id)
    play('tap')
  }

  // A sound for the reveal: right or not, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed) return
    play(myResult && myResult.points > 0 ? 'correct' : 'wrong')
  }, [revealed, myResult])

  const total = Object.keys(state.scores).length
  const gotIt = revealed ? Object.values(revealed.results).filter((r) => r.points > 0).length : 0

  // What Pip says
  useEffect(() => {
    if (revealed) onPip({ text: t('iceberg.pipRoomReveal', { n: gotIt, total, sum: revealed.sum }), key: `r${roundNo}`, pose: gotIt ? 'cheer' : 'think' })
    else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (flashed) onPip({ text: t('iceberg.pipAsk'), key: `a${roundNo}`, pose: 'stand' })
    else onPip({ text: t('iceberg.pipWatch'), key: `w${roundNo}`, pose: 'think' })
  }, [revealed, mine, flashed, gotIt, total, roundNo, onPip, t])

  const timeUp = flashed && mine === null && left === 0

  return (
    <div className="ice-board" data-phase={revealed ? 'reveal' : flashed ? 'answer' : 'flash'}>
      <div className="ice-stage">
        {revealed ? (
          <Berg
            depth={depth}
            view={{
              kind: 'sum',
              terms: round.terms,
              totals: round.totals,
              sum: revealed.sum,
              result: !playing ? undefined : myResult && myResult.points > 0 ? { kind: 'right', points: myResult.points } : { kind: 'miss' },
            }}
          />
        ) : flashed ? (
          <Berg depth={depth} view={{ kind: 'ask', terms: round.terms }} />
        ) : (
          <FlashRun terms={round.terms} depth={depth} onDone={() => setFlashed(true)} />
        )}
      </div>

      <div className="ice-panel">
        {!flashed && !revealed && <p className="ice-status">{t('iceberg.watch')}</p>}

        {flashed && !revealed && playing && mine === null && !timeUp && (
          <div className="ice-answer-wrap">
            <AnswerForm label={t('iceberg.yourSum')} onAnswer={answer} />
            <AnswerClock left={left} total={ANSWER_MS} />
          </div>
        )}

        {flashed && !revealed && (mine !== null || timeUp || !playing) && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null ? t('iceberg.lockedIn', { value: mine }) : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: board.answered.length, total })}</span>
          </p>
        )}

        {revealed && (
          <div className="ice-reveal">
            {playing && (
              <p className="ice-result" data-kind={myResult && myResult.points > 0 ? 'right' : 'miss'} role="status">
                {myResult && myResult.points > 0
                  ? t('iceberg.gained', { name: t('play.you'), n: myResult.points })
                  : myResult?.value != null
                    ? t('iceberg.youSaid', { value: myResult.value, sum: revealed.sum })
                    : t('iceberg.itWas', { sum: revealed.sum })}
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
        )}
      </div>
    </div>
  )
}
