import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import type { RoomState } from '../../rooms/protocol'
import { useStragglers } from '../../rooms/useStragglers'
import { AnswerClock } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { CHAIN, lettersOf, makeChain, readCipherOptions, roomPoints, type Guess } from './logic'
import { LATE_MS, REVEAL_MS, crackedBy, firstBoard, progressSchema, ranked, readBoard, type Board, type Result } from './room'
import { ChainList, CipherSea, Ranking, SolveBar, type Still } from './Board'
import { useSolve } from './solve'

/*
  Cipher Sums in a room. Every phone deals the same chain from the round's seed, and
  everyone cracks it on their own phone. Each sum that checks out sends the digits put
  on its letters so far; a player who is stuck can stop. The host checks every digit
  against the key, and is the only one who scores, reveals and moves on. Every sum
  cracked scores 10, a whole chain adds more the sooner it is finished, and the reveal
  ranks the most cracked first, quickest among equals.
*/

export function CipherRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board cip-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per round, so nothing from the last round leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

/** What the host has heard from a player: how many sums their digits crack, and when that count was reached */
type Heard = { cracked: number; at: number; done: boolean }

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const state = room.state!
  const roundNo = state.round
  const { seed } = board
  // The choices are fixed for the whole match, so every phone deals the same chain
  const o = useMemo(() => readCipherOptions(state.options), [state.options])
  const chain = useMemo(() => makeChain(state.depth, seed, o), [state.depth, seed, o])
  const roundMs = o.time * 1000
  const solve = useSolve(chain)
  const [startedAt] = useState(() => Date.now())
  const heard = useRef(new Map<string, Heard>())
  // The listener below outlives renders, so it reads who is here through a ref
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const [mine, setMine] = useState<'done' | 'stopped' | null>(null)
  const [left, setLeft] = useState(roundMs)
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const playing = room.me.id in state.scores
  const revealed = board.reveal

  /* ---------- Host rules ---------- */

  // Scores everyone from what they cracked, once
  const score = (s: RoomState): RoomState => {
    const b = readBoard(s)
    if (!b || b.reveal || b.seed !== seed || s.round !== roundNo) return s
    const scores = { ...s.scores }
    const results: Record<string, Result> = {}
    for (const id of Object.keys(s.scores)) {
      const h = heard.current.get(id)
      const cracked = h?.cracked ?? 0
      const ms = cracked > 0 ? Math.max(0, Math.min(600000, h!.at - startedAt)) : null
      const points = roomPoints(cracked, ms, roundMs)
      results[id] = { name: members.current.find((m) => m.id === id)?.name ?? '', cracked, points, ms }
      scores[id] = (scores[id] ?? 0) + points
    }
    return { ...s, scores, board: { ...b, reveal: { results } } }
  }

  // Marks a player as done, and reveals as soon as everyone still here is
  const accept = (from: string) =>
    room.actions.update((s) => {
      const b = readBoard(s)
      if (!b || b.reveal || b.seed !== seed || s.round !== roundNo || !(from in s.scores) || b.answered.includes(from)) return s
      const next = { ...s, board: { ...b, answered: [...b.answered, from] } }
      const present = members.current.filter((m) => m.id in s.scores).map((m) => m.id)
      const done = present.every((id) => next.board.answered.includes(id))
      return done ? score(next) : next
    })

  // Takes in a player's progress: only what their digits really crack counts, and the time only moves when the count does
  const hear = (from: string, guess: Readonly<Guess>, done: boolean) => {
    const was = heard.current.get(from)
    if (was?.done) return
    const cracked = crackedBy(chain, guess)
    const grew = cracked > (was?.cracked ?? 0)
    const finished = done || cracked === CHAIN
    heard.current.set(from, { cracked: Math.max(cracked, was?.cracked ?? 0), at: grew ? Date.now() : (was?.at ?? Date.now()), done: finished })
    if (finished && room.isHost) accept(from)
  }

  // Hear everyone's progress for this round
  useEffect(
    () =>
      room.onGame((msg) => {
        if (msg.type !== 'progress') return
        const p = progressSchema.safeParse(msg.data)
        if (!p.success || p.data.round !== roundNo || p.data.seed !== seed) return
        hear(msg.from, p.data.guess, p.data.done)
      }),
    // hear reads the latest room through room.actions; re-subscribing per render is not needed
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
  useStragglers(room, { open: !revealed, answered: board.answered, heard: () => [...heard.current].filter(([, h]) => h.done).map(([id]) => id), accept, finish: () => room.actions.update(score) })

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
    const id = window.setInterval(() => {
      const now = Math.max(0, startedAt + roundMs - Date.now())
      setLeft(now)
      if (now === 0) window.clearInterval(id)
    }, 100)
    return () => window.clearInterval(id)
  }, [revealed, startedAt, roundMs])

  const timeUp = !revealed && left === 0
  const live = !revealed && playing && !mine && !timeUp

  const send = (guess: Guess, done: boolean) => {
    room.actions.sendGame('progress', { round: roundNo, seed, guess, done })
    hear(room.me.id, guess, done)
  }

  const check = () => {
    if (!live) return
    // The digits as they were put in, before the check locks them to the key
    const guess = { ...solve.guess }
    const index = solve.index
    const result = solve.check()
    if (result === 'wrong') play('wrong')
    if (result !== 'solved') return
    play('correct')
    const finished = index + 1 >= CHAIN
    if (finished) setMine('done')
    send(guess, finished)
  }

  const stop = () => {
    if (!live) return
    setMine('stopped')
    // Only the sums already cracked go with it: their letters are locked to the key
    send(Object.fromEntries([...solve.locked].map((l) => [l, solve.guess[l]])), true)
  }

  // A sound for the reveal, for this phone's player
  const myResult = revealed?.results[room.me.id]
  useEffect(() => {
    if (!revealed || !playing) return
    play(myResult && myResult.points > 0 ? 'correct' : 'wrong')
  }, [revealed, myResult, playing])

  const rows = useMemo(() => (revealed ? ranked(revealed.results).map(([id, r]) => ({ id, ...r, name: r.name || (room.members.find((m) => m.id === id)?.name ?? '') })) : []), [revealed, room.members])
  const finishers = rows.filter((r) => r.cracked === CHAIN)
  const top = rows[0]

  // What Pip says
  useEffect(() => {
    if (revealed) {
      if (finishers.length) onPip({ text: t('cipher.pipRoom', { n: finishers.length, name: finishers[0].name }), key: `r${roundNo}`, pose: 'cheer' })
      else if (top && top.cracked > 0) onPip({ text: t('cipher.pipRoomSome', { name: top.name, k: top.cracked }), key: `r${roundNo}`, pose: 'cheer' })
      else onPip({ text: t('cipher.pipNobody'), key: `r${roundNo}`, pose: 'think' })
    } else if (mine) onPip({ text: t('iceberg.pipLocked'), key: `l${roundNo}`, pose: 'stand' })
    else if (solve.index > 0) onPip({ text: t('cipher.pipSum', { n: solve.index + 1, total: CHAIN }), key: `n${roundNo}-${solve.index}`, pose: 'cheer' })
    else onPip({ text: t('cipher.pipStart'), key: `s${roundNo}`, pose: 'think' })
    // finishers and top are rebuilt from the reveal, which is fixed once it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, mine, solve.index, roundNo, onPip, t])

  const answered = board.answered.length
  const total = Object.keys(state.scores).length
  const shownIndex = Math.min(solve.index, CHAIN - 1)
  const still: Still = useMemo(
    () =>
      revealed
        ? { index: shownIndex, guess: chain.key, locked: new Set(chain.sums.slice(0, shownIndex + 1).flatMap(lettersOf)), marks: null }
        : { index: solve.index, guess: solve.guess, locked: solve.locked, marks: solve.marks },
    [revealed, shownIndex, chain, solve.index, solve.guess, solve.locked, solve.marks],
  )

  let resultText = ''
  if (myResult) {
    if (myResult.cracked === CHAIN) resultText = t('cipher.roomAll', { s: ((myResult.ms ?? 0) / 1000).toFixed(1), n: myResult.points })
    else if (myResult.cracked > 0) resultText = t('cipher.someCrackedRoom', { k: myResult.cracked, total: CHAIN, n: myResult.points })
    else resultText = t('cipher.roomNone')
  }
  const crackedCount = (i: number) => rows.filter((r) => r.cracked > i).length

  return (
    <div className="ice-board cip-board" data-phase={revealed ? 'reveal' : 'play'}>
      <div className="ice-stage">
        <CipherSea chain={chain} solve={live ? solve : null} still={still} />
      </div>

      <div className="ice-panel cip-panel">
        {live && (
          <div className="cip-panel-play">
            <SolveBar solve={solve} onCheck={check}>
              <button type="button" className="btn btn-secondary cip-tool" onClick={stop}>
                {t('cipher.stop')}
              </button>
            </SolveBar>
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {!revealed && !live && (
          <p className="ice-status" role="status">
            {!playing
              ? t('iceberg.watching')
              : mine === 'done'
                ? t('cipher.lockedDone')
                : mine === 'stopped'
                  ? t('cipher.lockedStopped', { k: solve.index, total: CHAIN })
                  : t('iceberg.timeUp')}
            <span className="ice-count">{t('cipher.finished', { n: answered, total })}</span>
          </p>
        )}

        {revealed && (
          <div className="cip-reveal">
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
            <div className="cip-ways">
              <Ranking rows={rows} me={room.me.id} />
              <ChainList chain={chain} title={t('cipher.theKey')} by={(i) => (crackedCount(i) ? t('cipher.crackedByN', { n: crackedCount(i) }) : null)} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
