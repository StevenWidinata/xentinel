import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { QUESTION_MS, answerType, checkPlacement, emptyPlacement, makeRound, readGlintOptions, type Placed } from './logic'
import { LATE_MS, REVEAL_MS, firstBoard, messageSchema, nextStage, ranked, readBoard, scorePlayer, type Board, type Heard, type Result, type Stage } from './room'
import { AnswerList, AskPanel, GlintGrid, PlacePanel, Ranking } from './Board'
import { useGridInView, usePlacing } from './hooks'

/*
  Glint Grid in a room. Every phone deals the same gems from the round's seed and shows them
  for the same time from when the round began. Then everyone puts them back on their own
  phone, and the questions follow, each on every phone at once. The host moves the round
  on: a stage ends when everyone still here has sent theirs, or when its clock runs out.
  Placements and answers travel to every phone, so whoever hosts (even one who takes over
  mid-round) has them all; only the host scores them. A right answer gets up to 1 more for
  speed; the reveal ranks everyone by points, then by how quickly they got through.
*/

export function GlintRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board gg-board">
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
  const { seed, stage } = board
  // The choices are fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readGlintOptions(state.options), [state.options])
  const round = useMemo(() => makeRound(state.depth, seed, o.questions), [state.depth, seed, o.questions])
  const nq = round.questions.length
  const n = round.gems.length
  const placeMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const [now, setNow] = useState(startedAt)
  const sinksAt = startedAt + round.lookMs
  const heard = useRef(new Map<string, Heard>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [myPlace, setMyPlace] = useState<Placed[] | null>(null)
  const [mine, setMine] = useState<Record<number, number | null>>({})
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  // When this phone saw the stage begin, by the round's own clock: each question's countdown runs from there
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])

  /* ---------- Host rules ---------- */

  // Scores everyone's round, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = scorePlayer(round, heard.current.get(id), placeMs, name)
      scores[id] = (scores[id] ?? 0) + results[id].points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // From this stage to the next, or to the reveal after the last question
  const moveOn = (s: RoomState, from: Stage): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || b.stage !== from) return s
    const to = nextStage(from, nq)
    return to === null ? score(s) : { ...s, board: { ...b, stage: to, answered: [] } }
  }

  // Marks a player as in for this stage, and moves on as soon as everyone still here is
  const accept = (from: string, at: Stage) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || b.stage !== at || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      return present.every((id) => next.board.answered.includes(id)) ? moveOn(next, at) : next
    })

  // Hear everyone's placements and answers for this round, once each
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const m = messageSchema.safeParse(msg.data)
        if (!m.success || m.data.round !== roundNo || m.data.seed !== seed) return
        const h = heard.current.get(msg.from) ?? { answers: [] }
        const d = m.data
        if (d.kind === 'place') {
          if (h.place) return
          h.place = { placed: d.placed, ms: Date.now() - sinksAt }
        } else {
          if (h.answers[d.q]) return
          h.answers[d.q] = { answer: d.answer, ms: Date.now() - began(d.q) }
        }
        heard.current.set(msg.from, h)
        if (room.isHost) accept(msg.from, d.kind === 'place' ? 'place' : d.q)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when a stage's clock is up, move on with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const deadline = stage === 'place' ? sinksAt + placeMs + LATE_MS : seen.at + QUESTION_MS + LATE_MS
    const id = window.setTimeout(() => room.actions.update((s) => moveOn(s, stage)), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, stage, seen.at])

  // Host: a player who left, or a change of host, must not leave the rest waiting for the clock
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => [...heard.current].filter(([, h]) => (stage === 'place' ? h.place : h.answers[stage])).map(([id]) => id), accept: (id) => accept(id, stage), finish: () => room.actions.update((s) => moveOn(s, stage)) })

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

  const looking = !revealed && stage === 'place' && now < sinksAt
  const placeLeft = Math.max(0, sinksAt + placeMs - now)
  const placeLive = playing && !revealed && stage === 'place' && !looking && myPlace === null && placeLeft > 0
  const placing = usePlacing(round, placeLive)
  const q = typeof stage === 'number' && !revealed ? round.questions[stage] : null
  const qLeft = typeof stage === 'number' ? Math.max(0, seen.at + QUESTION_MS - now) : QUESTION_MS
  const answeredHere = typeof stage === 'number' && stage in mine
  const askLive = playing && q !== null && !answeredHere && qLeft > 0

  // A soft sound as the gems vanish, and as each question comes up
  useEffect(() => {
    if (!looking && !revealed) play('tap')
    // only the moment the stage changes makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looking, stage])

  const boardRef = useRef<HTMLDivElement>(null)
  useGridInView(boardRef, typeof stage === 'number')

  const sendPlace = (placed: Placed[]) => {
    if (myPlace !== null || !playing || revealed) return
    setMyPlace(placed)
    placing.letGo()
    heard.current.set(room.me.id, { ...(heard.current.get(room.me.id) ?? { answers: [] }), place: { placed, ms: Date.now() - sinksAt } })
    room.actions.sendGame('answer', { kind: 'place', round: roundNo, seed, placed })
    if (room.isHost) accept(room.me.id, 'place')
  }

  const sendAnswer = (k: number, answer: number | null) => {
    if (k in mine || !playing || revealed) return
    setMine((m) => ({ ...m, [k]: answer }))
    const h = heard.current.get(room.me.id) ?? { answers: [] }
    h.answers[k] = { answer, ms: Date.now() - began(k) }
    heard.current.set(room.me.id, h)
    room.actions.sendGame('answer', { kind: 'answer', round: roundNo, seed, q: k, answer })
    if (room.isHost) accept(room.me.id, k)
  }

  // When the placing clock runs out, or the room moves on first, whatever is down goes in, as it would solo
  const placeOver = playing && !revealed && !looking && myPlace === null && (placeLeft === 0 || stage !== 'place')
  useEffect(() => {
    if (placeOver) sendPlace(placing.placed)
    // sendPlace reads the gems as the clock ran out on them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeOver])

  // A question left alone goes in empty when its clock runs out, so the room need not wait
  const askOver = playing && q !== null && !answeredHere && qLeft === 0
  useEffect(() => {
    if (askOver && typeof stage === 'number') sendAnswer(stage, null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askOver])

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
  const top = rows[0]
  const all = rows.filter((r) => r.squares === n && r.numbers === n && r.right === nq)

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (all.length) onPip({ text: t('glint.pipRoomAll', { name: all[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.points > 0) onPip({ text: t('glint.pipRoomTop', { name: top.name, p: top.points }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('glint.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (typeof stage === 'number') {
      if (answeredHere) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}:${stage}`, pose: 'stand' })
      else onPip({ text: t('glint.pipAsk'), key: `q${roundNo}`, pose: 'think' })
    } else if (myPlace !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!looking) onPip({ text: t('glint.pipPlace'), key: `p${roundNo}`, pose: 'stand' })
    else onPip({ text: t('glint.pipLook', { n, s: (round.lookMs / 1000).toLocaleString() }), key: `s${roundNo}`, pose: 'think' })
    // all and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, stage, answeredHere, myPlace, looking, roundNo, round, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length
  const count = <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>

  // This phone's gems at the reveal, or the real ones for someone watching
  const shown = playing ? (myPlace ?? emptyPlacement(round)) : round.gems.map((g) => ({ cell: g.cell, number: g.number }))
  const view = looking
    ? ({ kind: 'look', round } as const)
    : revealed
      ? ({ kind: 'reveal', round, placed: shown, check: checkPlacement(round, shown) } as const)
      : stage === 'place'
        ? placeLive
          ? ({ kind: 'place', round, placed: placing.placed, selected: placing.selected, onCell: placing.onCell } as const)
          : ({ kind: 'place', round, placed: myPlace ?? placing.placed, selected: null } as const)
        : ({ kind: 'ask', round, onCell: askLive && q && answerType(q) === 'cell' ? (c: number) => sendAnswer(stage, c) : undefined } as const)

  return (
    <div ref={boardRef} className="ice-board gg-board" data-phase={revealed ? 'reveal' : looking ? 'look' : stage === 'place' ? 'place' : 'ask'}>
      <div className="ice-stage">
        <GlintGrid view={view} />
      </div>

      <div className="ice-panel gg-panel">
        {looking && <p className="ice-status">{t('glint.watch', { n })}</p>}

        {placeLive && <PlacePanel round={round} placing={placing} left={placeLeft} total={placeMs} onDone={() => sendPlace(placing.placed)} />}

        {stage === 'place' && !looking && !revealed && !placeLive && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : myPlace !== null ? t('glint.lockedPlace') : t('iceberg.timeUp')}
            {count}
          </p>
        )}

        {q && typeof stage === 'number' && (
          <AskPanel
            key={stage}
            round={round}
            q={q}
            k={stage}
            left={qLeft}
            onAnswer={askLive ? (a) => sendAnswer(stage, a) : undefined}
            after={
              !askLive && (
                <p className="ice-status" role="status">
                  {!playing ? t('iceberg.watching') : answeredHere && mine[stage] !== null ? t('glint.lockedAnswer') : t('iceberg.timeUp')}
                  {count}
                </p>
              )
            }
          />
        )}

        {revealed && (
          <div className="gg-reveal">
            <div className="ice-reveal">
              {playing && myResult && (
                <p className="ice-result" data-kind={myResult.points > 0 ? 'right' : 'miss'} role="status">
                  {myResult.ms === null ? t('current.nothingSent') : t('glint.tally', { s: myResult.squares, nums: myResult.numbers, n, q: myResult.right, nq, p: myResult.points })}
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
            <Ranking rows={rows} gems={n} questions={nq} me={room.me.id} />
            {playing && <AnswerList round={round} answers={round.questions.map((_, i) => mine[i] ?? null)} />}
          </div>
        )}
      </div>
    </div>
  )
}
