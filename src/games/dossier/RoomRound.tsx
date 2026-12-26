import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { QUESTION_MS, makeFile, makeQuestions, readDossierOptions } from './logic'
import { LATE_MS, REVEAL_MS, boardAfter, messageSchema, nextStage, ranked, readBoard, scorePlayer, type Board, type Heard, type Result, type Stage } from './room'
import { AnswerList, Closed, Folder, Ranking, Sheet, Slip } from './Board'
import { useFolderInView } from './hooks'

/*
  Dossier in a room. Every phone deals the same file from the round's seed and opens it for
  the same time; it shuts sooner only once everyone is ready. Then each question comes up on
  every phone at once, and the host moves on when everyone still here has answered or the
  clock is out. Answers travel to every phone, so whoever hosts (even one who takes over
  mid-round) has them all; only the host scores them. The reveal marks each phone's own
  answers on the file and ranks everyone by points, then speed.
*/

export function DossierRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board ds-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last file leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const roundNo = state.round
  const { seed, stage, kind, reveal: revealed } = board
  const studyMs = readDossierOptions(state.options).study * 1000
  const file = useMemo(() => makeFile(state.depth, seed, kind), [state.depth, seed, kind])
  const questions = useMemo(() => makeQuestions(file, seed), [file, seed])
  const n = questions.length
  const playing = room.me.id in state.scores

  const [startedAt] = useState(() => Date.now())
  const [now, setNow] = useState(startedAt)
  const [ready, setReady] = useState(false)
  const [mine, setMine] = useState<Record<number, number | null>>({})
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const heard = useRef(new Map<string, Heard>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })

  // When this phone saw the stage begin: each question's countdown runs from there
  const [seen, setSeen] = useState<{ stage: Stage; at: number }>({ stage, at: startedAt })
  if (seen.stage !== stage) setSeen({ stage, at: now })
  // The same moment to the millisecond, for timing answers as they arrive
  const questionAt = useRef(new Map<number, number>())
  const began = (k: number) => {
    if (!questionAt.current.has(k)) questionAt.current.set(k, Date.now())
    return questionAt.current.get(k)!
  }
  useEffect(() => {
    if (typeof stage === 'number') began(stage)
  }, [stage])

  /* ---------- Host rules ---------- */

  /** The board, if the room is still on this file and not yet scored */
  const current = (s: RoomState) => {
    const b = readBoard(s)
    return b && !b.reveal && b.seed === seed && s.round === roundNo ? b : null
  }

  // From this stage to the next, or to the scores after the last question
  const moveOn = (s: RoomState, from: Stage): RoomState => {
    const b = current(s)
    if (!b || b.stage !== from) return s
    const to = nextStage(from, n)
    if (to !== null) return { ...s, board: { ...b, stage: to, answered: [] } }
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(scores)) {
      results[id] = scorePlayer(questions, heard.current.get(id), members.current.find((m) => m.id === id)?.name ?? '')
      scores[id] += results[id].points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // Marks a player as in for this stage, and moves on as soon as everyone still here is
  const accept = (from: string, at: Stage) =>
    room.actions.update((s) => {
      const b = current(s)
      if (!b || b.stage !== at || !(from in s.scores) || b.answered.includes(from)) return s
      const answered = [...b.answered, from]
      const next = { ...s, board: { ...b, answered } }
      return members.current.every((m) => !(m.id in s.scores) || answered.includes(m.id)) ? moveOn(next, at) : next
    })

  // Hears everyone's answers to this file, once each
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const m = messageSchema.safeParse(msg.data)
        if (!m.success || m.data.round !== roundNo || m.data.seed !== seed) return
        const d = m.data
        if (d.kind === 'answer') {
          const h = heard.current.get(msg.from) ?? []
          if (h[d.q]) return
          h[d.q] = { choice: d.choice, ms: Date.now() - began(d.q) }
          heard.current.set(msg.from, h)
        }
        if (room.isHost) accept(msg.from, d.kind === 'ready' ? 'study' : d.q)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when a stage's clock is up, move on with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const deadline = stage === 'study' ? startedAt + studyMs : seen.at + QUESTION_MS + LATE_MS
    const id = window.setTimeout(() => room.actions.update((s) => moveOn(s, stage)), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, stage, seen.at])

  // Host: a player who left, or a change of host, must not leave the rest waiting for the clock
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => (stage === 'study' ? [] : [...heard.current].filter(([, h]) => h[stage]).map(([id]) => id)), accept: (id) => accept(id, stage), finish: () => room.actions.update((s) => moveOn(s, stage)) })

  // Host: after the reveal, on to the next file or the results
  const advance = () =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b?.reveal || b.seed !== seed || s.round !== roundNo) return s
      if (s.round >= s.rounds) return { ...s, phase: 'results', buzzed: null }
      return { ...s, round: s.round + 1, board: boardAfter(b) }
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

  const phase = revealed ? 'reveal' : stage === 'study' ? 'study' : 'ask'
  const studyLeft = Math.max(0, startedAt + studyMs - now)
  const left = typeof stage === 'number' ? Math.max(0, seen.at + QUESTION_MS - now) : QUESTION_MS
  const answeredHere = typeof stage === 'number' && stage in mine
  const live = playing && phase === 'ask' && !answeredHere && left > 0

  const boardRef = useRef<HTMLDivElement>(null)
  useFolderInView(boardRef, phase)

  // A soft sound as each question comes up, and one for how this phone's player did
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (phase === 'ask') play('tap')
    else if (phase === 'reveal' && playing) play(myResult && myResult.points > 0 ? 'correct' : 'wrong')
    // only the moment the stage changes makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stage])

  const sendReady = () => {
    if (ready || !playing || stage !== 'study') return
    setReady(true)
    room.actions.sendGame('answer', { kind: 'ready', round: roundNo, seed })
    if (room.isHost) accept(room.me.id, 'study')
  }

  const sendAnswer = (k: number, choice: number | null) => {
    if (k in mine || !playing || revealed) return
    setMine((m) => ({ ...m, [k]: choice }))
    const h = heard.current.get(room.me.id) ?? []
    h[k] = { choice, ms: Date.now() - began(k) }
    heard.current.set(room.me.id, h)
    room.actions.sendGame('answer', { kind: 'answer', round: roundNo, seed, q: k, choice })
    if (room.isHost) accept(room.me.id, k)
  }

  // A question left alone goes in empty when its clock runs out, so the room need not wait
  const timeUp = playing && phase === 'ask' && !answeredHere && left === 0
  useEffect(() => {
    if (timeUp && typeof stage === 'number') sendAnswer(stage, null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

  const rows = useMemo(() => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r })) : []), [revealed])

  // What Pip says
  useEffect(() => {
    if (revealed) {
      const top = rows[0]
      const key = `r${roundNo}`
      if (top?.right === n) onPip({ text: t('dossier.pipRoomAll', { name: top.name }), key, pose: 'cheer' })
      else if (top?.points) onPip({ text: t('dossier.pipRoomTop', { name: top.name, p: top.points }), key, pose: 'cheer' })
      else onPip({ text: t('dossier.pipRoomNone'), key, pose: 'think' })
    } else if (phase === 'study') onPip({ text: t('dossier.pipStudy', { s: studyMs / 1000 }), key: `s${roundNo}`, pose: 'think' })
    else onPip({ text: t('dossier.pipAsk'), key: `q${roundNo}`, pose: 'stand' })
  }, [revealed, rows, phase, roundNo, n, studyMs, onPip, t])

  const total = Object.keys(state.scores).length
  const last = state.round >= state.rounds
  const answers = questions.map((_, i) => mine[i] ?? null)

  return (
    <div ref={boardRef} className="ice-board ds-board" data-phase={phase}>
      <div className="ice-stage">
        <Folder kind={kind}>
          {phase === 'ask' && typeof stage === 'number' ? (
            <Slip
              key={stage}
              file={file}
              q={questions[stage]}
              k={stage}
              n={n}
              left={left}
              onAnswer={live ? (c) => sendAnswer(stage, c) : undefined}
              picked={mine[stage]}
              after={
                <p className="ds-slip-status" role="status">
                  {!playing ? t('iceberg.watching') : !answeredHere ? t('dossier.pickOne') : mine[stage] === null ? t('iceberg.timeUp') : t('dossier.lockedAnswer')}
                  <span>{t('iceberg.answered', { n: board.answered.length, total })}</span>
                </p>
              }
            />
          ) : phase === 'study' && studyLeft === 0 ? (
            <Closed>{t('dossier.shut')}</Closed>
          ) : (
            <Sheet file={file} questions={questions} answers={revealed && playing ? answers : undefined} />
          )}
        </Folder>
      </div>

      {phase !== 'ask' && (
        <div className="ice-panel">
          {!revealed ? (
            <div className="ds-bar">
              <p className="ice-status" role="status">
                {!playing ? t('iceberg.watching') : ready ? t('dossier.readyWait') : t('dossier.studying', { n })}
                <span className="ice-count">{t('dossier.readyCount', { n: board.answered.length, total })}</span>
              </p>
              <div className="ds-bar-end">
                {playing && !ready && (
                  <button type="button" className="btn btn-primary" onClick={sendReady}>
                    {t('dossier.ready')}
                  </button>
                )}
                <AnswerClock left={studyLeft} total={studyMs} />
              </div>
            </div>
          ) : (
            <div className="ds-reveal">
              <div className="ice-reveal">
                {playing && myResult && (
                  <p className="ice-result" data-kind={myResult.points > 0 ? 'right' : 'miss'} role="status">
                    {t('dossier.tally', { k: myResult.right, n, p: myResult.points })}
                  </p>
                )}
                <p className="ice-next">{t(last ? 'iceberg.resultsIn' : 'dossier.nextIn', { n: Math.ceil(nextIn / 1000) })}</p>
                {room.isHost && (
                  <button type="button" className="btn btn-secondary" onClick={advance}>
                    {t(last ? 'rooms.showResults' : 'dossier.nextFile')}
                  </button>
                )}
              </div>
              <Ranking rows={rows} questions={n} me={room.me.id} />
              {playing && <AnswerList file={file} questions={questions} answers={answers} />}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
