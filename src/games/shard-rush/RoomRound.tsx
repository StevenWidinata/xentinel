import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { ShardBar, ShardSea } from './Board'
import { useShards } from './hooks'
import { SHARDS, isFull, makeDeal, readShardOptions, type Place } from './logic'
import { LATE_MS, REVEAL_MS, answerSchema, firstBoard, firstFull, readBoard, settle, type Board, type Heard } from './room'

/*
  Shard Rush in a room: a race. Every phone deals the same shards from the round's seed and
  starts the same clock when the round begins. The first full frame ends the round for
  everyone and takes the points. A frame travels to every phone the moment it is full, so
  whoever hosts (even one who takes over just then) can settle who was first; only the host
  does, by the order they arrived. The winner's frame then shows on every phone.
*/

export function ShardRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board sr-board">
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
  const { seed } = board
  // The clock is fixed for the whole match, so every phone runs the same round
  const o = useMemo(() => readShardOptions(state.options), [state.options])
  const deal = useMemo(() => makeDeal(state.depth, seed), [state.depth, seed])
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const heard = useRef<Heard[]>([])
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [now, setNow] = useState(startedAt)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal
  const left = Math.max(0, startedAt + roundMs - now)
  const [mine, setMine] = useState(false)
  const live = playing && !revealed && !mine && left > 0
  const shards = useShards(deal, live)
  const full = isFull(deal, shards.places)

  /* ---------- Host rules ---------- */

  // Ends the round if someone's frame is truly full; at time up it ends either way
  const judge = (timeUp: boolean) =>
    room.actions.update((s) => {
      const won = firstFull(deal, heard.current, s.scores, roundMs)
      if (!won && !timeUp) return s
      return settle(s, seed, roundNo, won, members.current.find((m) => m.id === won?.id)?.name ?? '', roundMs)
    })

  // Hear full frames for this round, in the order they come
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'answer') return
        const a = answerSchema.safeParse(msg.data)
        if (!a.success || a.data.round !== roundNo || a.data.seed !== seed || heard.current.filter((h) => h.id === msg.from).length >= 3) return
        heard.current.push({ id: msg.from, places: a.data.places, ms: Date.now() - startedAt })
        if (room.isHost) judge(false)
      }),
    // judge reads the latest room through room.actions; re-subscribing per render is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed],
  )

  // Host: settle anything heard before taking over, and end the round when time is up
  useEffect(() => {
    if (!room.isHost || revealed) return
    if (heard.current.length) judge(false)
    const id = window.setTimeout(() => judge(true), Math.max(0, startedAt + roundMs + LATE_MS - Date.now()))
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, revealed])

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

  // A frame goes in the moment it is full
  const done = live && full
  useEffect(() => {
    if (!done) return
    setMine(true)
    const places = shards.places as Place[]
    heard.current.push({ id: room.me.id, places, ms: Date.now() - startedAt })
    room.actions.sendGame('answer', { round: roundNo, seed, places })
    if (room.isHost) judge(false)
    // Runs once, as the frame fills
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])

  const winner = revealed?.winner ?? null
  const won = winner?.id === room.me.id
  useEffect(() => {
    if (revealed && playing) play(won ? 'correct' : 'wrong')
  }, [revealed, playing, won])

  // What Pip says
  const n = shards.places.filter(Boolean).length
  const seconds = winner ? (winner.ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : ''
  const last = n === SHARDS - 1
  useEffect(() => {
    if (revealed) {
      if (winner) onPip({ text: t('shards.pipRoomWon', { name: winner.name }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('shards.pipTime'), key: `r${roundNo}`, pose: 'think' })
    } else if (last) onPip({ text: t('shards.pipLast'), key: `l${roundNo}`, pose: 'stand' })
    else onPip({ text: t('shards.pipRoom'), key: `s${roundNo}`, pose: 'think' })
    // the winner is fixed once the reveal lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, last, roundNo, onPip, t])

  let resultText = ''
  if (won) resultText = t('shards.wonFirst', { s: seconds, p: winner!.points })
  else if (winner) resultText = t('shards.beaten', { name: winner.name, s: seconds })
  else resultText = t('shards.nobody')

  return (
    <div className="ice-board sr-board" data-phase={revealed ? 'reveal' : 'fill'}>
      <div className="ice-stage">
        <ShardSea
          deal={deal}
          shards={shards}
          live={live}
          full={winner !== null || (!revealed && full)}
          shown={revealed && !won ? (winner?.places ?? deal.solution) : undefined}
          caption={winner ? t('shards.frameOf', { name: winner.name }) : t('shards.oneWay')}
        />
      </div>

      <div className="ice-panel sr-panel">
        {live && <ShardBar shards={shards} clock={<AnswerClock left={left} total={roundMs} />} />}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing ? t('iceberg.watching') : mine ? t('shards.checking') : t('iceberg.timeUp')}
          </p>
        )}

        {revealed && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={won ? 'right' : 'miss'} role="status">
              {resultText}
            </p>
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
