import { useEffect, useMemo, useRef, useState } from 'react'
import type { PipPose } from '../../components/Pip'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { rivalOf, type Move, type Side } from './board'
import { Floes, Sides } from './Floes'
import { useInView, useNumberKeys } from './hooks'
import { MOVE_MS, readGambitOptions } from './logic'
import { AskPanel } from './Pictures'
import { isRight, questionAt } from './questions'
import {
  AWAY_MS,
  BETWEEN_MS,
  LATE_MS,
  MOVED_MS,
  REVEAL_MS,
  advance,
  answerSchema,
  moveSchema,
  nextQuestion,
  pairOf,
  readBoard,
  sideOf,
  takeAnswer,
  takeMove,
  timeUp,
  walkover,
  type Board,
} from './room'

/*
  Floe Gambit in a room. Both phones deal the same questions from the seed; answers and
  moves go to every phone, so whoever hosts, even one who takes over mid-duel, can rule on
  them. Each player sees their own home on the left; someone who joined late watches.
*/

export function GambitRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') return <div className="fg-board" />
  return <Duel key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

/** Time gone since `key` last changed, on this phone */
function useSince(key: string, on: boolean) {
  const [at, setAt] = useState({ key, ms: 0 })
  if (at.key !== key) setAt({ key, ms: 0 })
  useEffect(() => {
    if (!on) return
    const from = performance.now()
    const id = window.setInterval(() => setAt({ key, ms: performance.now() - from }), 100)
    return () => window.clearInterval(id)
  }, [key, on])
  return at.key === key ? at.ms : 0
}

function Duel({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const { seed, i, phase, out, who, how, end } = board
  const { kinds, time } = readGambitOptions(state.options)
  const kindsKey = kinds.join()
  // The room sends new option objects with every update; the letters keep the question steady
  const q = useMemo(() => questionAt(depth, seed, i, kinds), [depth, seed, i, kindsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const ask = useMemo(() => ({ round: state.round, seed, i }), [state.round, seed, i])

  const mySide = sideOf(state, room.me.id)
  /** Whose home is on the left: your own, or the first player's for someone watching */
  const me: Side = mySide ?? 0
  const them = rivalOf(me)
  const pair = pairOf(state)
  const here = pair.map((id) => room.members.some((m) => m.id === id))
  const nameOf = (k: Side) => room.members.find((m) => m.id === pair[k])?.name ?? t('gambit.rival')
  const rival = nameOf(them)

  const over = phase === 'over'
  const total = phase === 'move' ? MOVE_MS : time * 1000
  const clock = Math.max(0, total - useSince(`${i}:${phase}`, phase === 'ask' || phase === 'move'))

  /* ---------- Host rules ---------- */

  const { isHost, actions, onGame } = room
  useEffect(
    () =>
      onGame((msg) => {
        if (!isHost) return
        if (msg.type === 'answer') {
          const a = answerSchema.safeParse(msg.data)
          // The rules drop anything that is not for the question open now
          if (a.success) actions.update((s) => takeAnswer(s, msg.from, a.data, isRight(questionAt(depth, seed, a.data.i, kinds), a.data.choice)))
        } else if (msg.type === 'move') {
          const m = moveSchema.safeParse(msg.data)
          if (m.success) actions.update((s) => takeMove(s, msg.from, m.data, m.data))
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onGame, isHost, actions, depth, seed, kindsKey],
  )

  // Every phase but the reveal ends by itself; a message still on its way gets a moment to land
  useEffect(() => {
    if (!isHost || phase === 'over') return
    const wait = phase === 'ask' ? time * 1000 + LATE_MS : phase === 'move' ? MOVE_MS + LATE_MS : how === 'moved' ? MOVED_MS : BETWEEN_MS
    const id = window.setTimeout(() => actions.update((s) => (phase === 'between' ? nextQuestion(s, ask) : timeUp(s, ask, phase))), wait)
    return () => window.clearTimeout(id)
  }, [isHost, phase, how, time, ask, actions])

  // Someone who dropped out has a while to come back
  const away = !over && here.includes(false)
  const awayMs = useSince(`away:${away}`, away)
  const gone = away && awayMs >= AWAY_MS
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  useEffect(() => {
    if (isHost && gone) actions.update((s) => walkover(s, seed, members.current.map((m) => m.id)))
  }, [isHost, gone, seed, actions])

  const next = () => actions.update((s) => advance(s, seed))
  const revealMs = useSince(`over:${over}`, over)
  useEffect(() => {
    if (!isHost || !over) return
    const id = window.setTimeout(() => actions.update((s) => advance(s, seed)), REVEAL_MS)
    return () => window.clearTimeout(id)
  }, [isHost, over, seed, actions])

  /* ---------- This phone ---------- */

  // One answer and one move each question. If the host drops out, what was sent to them is
  // lost, so the new host may be sent it again
  const turn = `${i}:${state.hostId}`
  const [sent, setSent] = useState<{ turn: string; choice: number | null; moved: boolean }>({ turn, choice: null, moved: false })
  if (sent.turn !== turn) setSent({ turn, choice: null, moved: false })
  const iAmOut = mySide !== null && out.includes(mySide)
  const enabled = phase === 'ask' && mySide !== null && !iAmOut && sent.choice === null && clock > 0

  const choose = (choice: number) => {
    if (!enabled) return
    const right = isRight(q, choice)
    setSent({ ...sent, choice })
    play(right ? 'correct' : 'wrong')
    buzzDevice(right ? 25 : 80)
    if (isHost) actions.update((s) => takeAnswer(s, room.me.id, ask, right))
    else actions.sendGame('answer', { ...ask, choice })
  }
  useNumberKeys(choose)

  const myMove = phase === 'move' && who === mySide && mySide !== null
  const onMove = (m: Move) => {
    setSent({ ...sent, moved: true })
    if (isHost) actions.update((s) => takeMove(s, room.me.id, ask, m))
    else actions.sendGame('move', { ...ask, ...m })
  }

  // The other player's move is heard here too
  const theirMove = phase === 'move' && !myMove
  useEffect(() => {
    if (theirMove) play('buzz')
  }, [theirMove])
  const landed = how === 'moved' ? i : -1
  useEffect(() => {
    if (landed >= 0) play('tap')
  }, [landed])
  const won = end ? (mySide === null ? null : end.winner === mySide) : null
  useEffect(() => {
    if (won !== null) play(won ? 'correct' : 'wrong')
  }, [won])

  const wrap = useRef<HTMLDivElement>(null)
  useInView(wrap, phase, i)

  /* ---------- Words ---------- */

  const says = (k: Side) => {
    if (over) return ''
    if (!here[k]) return t('gambit.says.away', { n: Math.max(0, Math.ceil((AWAY_MS - awayMs) / 1000)) })
    if (phase === 'move' && who === k) return t(k === mySide ? 'gambit.says.move' : 'gambit.says.pipMove')
    if (out.includes(k)) return t('gambit.says.out')
    return phase === 'ask' ? t('gambit.says.thinking') : ''
  }

  let status = t('gambit.status.ask')
  if (phase === 'move') status = myMove ? t('gambit.status.move') : t('gambit.status.theirMove', { name: nameOf(who!) })
  else if (phase === 'between') {
    if (who === null) status = t(how === 'time' ? 'gambit.status.time' : 'gambit.status.nobody')
    else if (who === mySide) status = t(how === 'moved' ? 'gambit.status.me' : 'gambit.status.late')
    else status = t(how === 'moved' ? 'gambit.status.theyMoved' : 'gambit.status.theyLate', { name: nameOf(who) })
  } else if (mySide === null) status = t('iceberg.watching')
  else if (iAmOut) status = t('gambit.status.meOut', { name: rival })
  else if (sent.choice !== null) status = t('gambit.status.sent')
  else if (out.includes(them)) status = t('gambit.status.pipOut', { name: rival })
  else if (clock === 0) status = t('gambit.status.time')

  let title = ''
  let result = ''
  if (end) {
    const points = end.points
    if (end.winner === null) {
      title = t(end.how === 'left' ? 'gambit.end.nobodyLeft' : 'gambit.end.level')
      result = end.how === 'left' ? '' : t('gambit.end.levelPoints', { points })
    } else {
      const name = nameOf(end.winner)
      title = won ? t('gambit.end.win') : t('gambit.end.loss', { name })
      result = won ? t(`gambit.end.${end.how}Me`, { points, name: rival }) : t(`gambit.end.${end.how}Them`, { points, name })
    }
  }

  // Beside the board Pip only watches
  let line = status
  let pose: PipPose = phase === 'ask' ? 'think' : 'wave'
  if (end) {
    line = title
    pose = end.winner === null ? 'think' : 'cheer'
  }
  useEffect(() => {
    onPip({ text: line, key: `${ask.round}-${i}-${phase}-${line}`, pose })
  }, [onPip, line, pose, ask.round, i, phase])

  const lastRound = state.round >= state.rounds || end?.how === 'left'
  const secs = Math.ceil(Math.max(0, REVEAL_MS - revealMs) / 1000)

  return (
    <div className="fg-board" ref={wrap} data-phase={phase}>
      <div className="fg-play">
        <Sides
          left={{ name: mySide === null ? nameOf(0) : t('play.you'), says: says(me), on: phase === 'move' && who === me }}
          right={{ name: rival, says: says(them), on: phase === 'move' && who === them }}
        />
        <Floes board={board.floes} me={me} owner={mySide === null ? nameOf(0) : undefined} rival={rival} last={board.last} live={myMove && !sent.moved && clock > 0} onMove={onMove} />
      </div>
      <div className="fg-panel">
        {end ? (
          <div className="fg-end">
            <h2 className="fg-title">{title}</h2>
            <p className="ice-result" data-kind={won ? 'right' : 'miss'} role="status">
              {result}
            </p>
            <p className="ice-next">{lastRound ? t('iceberg.resultsIn', { n: secs }) : t('iceberg.nextIn', { n: secs })}</p>
            {isHost && (
              <button type="button" className="btn btn-secondary" onClick={next}>
                {lastRound ? t('rooms.showResults') : t('iceberg.nextNow')}
              </button>
            )}
          </div>
        ) : (
          <AskPanel q={q} depth={depth} i={i} clock={phase === 'between' ? null : { left: clock, total }} enabled={enabled} revealed={phase !== 'ask'} picked={sent.choice} onPick={choose} status={status} />
        )}
      </div>
    </div>
  )
}
