import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { check, makeField, readFloeOptions, roomPoints, validFilled, type Cell } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { FloeGrid, Ranking } from './Board'

/*
  Hidden Floes in a room. Every phone deals the same field from the round's seed and shows
  it for the same time from when the round began. Then everyone rebuilds on their own
  phone. A grid goes in with Done, or by itself when the clock runs out, and travels to
  every phone, so whoever hosts (even one who takes over mid-round) has them all. Only the
  host checks and scores them, reveals and moves on. A perfect grid gets up to 3 more for
  speed; the reveal ranks everyone by points, then by how quickly they finished.
*/

export function FloesRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board hf-board">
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
  const o = useMemo(() => readFloeOptions(state.options), [state.options])
  const field = useMemo(() => makeField(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const sinksAt = startedAt + field.lookMs
  const answers = useRef(new Map<string, { filled: Cell[]; at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(() => Date.now())
  const [filled, setFilled] = useState<Cell[]>([])
  const [mine, setMine] = useState<Cell[] | null>(null)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Checks and scores everyone's grid, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const ms = a ? Math.max(0, Math.min(600000, a.at - sinksAt)) : null
      const c = a ? check(field, a.filled) : null
      const points = c ? roomPoints(c, ms ?? roundMs, roundMs) : 0
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = { name, exact: c?.exact.length ?? 0, near: c?.near.length ?? 0, wrong: c?.wrong.length ?? 0, perfect: c?.perfect ?? false, points, ms }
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

  // Hear everyone's grids for this round; one that names a cell twice is dropped
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from) || !validFilled(a.data.filled, field.size)) return
        answers.current.set(msg.from, { filled: a.data.filled, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, sinksAt + roundMs + LATE_MS - Date.now())
    const id = window.setTimeout(() => room.actions.update(score), wait)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed, sinksAt])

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

  // One clock for the whole round: how long the floes still show, then how long is left to rebuild
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => setNow(Date.now()), 50)
    return () => window.clearInterval(id)
  }, [revealed])
  const looking = now < sinksAt && !revealed
  const left = Math.max(0, sinksAt + roundMs - now)

  // A soft sound as the floes sink
  useEffect(() => {
    if (!looking && !revealed) play('tap')
    // only the moment they sink makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looking])

  const send = (cells: Cell[]) => {
    if (mine !== null || !playing || revealed) return
    setMine(cells)
    answers.current.set(room.me.id, { filled: cells, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, filled: cells })
    if (room.isHost) accept(room.me.id)
  }

  // When the clock runs out, whatever is filled goes in, as it would solo
  const timeUp = !looking && !revealed && left === 0
  useEffect(() => {
    if (timeUp) send(filled)
    // send reads the grid as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

  const live = !looking && !revealed && playing && mine === null && !timeUp
  const flip = (c: Cell) => {
    if (!live) return
    setFilled((f) => (f.includes(c) ? f.filter((x) => x !== c) : [...f, c]))
    play('tap')
  }
  const done = () => {
    if (!filled.length) return
    send(filled)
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
  const top = rows[0]
  const perfects = rows.filter((r) => r.perfect)

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (perfects.length) onPip({ text: t('floes.pipRoomPerfect', { n: perfects.length, name: perfects[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.points > 0) onPip({ text: t('floes.pipRoomTop', { name: top.name, p: top.points }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('floes.pipRoomNone'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine !== null) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (!looking) onPip({ text: t('floes.pipRebuild'), key: `b${roundNo}`, pose: 'stand' })
    else onPip({ text: t('floes.pipLook', { n: field.floes.length, s: (field.lookMs / 1000).toLocaleString() }), key: `s${roundNo}`, pose: 'think' })
    // perfects and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, looking, roundNo, field, onPip, t])

  const answered = board.answered.length
  const players = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    if (myResult.ms === null) resultText = t('current.nothingSent')
    else if (myResult.perfect) resultText = t('floes.perfect', { n: myResult.points })
    else if (!mine?.length) resultText = t('floes.timeNone')
    else resultText = t('floes.tally', { e: myResult.exact, near: myResult.near, w: myResult.wrong, n: myResult.points })
  }

  // The water: the floes; then this phone's grid; at the reveal, this phone's grid marked, or the floes themselves for someone watching
  const view = looking
    ? ({ kind: 'look', field, left: Math.max(0, (sinksAt - now) / field.lookMs) } as const)
    : revealed
      ? ({ kind: 'reveal', check: check(field, playing ? (mine ?? []) : field.cells) } as const)
      : live
        ? ({ kind: 'rebuild', filled, onFlip: flip } as const)
        : ({ kind: 'rebuild', filled: mine ?? filled } as const)

  return (
    <div className="ice-board hf-board" data-phase={revealed ? 'reveal' : looking ? 'look' : 'rebuild'}>
      <div className="ice-stage">
        <FloeGrid size={field.size} view={view} />
      </div>

      <div className="ice-panel hf-panel">
        {looking && <p className="ice-status">{t('floes.watch', { n: field.floes.length })}</p>}

        {live && (
          <div className="hf-bar">
            <p className="hf-hint" aria-live="polite">
              {filled.length === 1 ? t('floes.filledOne') : filled.length ? t('floes.filled', { k: filled.length }) : t('floes.hint')}
            </p>
            <div className="hf-bar-end">
              <button type="button" className="btn btn-quiet" disabled={!filled.length} onClick={() => setFilled([])}>
                {t('floes.clear')}
              </button>
              <button type="button" className="btn btn-primary" disabled={!filled.length} onClick={done}>
                {t('floes.done')}
              </button>
              <AnswerClock left={left} total={roundMs} />
            </div>
          </div>
        )}

        {!looking && !revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine !== null ? t('floes.lockedIn') : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total: players })}</span>
          </p>
        )}

        {revealed && (
          <div className="hf-reveal">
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
            <Ranking rows={rows} me={room.me.id} />
          </div>
        )}
      </div>
    </div>
  )
}
