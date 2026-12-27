import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { ROUND_MS, faceOf, makeCube, readSpinOptions, pickPoints, type FaceId } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, readBoard, type Board } from './room'
import { CubeNet, PickForm, SpinCube } from './Board'

/*
  Spin Floe in a room. Every phone deals the same cube from the round's seed and turns
  it from when the round reached it. Each player gets one pick. Picks are broadcast to
  every phone, so whoever hosts (even one who takes over mid-round) has them all; only
  the host scores, reveals and moves on.
*/

export function SpinRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board spin-board">
        <div className="ice-stage">
          <div className="spin-sea" />
        </div>
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

type Pick = { face: FaceId; total: number | null }

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The choices are fixed for the whole match, so every phone deals the same cube
  const { per, answer: answerMode } = readSpinOptions(state.options)
  const withTotal = answerMode === 'total'
  const cube = useMemo(() => makeCube(depth, seed, per), [depth, seed, per])
  const winner = faceOf(cube, cube.winner)
  const [startedAt] = useState(() => Date.now())
  const answers = useRef(new Map<string, Pick & { at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [mine, setMine] = useState<Pick | null>(null)
  const [left, setLeft] = useState(ROUND_MS)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Unfolds the cube and scores everyone, once
  const settle = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: NonNullable<Board['reveal']>['results'] = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const points = a ? pickPoints(cube, answerMode, a.face, a.total, a.at - startedAt) : 0
      results[id] = { face: a?.face ?? null, total: a?.total ?? null, points }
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
      return done ? settle(next) : next
    })

  // Hear everyone's picks for this round
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from)) return
        answers.current.set(msg.from, { face: a.data.face as FaceId, total: a.data.total, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, startedAt + ROUND_MS + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(settle), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, startedAt])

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

  // The round clock; the cube turns for as long as it runs
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setLeft(Math.max(0, startedAt + ROUND_MS - Date.now())), 100)
    return () => window.clearInterval(id)
  }, [revealed, startedAt])

  const answer = (face: FaceId, total: number | null) => {
    setMine({ face, total })
    answers.current.set(room.me.id, { face, total, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, face, total })
    if (room.isHost) accept(room.me.id)
    play('tap')
  }

  // Points alone don't say right: a second heaviest face scores half
  const gotRight = (r: { face: string | null; points: number } | undefined) => !!r && r.points > 0 && r.face === cube.winner

  // A sound for the reveal: right or not, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(gotRight(myResult) ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const faceName = (id: FaceId) => t(`cube.faces.${id}`).toLocaleLowerCase()
  const win = { face: faceName(cube.winner), sum: winner.sum }
  const total = Object.keys(state.scores).length
  const gotIt = revealed ? Object.values(revealed.results).filter(gotRight).length : 0
  const firstLap = left > ROUND_MS - cube.motion.lapMs

  // What Pip says
  useEffect(() => {
    if (revealed) onPip({ text: t('cube.pipRoomReveal', { n: gotIt, total, ...win }), key: `r${roundNo}`, pose: gotIt ? 'cheer' : 'think' })
    else if (mine) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!firstLap) onPip({ text: t('cube.pipAsk'), key: `a${roundNo}`, pose: 'stand' })
    else onPip({ text: t('cube.pipWatch'), key: `w${roundNo}`, pose: 'think' })
    // win is rebuilt every render from the cube, which is fixed for the round
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, firstLap, gotIt, total, roundNo, onPip, t])

  const timeUp = !mine && left === 0
  const myFace = (myResult?.face ?? null) as FaceId | null
  const pick = myFace && myFace !== cube.winner ? myFace : null

  return (
    <div className="ice-board spin-board" data-phase={revealed ? 'reveal' : 'play'}>
      <div className="ice-stage">
        <div className="spin-sea">
          {revealed ? <CubeNet cube={cube} per={per} pick={pick} /> : <SpinCube cube={cube} per={per} paused={false} startedAt={startedAt} />}
        </div>
      </div>

      <div className="ice-panel">
        {!revealed && playing && !mine && !timeUp && (
          <div className="ice-answer-wrap spin-answer">
            <PickForm label={t('cube.pickFace')} withTotal={withTotal} onAnswer={answer} focus={false} />
            <AnswerClock left={left} total={ROUND_MS} />
          </div>
        )}

        {!revealed && (mine || timeUp || !playing) && (
          <p className="ice-status" role="status">
            {!playing
              ? t('iceberg.watching')
              : mine
                ? withTotal
                  ? t('cube.lockedInTotal', { face: faceName(mine.face), value: mine.total ?? '' })
                  : t('cube.lockedIn', { face: faceName(mine.face) })
                : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: board.answered.length, total })}</span>
          </p>
        )}

        {revealed && (
          <div className="ice-reveal">
            {playing && (
              <p className="ice-result" data-kind={gotRight(myResult) ? 'right' : 'miss'} role="status">
                {myResult && gotRight(myResult)
                  ? t('cube.gained', { name: t('play.you'), n: myResult.points })
                  : myFace === cube.winner
                    ? t('cube.rightFace', { sum: winner.sum, value: myResult?.total ?? '' })
                    : myFace && myResult?.points
                      ? t('cube.close', { pick: faceName(myFace), n: myResult.points, ...win })
                    : myFace
                      ? t('cube.youPicked', { pick: faceName(myFace), ...win })
                      : t('cube.itWas', win)}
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
