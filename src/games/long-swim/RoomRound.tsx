import { useEffect, useMemo, useRef, useState } from 'react'
import type { PipPose } from '../../components/Pip'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { legMs, readSwimOptions } from './logic'
import { shownAt } from './match'
import { CheckpointRow, SwimAsk } from './Panel'
import { QUESTIONS, questionAt } from './questions'
import {
  begin,
  checkpoint,
  finish,
  inWater,
  isDone,
  lanesFor,
  mineFrom,
  pace,
  pick,
  planOf,
  readBoard,
  readMine,
  reportOf,
  reportSchema,
  standings,
  takeReports,
  type Board,
  type Mine,
  type Report,
  type Swimmer,
} from './room'
import { Water, type Lane } from './Water'
import './LongSwim.css'

/*
  The Long Swim in a room. This phone runs its own swim and sends its picks in batches;
  the host's phone marks them and calls the checkpoints (see room.ts). Nothing here waits
  on the connection: a phone that loses it for a while keeps swimming, and what it did is
  counted once it is back.
*/

/** How long the winner stays up before the results */
const DONE_MS = 6000

export function SwimRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  const { isHost, actions } = room
  const waiting = state.phase === 'playing' && board && !board.swimmers.length ? board.seed : null
  const members = room.members
  useEffect(() => {
    if (isHost && waiting !== null) actions.update((s) => begin(s, waiting, (id) => members.find((m) => m.id === id)?.name ?? ''))
  }, [isHost, waiting, actions, members])
  if (!board?.swimmers.length || state.phase !== 'playing') return <div className="ls-board" data-stack />
  return <RoomSwim key={board.seed} room={room} board={board} onPip={onPip} />
}

const savedKey = 'xentinel-long-swim'
const load = () => {
  try {
    return sessionStorage.getItem(savedKey)
  } catch {
    return null
  }
}

function RoomSwim({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const { depth } = state
  const { seed, passed } = board
  const { isHost, actions, onGame } = room
  const id = room.me.id
  const o = readSwimOptions(state.options)
  const kindsKey = o.kinds.join()
  const kinds = useMemo(() => o.kinds, [kindsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const leg = legMs(o)
  const plan = planOf(board)
  const done = isDone(board)
  const mySwimmer = board.swimmers.find((x) => x.id === id)
  const swimming = !!mySwimmer && !mySwimmer.out && !done

  /* ---------- The clock ---------- */

  // The host says how long the swim has gone on; that arrives a little late, never early, so
  // the earliest start any message suggests is the closest
  const [start, setStart] = useState(() => Date.now() - board.clock)
  useEffect(() => {
    setStart((s) => Math.min(s, Date.now() - board.clock))
  }, [board.clock])
  const [now, setNow] = useState(board.clock)
  useEffect(() => {
    if (done) return
    const id = window.setInterval(() => setNow(Math.max(0, Date.now() - start)), 100)
    return () => window.clearInterval(id)
  }, [done, start])

  /* ---------- This phone's swim ---------- */

  const [mine, setMine] = useState<Mine | null>(() => (mySwimmer ? readMine(load(), seed, mySwimmer) : null))
  // The host has counted further than this phone knows of: another tab, or storage that was off
  if (mine && mySwimmer && mySwimmer.i > mine.me.i) setMine(mineFrom(seed, mySwimmer))
  useEffect(() => {
    if (!mine) return
    try {
      sessionStorage.setItem(savedKey, JSON.stringify(mine))
    } catch {
      // Without storage a reload goes back to what the host has counted
    }
  }, [mine])

  const i = mine ? shownAt({ now, me: mine.me }) : 0
  const q = useMemo(() => (i < QUESTIONS ? questionAt(depth, seed, i, kinds) : null), [depth, seed, i, kinds])
  const wait = !!mine && now < mine.me.wait
  const choose = (choice: number) => {
    if (!swimming || !mine) return
    const next = pick(mine, q, choice, Math.max(now, Date.now() - start))
    if (next === mine) return
    setMine(next)
    play(next.picked!.right ? 'correct' : 'wrong')
    buzzDevice(next.picked!.right ? 25 : 80)
  }

  /* ---------- Sending, counting and checkpoints ---------- */

  // Read by one steady timer, which would otherwise restart on every tick
  const latest = useRef({ board, mine, start, leg, swimming, members: room.members, options: state.options })
  useEffect(() => {
    latest.current = { board, mine, start, leg, swimming, members: room.members, options: state.options }
  })
  const answers = useRef(new Map<number, number>())
  useEffect(() => {
    answers.current.clear()
  }, [depth, seed, kinds])
  const inbox = useRef(new Map<string, Report>())

  useEffect(
    () =>
      onGame((msg) => {
        if (!isHost || msg.type !== 'swim') return
        const r = reportSchema.safeParse(msg.data)
        if (r.success && r.data.seed === seed) inbox.current.set(msg.from, r.data)
      }),
    [onGame, isHost, seed],
  )

  useEffect(() => {
    if (done) return
    const answerAt = (k: number) => {
      const known = answers.current.get(k)
      if (known !== undefined) return known
      const a = questionAt(depth, seed, k, kinds).answer
      answers.current.set(k, a)
      return a
    }
    let sent = 0
    let published = 0
    const beat = () => {
      const l = latest.current
      const clock = Math.max(0, Date.now() - l.start)
      const field = inWater(l.board)
      const p = pace(field.length, l.members.length)
      const boundary = (l.board.passed + 1) * l.leg
      const me = l.board.swimmers.find((x) => x.id === id)

      if (l.swimming && l.mine && me) {
        const report = reportOf(l.mine, me, boundary)
        // The last batch before a checkpoint goes out in turn, so a full room doesn't all talk at once
        const turn = boundary + (p.spread * field.indexOf(me)) / field.length
        const due = clock >= boundary ? clock >= turn && (sent < boundary || clock - sent > 1500 + p.spread) : clock - sent >= p.send
        if (report && isHost) inbox.current.set(id, report)
        else if (report && due) {
          sent = clock
          actions.sendGame('swim', report)
        }
      }
      if (!isHost) return
      const settle = clock >= boundary + p.grace
      if (!settle && (!inbox.current.size || clock - published < p.publish)) return
      published = clock
      const reports = new Map(inbox.current)
      inbox.current.clear()
      actions.update((s) => {
        const counted = takeReports(s, seed, reports, answerAt, clock)
        return checkpoint(counted, seed, clock, l.members.map((m) => m.id), p.grace)
      })
    }
    const timer = window.setInterval(beat, 200)
    return () => window.clearInterval(timer)
  }, [done, depth, seed, kinds, id, isHost, actions])

  useEffect(() => {
    if (!done || !isHost) return
    const timer = window.setTimeout(() => actions.update((s) => finish(s, seed)), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [done, isHost, seed, actions])

  /* ---------- What everyone sees ---------- */

  // Your own count is this phone's, ahead of what the host has heard so far
  const seen: Swimmer[] = board.swimmers.map((x) => (x.id === id && mine && !x.out && mine.me.i >= x.i ? { ...x, right: mine.me.right, at: mine.me.at } : x))
  const order = standings(seen)
  const water = order.filter((x) => !x.out)
  const keep = Math.max(1, Math.min(plan[Math.min(passed, plan.length - 1)], water.length - 1))
  const leaving = new Set(done ? [] : water.slice(keep).map((x) => x.id))
  const nameOf = (x: Swimmer) => (x.id === id ? t('play.you') : x.name || t('gambit.rival'))
  const lanes: Lane[] = lanesFor(seen, id).map((x) => ({ id: x.id, name: nameOf(x), right: x.right, me: x.id === id, out: x.out, last: leaving.has(x.id) }))
  const place = order.findIndex((x) => x.id === id) + 1
  const left = (passed + 1) * leg - now
  const counting = !done && left <= 0

  const gone = passed ? order.filter((x) => x.out === passed) : []
  const goneText = !gone.length ? '' : gone.length > 3 ? t('swim.goneMany', { n: gone.length }) : t('swim.gone', { name: gone.map(nameOf).join(', ') })
  const iWon = done && order[0].id === id
  const iLeft = !!mySwimmer?.out
  const heard = useRef(passed)
  useEffect(() => {
    if (passed === heard.current) return
    heard.current = passed
    play(done ? 'win' : iLeft && mySwimmer?.out === passed ? 'wrong' : 'buzz')
  }, [passed, done, iLeft, mySwimmer?.out])

  /* ---------- Pip ---------- */

  let line = t('swim.pipStart')
  let pose: PipPose = 'wave'
  if (done) {
    line = iWon ? t('swim.end.won') : t('swim.wonBy', { name: nameOf(order[0]) })
    pose = 'cheer'
  } else if (counting) {
    line = t('swim.counting')
    pose = 'think'
  } else if (swimming && leaving.has(id) && left <= 30000) {
    line = t('swim.pipLast')
    pose = 'think'
  } else if (passed) line = goneText
  useEffect(() => {
    onPip({ text: line, key: `${seed}-${passed}-${line}`, pose })
  }, [onPip, line, pose, seed, passed])

  return (
    <div className="ls-board" data-stack>
      <div className="ls-side">
        <CheckpointRow passed={passed} total={plan.length} left={done ? null : left} />
        <Water lanes={lanes} />
        {lanes.length < seen.length && <p className="ls-gone">{t('swim.someLanes', { n: lanes.length, total: water.length })}</p>}
        <p className="ls-gone" role="status">
          {counting ? t('swim.counting') : goneText}
        </p>
      </div>
      <div className="ls-panel">
        {swimming && mine ? (
          <SwimAsk q={q} swim={{ now, me: mine.me, picked: mine.picked }} place={place} total={water.length} pass={leaving.has(id) && water[keep - 1] ? nameOf(water[keep - 1]) : null} enabled={!wait && !!q} onPick={choose} />
        ) : (
          <div className="ls-end">
            <h2 className="ls-title">
              {iWon ? t('swim.end.won') : done ? t('swim.wonBy', { name: nameOf(order[0]) }) : mySwimmer ? t('swim.end.out', { n: mySwimmer.out, total: plan.length }) : t('swim.watching')}
            </h2>
            {mySwimmer && (
              <dl className="ls-stats">
                <div>
                  <dt>{t('swim.end.place')}</dt>
                  <dd>{t('swim.end.placeOf', { n: place, total: order.length })}</dd>
                </div>
                <div>
                  <dt>{t('swim.end.count')}</dt>
                  <dd>{seen.find((x) => x.id === id)!.right}</dd>
                </div>
              </dl>
            )}
            <p className="ls-note">{done ? t('swim.toResults') : mySwimmer ? t('swim.stay') : t('swim.watchingNote')}</p>
          </div>
        )}
      </div>
    </div>
  )
}
