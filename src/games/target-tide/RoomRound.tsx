import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { answerValue, makeRound, playable, readTideOptions, roomPoints, trim, type Step, type Tile } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, ranked, readBoard, type Board, type Result } from './room'
import { BuildBar, Ranking, TideSea, Working } from './Board'
import { settle, useBuild } from './build'

/*
  Target Tide in a room. Every phone deals the same numbers and target from the round's
  seed, and everyone builds on their own phone. Each player answers once; when the clock
  runs out, a phone that hasn't answered sends the closest number it made. Answers travel
  as merges, so the host replays each one before it counts, and only the host scores,
  reveals and moves on. The reveal ranks everyone's working, closest first.
*/

export function TideRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board tide-board">
        <div className="ice-stage">
          <div className="tide-stage" />
        </div>
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

type Answer = { steps: Step[]; tile: number }

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const roundNo = state.round
  const { seed } = board
  // The choices are fixed for the whole match, so every phone deals the same round
  const o = useMemo(() => playable(depth, readTideOptions(state.options)), [depth, state.options])
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { numbers, target, solution } = round
  const roundMs = o.time * 1000
  const build = useBuild(numbers, o.ops)
  const [startedAt] = useState(() => Date.now())
  const answers = useRef(new Map<string, Answer & { at: number }>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [mine, setMine] = useState<{ value: number; off: number } | null>(null)
  const [left, setLeft] = useState(roundMs)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Replays everyone's working and scores it, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const a = answers.current.get(id)
      const value = a ? answerValue(numbers, a.steps, a.tile, o) : null
      const ms = a && value !== null ? Math.max(0, Math.min(600000, a.at - startedAt)) : null
      const points = value === null ? 0 : roomPoints(value, target, ms ?? roundMs, roundMs)
      const name = members.current.find((m) => m.id === id)?.name ?? ''
      results[id] = {
        name,
        value,
        off: value === null ? null : Math.abs(value - target),
        points,
        ms,
        steps: a && value !== null ? trim(numbers.length, a.steps, a.tile) : [],
      }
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

  // Hear everyone's builds for this round
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
        if (answers.current.has(msg.from)) return
        answers.current.set(msg.from, { steps: a.data.steps as Step[], tile: a.data.tile, at: Date.now() })
        if (room.isHost) accept(msg.from)
      }),
    // accept reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: when time is up, reveal with whatever came in
  useEffect(() => {
    if (!room.isHost || revealed) return
    const wait = Math.max(0, startedAt + roundMs + LATE_MS - Date.now())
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

  // The round clock. When it runs out, the closest number this phone made goes in, as it would solo
  const onTimeUp = useRef(() => {})
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => {
      const now = Math.max(0, startedAt + roundMs - Date.now())
      setLeft(now)
      if (now === 0) {
        window.clearInterval(id)
        onTimeUp.current()
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [revealed, startedAt, roundMs])

  const send = (tile: Tile, steps: Step[]) => {
    setMine({ value: tile.value, off: Math.abs(tile.value - target) })
    answers.current.set(room.me.id, { steps, tile: tile.id, at: Date.now() })
    room.actions.sendGame('answer', { round: roundNo, seed, steps, tile: tile.id })
    if (room.isHost) accept(room.me.id)
  }

  const answer = (tile: Tile) => {
    if (mine || !playing) return
    send(tile, build.steps)
    play('tap')
  }

  const timeUp = !revealed && left === 0
  useEffect(() => {
    onTimeUp.current = () => {
      if (mine || !playing) return
      const made = build.tiles.filter((x) => x.id >= numbers.length)
      const pool = o.all ? (build.tiles.length === 1 ? made : []) : made
      if (!pool.length) return
      const closest = pool.reduce((a, b) => (Math.abs(b.value - target) < Math.abs(a.value - target) ? b : a))
      send(closest, build.steps)
    }
  })

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult && myResult.points > 0 ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(
    () => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, steps: r.steps as Step[], name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []),
    [revealed, room.members],
  )
  const exact = rows.filter((r) => r.off === 0)
  const top = rows[0]

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (exact.length) onPip({ text: t('tide.pipRoomExact', { name: exact[0].name, n: exact.length, target }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.points > 0) onPip({ text: t('tide.pipRoomNear', { name: top.name, off: top.off ?? 0 }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('tide.pipFar'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else onPip({ text: t('tide.pipStart', { target }), key: `s${roundNo}`, pose: 'think' })
    // exact and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, roundNo, target, onPip, t])

  // What the sea shows: the build in progress; once answered, or at the reveal, the working that went in
  const myLit = myResult && myResult.value !== null ? numbers.length + myResult.steps.length - 1 : null
  const frozen = useMemo(() => settle(numbers, myResult ? (myResult.steps as Step[]) : [], o.ops), [numbers, myResult, o.ops])
  const live = !revealed && playing && !mine && !timeUp
  const answered = board.answered.length
  const total = Object.keys(state.scores).length

  let resultText = ''
  if (myResult) {
    const you = t('play.you')
    if (myResult.value === null) resultText = t('tide.noAnswer')
    else if (myResult.off === 0) resultText = t('tide.exact', { name: you, n: myResult.points })
    else if (myResult.points > 0) resultText = t('tide.near', { name: you, value: myResult.value, off: myResult.off ?? 0, n: myResult.points })
    else resultText = t('tide.far', { value: myResult.value, off: myResult.off ?? 0 })
  }

  return (
    <div className="ice-board tide-board" data-phase={revealed ? 'reveal' : 'play'}>
      <div className="ice-stage">
        <div className="tide-stage">
          {live ? (
            <TideSea target={target} build={build} live />
          ) : revealed ? (
            <TideSea target={target} build={null} tiles={frozen.tiles} how={frozen.how} live={false} lit={myLit} />
          ) : (
            // The build as it stood when it went in; someone watching never touched theirs, so it is the deal
            <TideSea target={target} build={null} tiles={build.tiles} how={build.how} live={false} />
          )}
        </div>
      </div>

      <div className="ice-panel tide-panel">
        {live && (
          <div className="tide-panel-play">
            <BuildBar build={build} ops={o.ops} target={target} all={o.all} onAnswer={answer} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing
              ? t('iceberg.watching')
              : mine
                ? mine.off === 0
                  ? t('tide.lockedExact', { value: mine.value })
                  : t('tide.lockedIn', { value: mine.value, off: mine.off })
                : t('iceberg.timeUp')}
            <span className="ice-count">{t('iceberg.answered', { n: answered, total })}</span>
          </p>
        )}

        {revealed && (
          <div className="tide-reveal">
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
            <div className="tide-ways">
              <Ranking rows={rows} numbers={numbers} me={room.me.id} />
              {!exact.length && <Working title={t('tide.oneWay', { target })} numbers={numbers} steps={solution} tone="way" />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
