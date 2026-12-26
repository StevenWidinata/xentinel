import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { STUDY_MS, choiceIds, isRight, makeRound, netStays, readFoldOptions, roomPoints } from './logic'
import { FOLD_MS } from './LocalRound'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { AskPicture, Choices, FoldSea, FoldUp, NetView, Ranking, askMarks, marksFor, useAnswerText, useAsk, useChoiceText } from './Board'

/*
  Fold Lines in a room. Every phone deals the same net and question from the round's
  seed, and shows the net for the depth's study time from when the round began (at
  Shallow the question comes at once, with the net staying up beside it). Then
  everyone picks an answer on their own phone, once. Picks are broadcast to every phone,
  so whoever hosts (even one who takes over mid-round) has them all; only the host
  scores, reveals and moves on. A right answer scores 10 and up to 3 more the sooner it
  came; the reveal ranks right answers first, quickest first.
*/

export function FoldRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board fl-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const ask = useAsk()
  const answerText = useAnswerText()
  const choiceText = useChoiceText()
  const state = room.state!
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The choices are fixed for the whole match, so every phone deals the same round
  const o = useMemo(() => readFoldOptions(state.options), [state.options])
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { cube, question: q } = round
  const ids = useMemo(() => choiceIds(q), [q])
  const answerMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const stays = netStays(depth)
  const askAt = stays ? startedAt : startedAt + STUDY_MS[depth] + FOLD_MS
  const answers = useRef(new Map<string, { choice: string; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(() => Date.now())
  const [mine, setMine] = useState<string | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks and scores everyone's pick, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const ms = a ? Math.max(0, Math.min(600000, a.at - askAt)) : null
      const right = a ? isRight(q, a.choice) : false
      const points = roomPoints(right, ms ?? answerMs, answerMs)
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, choice: a?.choice ?? null, right, points, ms }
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

  // Hear everyone's picks for this round; one the question does not offer is dropped
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from) || !ids.includes(a.data.choice)) return
        answers.current.set(msg.from, { choice: a.data.choice, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed, ids],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, askAt + answerMs + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(score), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, askAt])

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

  // One clock for the round: the study, the fold, then the time to answer
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [revealed])
  const stage = revealed ? 'reveal' : now < askAt - FOLD_MS ? 'study' : now < askAt ? 'fold' : 'ask'
  const left = Math.max(0, askAt + answerMs - now)
  const timeUp = stage === 'ask' && left === 0

  useEffect(() => {
    if (stage === 'ask') play('go')
  }, [stage])

  const pick = (choice: string) => {
    if (mine !== null || !playing || stage !== 'ask' || timeUp) return
    setMine(choice)
    answers.current.set(room.me.id, { choice, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, choice })
    if (room.isHost) accept(room.me.id)
    play('tap')
  }

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult?.right ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(
    () => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []),
    [revealed, room.members],
  )
  const rightRows = rows.filter((r) => r.right)
  const answer = answerText(q)

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (rightRows.length) onPip({ text: t('fold.pipRoomRight', { n: rightRows.length, name: rightRows[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('fold.pipRoomNone', { answer }), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (stage === 'ask') onPip({ text: stays ? t('fold.pipAskNet') : t('fold.pipAsk'), key: `a${roundNo}`, pose: 'stand' })
    else if (stage === 'fold') onPip({ text: t('fold.pipFold'), key: `f${roundNo}`, pose: 'think' })
    else onPip({ text: t('fold.pipStudy'), key: `s${roundNo}`, pose: 'think' })
    // rightRows is rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, stage, roundNo, answer, onPip, t])

  const live = stage === 'ask' && playing && mine === null && !timeUp
  const answered = board.answered.length
  const players = Object.keys(state.scores).length
  const secs = Math.max(0, Math.ceil((askAt - FOLD_MS - now) / 1000))

  let resultText = ''
  if (myResult) {
    if (myResult.right) resultText = t('fold.gained', { name: t('play.you'), n: myResult.points })
    else if (myResult.choice === null) resultText = t('fold.noAnswer', { answer })
    else resultText = t('fold.wrong', { answer })
  }

  return (
    <div className="ice-board fl-board" data-phase={stage}>
      <div className="ice-stage">
        <FoldSea
          phase={stage}
          skyLabel={stage === 'study' || stage === 'fold' ? t('fold.foldsIn') : t('fold.question')}
          sky={stage === 'study' || stage === 'fold' ? t('fold.seconds', { n: stage === 'fold' ? 0 : secs }) : ask(q)}
        >
          {stage === 'study' || stage === 'fold' ? (
            <div className="fl-net-wrap" data-folding={stage === 'fold' || undefined}>
              <NetView cells={cube.cells} symbols={cube.symbols} />
            </div>
          ) : stage === 'ask' ? (
            stays ? (
              <div className="fl-with-net">
                <div className="fl-net-wrap">
                  <NetView cells={cube.cells} symbols={cube.symbols} marks={askMarks(q)} />
                </div>
                {q.kind === 'top' && <AskPicture q={q} />}
              </div>
            ) : (
              <AskPicture q={q} />
            )
          ) : (
            <FoldUp cells={cube.cells} symbols={cube.symbols} marks={marksFor(q)} />
          )}
        </FoldSea>
      </div>

      <div className="ice-panel fl-panel">
        {(stage === 'study' || stage === 'fold') && <p className="ice-status">{t('fold.watch')}</p>}

        {stage === 'ask' && (
          <div className="fl-ask">
            <Choices q={q} label={t('fold.answers')} enabled={live} onPick={pick} focus={live} />
            <div className="fl-ask-bar">
              <p className="ice-status" role="status">
                {!playing ? t('iceberg.watching') : mine !== null ? t('fold.lockedIn', { answer: choiceText(q, mine) }) : timeUp ? t('iceberg.timeUp') : t('fold.pickOne')}
                {(mine !== null || !playing || timeUp) && <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>}
              </p>
              {live && <AnswerClock left={left} total={answerMs} />}
            </div>
          </div>
        )}

        {revealed && (
          <div className="fl-ask">
            <Choices q={q} label={t('fold.answers')} enabled={false} onPick={() => {}} revealed picked={myResult?.choice ?? null} />
            <div className="ice-reveal">
              {playing && (
                <p className="ice-result" data-kind={myResult?.right ? 'right' : 'miss'} role="status">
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
            <Ranking rows={rows} q={q} me={room.me.id} />
          </div>
        )}
      </div>
    </div>
  )
}
