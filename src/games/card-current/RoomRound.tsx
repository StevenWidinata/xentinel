import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { STUDY_CAP_MS, emptyRebuild, inPlace, lift, makeDeal, place, readCurrentOptions, roomPoints, validRebuild, type Card, type Rebuild } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { CurrentSea, Ranking, Tray } from './Board'

/*
  Card Current in a room. Every phone deals the same deck from the round's seed and lays
  the row face up. Each player studies as long as they like, up to a minute, then presses
  Start rebuilding (or the minute presses it for them), and their own rebuild clock starts.
  A rebuild goes in with Done, or by itself when that clock runs out, and travels to every
  phone, so whoever hosts (even one who takes over mid-round) has them all. Only the host
  checks and scores them, reveals and moves on. Time counts from when the row first
  showed, study and rebuild together: a whole run in order gets up to 3 more for speed,
  and the reveal ranks everyone by cards in place, then by that time.
*/

export function CurrentRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board cc-board">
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
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The clock is fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readCurrentOptions(state.options), [state.options])
  const deal = useMemo(() => makeDeal(depth, seed), [depth, seed])
  const n = deal.order.length
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  // The longest a round can run for anyone: the whole minute of study, then the whole clock
  const windowMs = STUDY_CAP_MS + roundMs
  // When this phone's row sank, by Start rebuilding or the end of the minute
  const [sankAt, setSankAt] = useState<number | null>(null)
  const answers = useRef(new Map<string, { rebuild: Rebuild; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(() => Date.now())
  const [rebuild, setRebuild] = useState<Rebuild>(() => emptyRebuild(deal))
  const [mine, setMine] = useState<Rebuild | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks and scores everyone's rebuild, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const ms = a ? Math.max(0, Math.min(600000, a.at - startedAt)) : null
      const right = a ? inPlace(deal, a.rebuild) : 0
      const points = a ? roomPoints(deal, a.rebuild, ms ?? windowMs, windowMs) : 0
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, right, points, ms }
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

  // Hear everyone's rebuilds for this round; one that could not have come from this deal is dropped
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from) || !validRebuild(deal, a.data.rebuild)) return
        answers.current.set(msg.from, { rebuild: a.data.rebuild as Rebuild, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed, deal],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, startedAt + windowMs + LATE_MS - Date.now())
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

  // One clock for the whole round: the minute of study, then how long is left to rebuild
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [revealed])
  const studyLeft = Math.max(0, startedAt + STUDY_CAP_MS - now)
  // Once the minute runs out with the row still up, it sinks by itself
  const sunk = sankAt ?? (studyLeft === 0 ? startedAt + STUDY_CAP_MS : null)
  const studying = sunk === null && !revealed
  const left = Math.max(0, (sunk ?? startedAt + STUDY_CAP_MS) + roundMs - now)
  const startRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const id = window.setTimeout(() => startRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [])
  const sink = () => {
    if (!studying) return
    setSankAt(Date.now())
    play('tap')
  }

  const send = (r: Rebuild) => {
    if (mine !== null || !playing || revealed) return
    setMine(r)
    answers.current.set(room.me.id, { rebuild: r, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, rebuild: r })
    if (room.isHost) accept(room.me.id)
  }

  // When the clock runs out, whatever is placed goes in, as it would solo
  const timeUp = !studying && !revealed && left === 0
  useEffect(() => {
    if (timeUp) send(rebuild)
    // send reads the rebuild as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

  const live = !studying && !revealed && playing && mine === null && !timeUp
  const doneRef = useRef<HTMLButtonElement>(null)
  const pick = (card: Card) => {
    if (!live) return
    const at = rebuild.indexOf(card)
    const next = at >= 0 ? lift(rebuild, at) : place(rebuild, card)
    setRebuild(next)
    play('tap')
    if (at < 0 && !next.includes(null)) window.setTimeout(() => doneRef.current?.focus({ preventScroll: true }), 0)
  }
  const full = !rebuild.includes(null)
  const done = () => {
    if (!full) return
    send(rebuild)
    play('tap')
  }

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
  const whole = rows.filter((r) => r.right === n)
  const top = rows[0]

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (whole.length) onPip({ text: t('current.pipRoomAll', { n: whole.length, name: whole[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.right > 0) onPip({ text: t('current.pipRoomSome', { name: top.name, k: top.right, n }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('current.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!studying) onPip({ text: t('current.pipRebuild'), key: `b${roundNo}`, pose: 'stand' })
    else onPip({ text: t('current.pipRoomStudy', { n }), key: `s${roundNo}`, pose: 'think' })
    // whole and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, studying, roundNo, n, depth, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.right === n) resultText = t('current.all', { n: myResult.points })
    else if (myResult.right > 0) resultText = t('current.some', { k: myResult.right, total: n, n: myResult.points })
    else resultText = mine?.every((c) => c === null) ? t('current.timeUp') : t('current.none')
  }

  // The sea: the turning deck; then this phone's slots; at the reveal, this phone's run marked, or the run itself for someone watching
  const view = studying
    ? ({ kind: 'study' } as const)
    : revealed
      ? ({ kind: 'reveal', rebuild: playing ? (mine ?? emptyRebuild(deal)) : deal.order } as const)
      : live
        ? ({ kind: 'rebuild', rebuild, onLift: (slot: number) => setRebuild((r) => lift(r, slot)) } as const)
        : ({ kind: 'rebuild', rebuild: mine ?? rebuild } as const)

  return (
    <div className="ice-board cc-board" data-phase={revealed ? 'reveal' : studying ? 'study' : 'rebuild'}>
      <div className="ice-stage">
        <CurrentSea deal={deal} view={view} />
      </div>

      <div className="ice-panel cc-panel">
        {studying && (
          <div className="cc-study">
            <p className="cc-hint">{playing ? t('current.watchRoom') : t('current.watchOthers')}</p>
            <div className="cc-rebuild-end">
              {playing && (
                <button ref={startRef} type="button" className="btn btn-primary" onClick={sink}>
                  {t('current.startRebuild')}
                </button>
              )}
              <AnswerClock left={studyLeft} total={STUDY_CAP_MS} />
            </div>
          </div>
        )}

        {live && (
          <div className="cc-rebuild">
            <Tray deal={deal} rebuild={rebuild} onPick={pick} />
            <div className="cc-rebuild-bar">
              <p className="cc-hint">{full ? t('current.hintFull') : t('current.hint')}</p>
              <div className="cc-rebuild-end">
                <button ref={doneRef} type="button" className="btn btn-primary" disabled={!full} onClick={done}>
                  {t('current.done')}
                </button>
                <AnswerClock left={left} total={roundMs} />
              </div>
            </div>
          </div>
        )}

        {!studying && !revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null ? t('current.lockedIn') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="cc-reveal">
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
            <Ranking rows={rows} total={n} me={room.me.id} />
          </div>
        )}
      </div>
    </div>
  )
}
