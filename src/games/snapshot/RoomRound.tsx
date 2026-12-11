import { useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/usePreferences'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { LEVELS, LIVES, QUESTIONS_PER_SCENE, TURN_MS, makeQuestions, makeScene, standing } from './logic'
import { GAP_MS, LATE_MS, REVIEW_MS, answerSchema, begin, leave, nextScene, readBoard, take, type Board } from './room'
import { Harbour } from './Harbour'
import { QuestionCard, Table, type Seat } from './Board'
import { useChoiceText, useSceneText } from './text'

/*
  Snapshot in a room. Each round is a scene: every phone deals the same harbour from the
  round's seed and shows it for the depth's study time, then it goes and the questions go
  round the table, one player at a time. The player whose turn it is sends their pick, or
  their phone sends nothing picked when the turn's clock runs out; the host takes it,
  moves the turns on and scores the knockouts. After the scene's questions, or once the
  last players stand, the harbour shows again before the next scene or the results.
*/

export function SnapshotRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board snap-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per scene, so nothing from the last one leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const say = useChoiceText()
  const describe = useSceneText()
  const state = room.state!
  const roundNo = state.round
  const { seed, stage, step } = board
  const scene = useMemo(() => makeScene(state.depth, seed), [state.depth, seed])
  const questions = useMemo(() => makeQuestions(scene, seed), [scene, seed])
  const studyMs = LEVELS[state.depth].studyMs
  const [startedAt] = useState(() => Date.now())
  const [now, setNow] = useState(startedAt)
  const order = useMemo(() => Object.keys(state.scores), [state.scores])
  const p = board.play
  const playing = room.me.id in state.scores && (p ? (p.lives[room.me.id] ?? 0) > 0 : true)
  const myTurn = stage === 'ask' && p?.turn === room.me.id

  // When this phone saw the turn begin; its clock starts a moment later, once the last turn has been read
  const [seen, setSeen] = useState({ key: `${stage}:${step}`, at: startedAt })
  if (seen.key !== `${stage}:${step}`) setSeen({ key: `${stage}:${step}`, at: now })
  const turnFrom = seen.at + (step > 0 ? GAP_MS : 0)
  const left = stage === 'ask' ? Math.max(0, Math.min(TURN_MS, turnFrom + TURN_MS - now)) : TURN_MS

  /* ---------- Host rules ---------- */

  const apply = (fn: (b: Board, s: RoomState) => { board: Board; scores: Record<string, number> } | null) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.seed !== seed || s.round !== roundNo) return s
      const r = fn(b, s)
      return r ? { ...s, board: r.board, scores: r.scores } : s
    })

  // Hear the turn player's pick
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer' || !room.isHost) return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        apply((b, s) => take(b, s.scores, questions, msg.from, a.data.step, a.data.choice))
      }),
    // apply reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: the study ends for everyone at once
  useEffect(() => {
    if (!room.isHost || stage !== 'study') return
    const id = window.setTimeout(() => apply((b, s) => ({ board: begin(b, Object.keys(s.scores)), scores: s.scores })), Math.max(0, startedAt + studyMs - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, stage])

  // Host: a turn whose answer never came runs out
  useEffect(() => {
    if (!room.isHost || stage !== 'ask' || !p) return
    const turn = p.turn
    const id = window.setTimeout(() => apply((b, s) => take(b, s.scores, questions, turn, step, null)), Math.max(0, turnFrom + TURN_MS + LATE_MS - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, stage, step, turnFrom])

  // Host: anyone who left the room is out
  useEffect(() => {
    if (!room.isHost || !p || board.over) return
    const present = room.members.map((m) => m.id)
    if (standing(p).every((id) => present.includes(id))) return
    apply((b, s) => leave(b, s.scores, present))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, room.members, p, board.over])

  // Host: after the look back, the next scene or the results
  const advance = () =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.stage !== 'review' || b.seed !== seed || s.round !== roundNo) return s
      if (b.over || s.round >= s.rounds) return { ...s, phase: 'results', buzzed: null }
      return { ...s, round: s.round + 1, board: nextScene(b) }
    })
  useEffect(() => {
    if (!room.isHost || stage !== 'review') return
    const id = window.setTimeout(advance, REVIEW_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, stage])

  /* ---------- This phone ---------- */

  // A new stage may start with the board out of view (the lobby left the page scrolled down): bring it back
  const boardRef = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = boardRef.current?.querySelector<HTMLElement>('.snap-scene, .snap-card')
    if (!el) return
    const top = el.getBoundingClientRect().top
    if (top < parseFloat(getComputedStyle(el).scrollMarginTop) || top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    // only as a stage begins
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [])

  const sent = useRef(-1)
  const pick = (choice: number | null) => {
    if (!myTurn || sent.current === step) return
    sent.current = step
    room.actions.sendGame('answer', { round: roundNo, seed, step, choice })
    if (room.isHost) apply((b, s) => take(b, s.scores, questions, room.me.id, step, choice))
  }

  // Your turn's clock running out sends nothing picked, so the table need not wait for the host's
  const runOut = myTurn && left === 0 && now >= turnFrom
  useEffect(() => {
    if (runOut) pick(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runOut])

  const name = (id: string) => room.members.find((m) => m.id === id)?.name ?? ''
  const last = board.last
  const lastQ = last ? questions[last.q] : null

  // Sounds: your turn coming up, and how each turn went for you
  useEffect(() => {
    if (myTurn) play('tap')
  }, [myTurn, step])
  useEffect(() => {
    if (!last) return
    if (last.who === room.me.id) {
      play(last.kind === 'right' ? 'correct' : 'wrong')
      if (last.kind !== 'right') buzzDevice(80)
    }
    // only a new turn's outcome makes a sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  // How the last turn went, in words
  let lastText = ''
  if (last && lastQ) {
    const who = last.who === room.me.id ? t('snap.you') : name(last.who)
    if (last.kind === 'right') lastText = t('snap.lastRight', { name: who, choice: say(lastQ.choices[last.choice!]) })
    else {
      lastText = last.choice === null ? t('snap.lastTime', { name: who }) : t('snap.lastMiss', { name: who, choice: say(lastQ.choices[last.choice]) })
      if (last.out) lastText += ` ${t('snap.lastOut', { name: who })}`
      if (last.kind === 'revealed') lastText += ` ${t('snap.lastRevealed', { answer: say(lastQ.choices[last.answer]) })}`
    }
  }

  // What Pip says
  const standingNames = p ? standing(p).map(name) : []
  useEffect(() => {
    if (stage === 'study') onPip({ text: t('snap.pipStudy', { s: studyMs / 1000 }), key: `s${roundNo}`, pose: 'think' })
    else if (stage === 'review') {
      if (board.over) onPip({ text: standingNames.length === 1 ? t('snap.pipLastOne', { a: standingNames[0] }) : t('snap.pipLastTwo', { a: standingNames[0], b: standingNames[1] }), key: `o${roundNo}`, pose: 'cheer' })
      else if (roundNo >= state.rounds) onPip({ text: t('snap.pipCap'), key: `c${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('snap.pipReview'), key: `v${roundNo}`, pose: 'stand' })
    } else if (last?.out) onPip({ text: t('snap.pipOut', { name: name(last.who) }), key: `k${roundNo}:${step}`, pose: 'think' })
    else if (myTurn) onPip({ text: t('snap.pipYour'), key: `y${roundNo}:${step}`, pose: 'stand' })
    else if (p) onPip({ text: t('snap.pipTheirs', { name: name(p.turn) }), key: `t${roundNo}:${step}`, pose: 'stand' })
    // the names come from the board, which this follows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, step, roundNo, board.over, myTurn, onPip, t])

  const seats: Seat[] = order
    .filter((id) => room.members.some((m) => m.id === id))
    .map((id) => ({ id, name: name(id), lives: p ? (p.lives[id] ?? 0) : LIVES, turn: stage === 'ask' && p?.turn === id, me: id === room.me.id }))

  const q = stage === 'ask' && p ? questions[p.q] : null
  const studyLeft = Math.max(0, startedAt + studyMs - now)

  return (
    <div ref={boardRef} className="ice-board snap-board" data-stage={stage}>
      <div className="ice-stage">
        {stage === 'ask' && q && p ? (
          <QuestionCard
            key={`${p.q}`}
            q={q}
            k={p.q}
            n={QUESTIONS_PER_SCENE}
            crossed={p.crossed}
            who={myTurn ? t('snap.yourTurn') : t('snap.theirTurn', { name: name(p.turn) })}
            left={left}
            onPick={myTurn && left > 0 ? pick : undefined}
            last={lastText || undefined}
          />
        ) : (
          <figure className="snap-scene">
            <Harbour scene={scene} label={describe(scene)} />
            {stage === 'study' && (
              <div className="snap-study" aria-hidden="true">
                <span style={{ transform: `scaleX(${studyLeft / studyMs})` }} />
              </div>
            )}
          </figure>
        )}
      </div>

      <div className="ice-panel snap-panel">
        {stage === 'study' && (
          <p className="ice-status" role="status">
            {roundNo === 1 ? t('snap.studyFirst', { s: studyMs / 1000 }) : t('snap.study', { s: studyMs / 1000 })}
          </p>
        )}
        {stage === 'review' && (
          <div className="ice-reveal">
            {lastText && (
              <p className="snap-last" role="status">
                {lastText}
              </p>
            )}
            <p className="ice-next">{board.over || roundNo >= state.rounds ? t('iceberg.resultsIn', { n: Math.ceil(Math.max(0, REVIEW_MS - (now - seen.at)) / 1000) }) : t('snap.nextIn', { n: Math.ceil(Math.max(0, REVIEW_MS - (now - seen.at)) / 1000) })}</p>
            {room.isHost && (
              <button type="button" className="btn btn-secondary" onClick={advance}>
                {board.over || roundNo >= state.rounds ? t('rooms.showResults') : t('snap.nextNow')}
              </button>
            )}
          </div>
        )}
        {!playing && stage === 'ask' && <p className="ice-status">{room.me.id in state.scores ? t('snap.youreOut') : t('iceberg.watching')}</p>}
        <Table seats={seats} />
      </div>
    </div>
  )
}
