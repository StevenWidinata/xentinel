import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { makeSky, readTraceOptions, roomPoints, skyAt, trace, validRun } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { Picker, Ranking, StarSky } from './Board'

/*
  Star Trace in a room. Every phone deals the same sky from the round's seed and plays it
  from when the round began. Then everyone picks a constellation and taps it out on their
  own phone. A trace goes in by itself on a slip, the whole order or time up, or early with
  Stop here, and travels to every phone, so whoever hosts (even one who takes over
  mid-round) has them all. Only the host checks each trace against its own sky, scores it,
  reveals and moves on. A whole constellation gets up to 3 more for speed; the reveal
  ranks everyone by points, then by how quickly they finished.
*/

export function TraceRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board st-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

interface Trace {
  picked: number | null
  taps: number[]
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The clock is fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readTraceOptions(state.options), [state.options])
  const sky = useMemo(() => makeSky(depth, seed), [depth, seed])
  const n = sky.constellations.length
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const doneAt = startedAt + sky.doneAt
  const answers = useRef(new Map<string, Trace & { at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(() => Date.now())
  const [picked, setPicked] = useState<number | null>(null)
  const [taps, setTaps] = useState<number[]>([])
  const [mine, setMine] = useState<(Trace & { how: 'done' | 'stopped' | 'time' }) | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks and scores everyone's trace, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const ms = a ? Math.max(0, Math.min(600000, a.at - doneAt)) : null
      const tr = a && a.picked !== null ? trace(sky.constellations[a.picked].order, a.taps) : null
      const points = tr ? roomPoints(tr, ms ?? roundMs, roundMs) : 0
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, picked: a?.picked ?? null, right: tr?.right ?? 0, whole: tr?.whole ?? false, points, ms }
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

  // Hear everyone's traces for this round; one that could not have come from this sky is dropped
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from) || !validRun(sky, a.data.picked, a.data.taps)) return
        answers.current.set(msg.from, { picked: a.data.picked, taps: a.data.taps, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed, sky],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, doneAt + roundMs + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(score), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, doneAt])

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

  // One clock for the whole round: which light is up, then how long is left to pick and tap
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 40)
    return () => window.clearInterval(id)
  }, [revealed])
  const watching = now < doneAt && !revealed
  const at = skyAt(sky, now - startedAt)
  const left = Math.max(0, doneAt + roundMs - now)

  // A soft tick as each light comes up
  const litKey = watching && at.lit ? `${at.lit.c}-${at.lit.i}` : ''
  useEffect(() => {
    if (litKey) play('tap')
  }, [litKey])

  const send = (run: Trace, how: 'done' | 'stopped' | 'time') => {
    if (mine !== null || !playing || revealed) return
    setMine({ ...run, how })
    answers.current.set(room.me.id, { ...run, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, picked: run.picked, taps: run.taps })
    if (room.isHost) accept(room.me.id)
  }

  // When the clock runs out, whatever was tapped goes in, as it would solo
  const timeUp = !watching && !revealed && left === 0
  useEffect(() => {
    if (timeUp) send({ picked, taps }, 'time')
    // send reads the taps as the clock ran out on them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

  const live = !watching && !revealed && playing && mine === null && !timeUp

  // Once a star is down the pick is locked in
  const pick = (c: number) => {
    if (!live || taps.length) return
    setPicked(c)
    play('tap')
  }
  const tap = (star: number) => {
    if (!live || picked === null) return
    const run = [...taps, star]
    const tr = trace(sky.constellations[picked].order, run)
    setTaps(run)
    if (tr.slipped || tr.whole) send({ picked, taps: run }, 'done')
    play(tr.slipped ? 'wrong' : 'tap')
  }
  const stop = () => {
    if (picked === null || !taps.length) return
    send({ picked, taps }, 'stopped')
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
  const top = rows[0]
  const wholes = rows.filter((r) => r.whole)

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (wholes.length) onPip({ text: t('trace.pipRoomWhole', { n: wholes.length, name: top.name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.points > 0) onPip({ text: t('trace.pipRoomTop', { name: top.name, p: top.points }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('trace.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!watching) onPip({ text: picked === null ? t('trace.pipPick') : t('trace.pipTap'), key: `p${roundNo}${picked === null}`, pose: 'stand' })
    else onPip({ text: t('trace.pipWatch', { n }), key: `w${roundNo}`, pose: 'think' })
    // wholes and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, watching, picked, roundNo, n, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    const total = myResult.picked === null ? 0 : sky.constellations[myResult.picked].order.length
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.whole) resultText = t('trace.whole', { n: myResult.points })
    else if (myResult.right > 0) resultText = t(mine?.how === 'time' ? 'trace.someTime' : mine?.how === 'stopped' ? 'trace.someStopped' : 'trace.some', { k: myResult.right, total, n: myResult.points })
    else if (myResult.picked === null) resultText = t('trace.timeNoPick')
    else resultText = mine?.taps.length ? t('trace.none') : t('trace.timeNone')
  }

  // The sky: playing; then this phone's pick and taps; at the reveal, this phone's trace, or the top trace for someone watching
  const shownPick = playing ? (mine?.picked ?? picked) : (top?.picked ?? null)
  const view = watching
    ? ({ kind: 'watch', lit: at.lit, playing: at.playing } as const)
    : revealed
      ? ({ kind: 'reveal', picked: shownPick, taps: playing ? (mine?.taps ?? taps) : [] } as const)
      : ({ kind: 'trace', picked: mine?.picked ?? picked, taps: mine?.taps ?? taps, onTap: live ? tap : undefined } as const)
  const total = picked === null ? 0 : sky.constellations[picked].order.length

  return (
    <div className="ice-board st-board" data-phase={revealed ? 'reveal' : watching ? 'watch' : 'trace'}>
      <div className="ice-stage">
        <div className="st-field">
          <StarSky sky={sky} view={view} />
          {live && <Picker sky={sky} picked={picked} onPick={pick} locked={taps.length > 0} />}
        </div>
      </div>

      <div className="ice-panel st-panel">
        {watching && <p className="ice-status">{at.playing === null ? t('trace.watch', { n }) : t('trace.watching', { c: at.playing + 1, n })}</p>}

        {live && (
          <div className="st-trace-bar">
            <p className="st-hint" aria-live="polite">
              {picked === null ? t('trace.hintPick') : taps.length ? t('trace.progress', { k: taps.length, n: total }) : t('trace.hintTap')}
            </p>
            <div className="st-trace-end">
              {taps.length > 0 && (
                <button type="button" className="btn btn-secondary" onClick={stop}>
                  {t('trace.stop')}
                </button>
              )}
              <AnswerClock left={left} total={roundMs} />
            </div>
          </div>
        )}

        {!watching && !revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null ? t('trace.lockedIn') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="st-reveal">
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
            <Ranking rows={rows} sky={sky} me={room.me.id} />
          </div>
        )}
      </div>
    </div>
  )
}
