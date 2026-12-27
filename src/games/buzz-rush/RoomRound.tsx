import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import { useLeavers } from '../../rooms/useStragglers'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { PICK_MS, POINTS, TYPE_MS, WRONG, makeQuestion, readBuzzOptions } from './logic'
import { BuzzSea, Choices, useAnswerText } from './Board'
import { LATE_MS, REVEAL_MS, advance, answerSchema, buzzSchema, leavers, readBoard, takeAnswer, takeBuzz, timeOut, timeUp, type Board } from './room'

/*
  Buzz Rush in a room. Every phone deals the same question from the board, and shows a
  memory question's items for the same time from when the round began. Then the buzzer
  race: the first buzz the host hears answers alone, on their own phone. Buzzes and
  answers go to every phone, so whoever hosts (even one who takes over mid-question) can
  rule on them; only the host scores, reveals and moves on. The clock to buzz waits
  while someone is answering.
*/

export function BuzzRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') {
    return (
      <div className="ice-board br-board">
        <div className="ice-stage" />
      </div>
    )
  }
  // A fresh component per question, so nothing from the last one leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const answerText = useAnswerText()
  const state = room.state!
  const roundNo = state.round
  const { seed } = board
  const me = room.me.id
  const o = useMemo(() => readBuzzOptions(state.options), [state.options])
  // The recent list is fixed for the question; as a string it keeps the deal from re-running on every update
  const recentKey = board.recent.join(',')
  const q = useMemo(() => makeQuestion(state.depth, seed, o, recentKey ? recentKey.split(',') : []), [state.depth, seed, o, recentKey])
  const typed = q.answer.type === 'number'
  const handMs = typed ? TYPE_MS : PICK_MS
  const answerMs = o.time * 1000

  const [startedAt] = useState(() => Date.now())
  const askAt = startedAt + (q.flash?.ms ?? 0)
  const [now, setNow] = useState(() => Date.now())
  // The clock to buzz, on this phone; it waits while someone is answering
  const [left, setLeft] = useState(answerMs)
  const revealed = board.reveal
  const stage = revealed ? 'reveal' : now < askAt ? 'flash' : 'ask'
  const buzzed = state.buzzed
  const playing = me in state.scores
  const out = state.lockedOut.includes(me)
  const mine = buzzed === me

  // Who is here, read by listeners that outlive renders
  const members = useRef(room.members)
  useEffect(() => {
    members.current = room.members
  })
  const present = () => members.current.map((m) => m.id)
  const { nameOf } = room

  /* ---------- Clocks ---------- */

  const holding = useRef(buzzed)
  useEffect(() => {
    holding.current = buzzed
  })
  const askingRef = useRef(false)
  useEffect(() => {
    askingRef.current = stage === 'ask'
  })
  useEffect(() => {
    if (revealed) return
    const id = window.setInterval(() => {
      setNow(Date.now())
      if (askingRef.current && !holding.current) setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [revealed])

  // The clock to answer starts full for each new buzz, on every phone, from the clock's last tick
  const [hold, setHold] = useState<{ who: string; at: number } | null>(null)
  if ((hold?.who ?? null) !== buzzed) setHold(buzzed ? { who: buzzed, at: now } : null)
  const handLeft = hold ? Math.max(0, handMs - (now - hold.at)) : handMs

  useEffect(() => {
    if (stage === 'ask') play('go')
  }, [stage])

  /* ---------- Host rules ---------- */

  useEffect(
    () =>
      room.onGame((msg) => {
        if (!room.isHost) return
        if (msg.type === 'buzz') {
          const b = buzzSchema.safeParse(msg.data)
          if (!b.success || b.data.round !== roundNo || b.data.seed !== seed) return
          room.actions.update((s) => takeBuzz(s, msg.from, seed, roundNo, present()))
        } else if (msg.type === 'answer') {
          const a = answerSchema.safeParse(msg.data)
          if (!a.success || a.data.round !== roundNo || a.data.seed !== seed) return
          room.actions.update((s) => takeAnswer(s, msg.from, nameOf(msg.from), q, a.data.value, seed, roundNo, present()))
        }
      }),
    // The handlers read who is here through a ref, and the room through room.actions
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.onGame, room.isHost, roundNo, seed, q],
  )

  // Host: whoever holds the buzzer has the time to answer, and a little for the answer to arrive
  useEffect(() => {
    if (!room.isHost || !buzzed || revealed) return
    const who = buzzed
    const id = window.setTimeout(() => room.actions.update((s) => timeOut(s, who, nameOf(who), seed, roundNo, present())), handMs + LATE_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, buzzed, revealed, handMs, seed, roundNo])

  useLeavers(room, !revealed, buzzed, (here) => room.actions.update((s) => leavers(s, seed, roundNo, here, nameOf)))

  // Host: nobody buzzed in time; a buzz still on its way gets a moment to land
  const clockOut = stage === 'ask' && left === 0 && !buzzed
  useEffect(() => {
    if (!room.isHost || !clockOut) return
    const id = window.setTimeout(() => room.actions.update((s) => timeUp(s, seed, roundNo)), LATE_MS / 2)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, clockOut, seed, roundNo])

  // Host: after the reveal, on to the next question or the results
  const next = () => room.actions.update((s) => advance(s, seed, roundNo, q.maker))
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  useEffect(() => {
    if (!revealed) return
    const started = Date.now()
    const tick = window.setInterval(() => setNextIn(Math.max(0, REVEAL_MS - (Date.now() - started))), 250)
    const id = room.isHost ? window.setTimeout(next, REVEAL_MS) : 0
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, room.isHost])

  /* ---------- This phone ---------- */

  const canBuzz = playing && stage === 'ask' && !buzzed && !out && left > 0
  // One buzz per opening: a second press before the host answers would only be noise
  const [sentBuzz, setSentBuzz] = useState(false)
  const [sentAnswer, setSentAnswer] = useState(false)
  const [lastBuzzed, setLastBuzzed] = useState(buzzed)
  if (buzzed !== lastBuzzed) {
    setLastBuzzed(buzzed)
    setSentBuzz(false)
    setSentAnswer(false)
  }

  // A buzz the host never heard must not keep the button shut
  useEffect(() => {
    if (!sentBuzz) return
    const id = window.setTimeout(() => setSentBuzz(false), 2000)
    return () => window.clearTimeout(id)
  }, [sentBuzz])

  const buzz = () => {
    if (!canBuzz || sentBuzz) return
    setSentBuzz(true)
    if (room.isHost) room.actions.update((s) => takeBuzz(s, me, seed, roundNo, present()))
    else room.actions.sendGame('buzz', { round: roundNo, seed })
  }
  const buzzRef = useRef(buzz)
  useEffect(() => {
    buzzRef.current = buzz
  })
  // Space buzzes, unless focus is in a field or on another control
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      if ((e.target as HTMLElement).closest('input, select, textarea, button, a')) return
      e.preventDefault()
      buzzRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const answer = (value: number) => {
    if (!mine || sentAnswer || revealed) return
    setSentAnswer(true)
    play('tap')
    if (room.isHost) room.actions.update((s) => takeAnswer(s, me, nameOf(me), q, value, seed, roundNo, present()))
    else room.actions.sendGame('answer', { round: roundNo, seed, value })
  }

  // A sound for every answer given, on every phone
  const tries = board.tries
  const lastTry = tries[tries.length - 1]
  useEffect(() => {
    if (lastTry) play(lastTry.right ? 'correct' : 'wrong')
  }, [tries.length, lastTry])
  useEffect(() => {
    if (revealed && revealed.how !== 'right') play('wrong')
  }, [revealed])

  /* ---------- What Pip says ---------- */

  const answerSaid = answerText(q)
  const missed = lastTry && !lastTry.right ? lastTry : null
  const holderName = buzzed ? room.nameOf(buzzed) : ''
  useEffect(() => {
    const key = `${roundNo}-${stage}-${buzzed ?? ''}-${tries.length}`
    if (revealed) {
      if (revealed.how === 'right') onPip({ text: t('buzz.pipRight', { name: lastTry?.id === me ? t('play.you') : (lastTry?.name ?? '') }), key, pose: 'cheer' })
      else onPip({ text: revealed.how === 'time' ? t('buzz.pipTime', { answer: answerSaid }) : t('buzz.pipNobody', { answer: answerSaid }), key, pose: 'think' })
    } else if (stage === 'flash') onPip({ text: t('buzz.pipRemember'), key, pose: 'think' })
    else if (buzzed) onPip({ text: mine ? t('buzz.pipYourTurn') : t('buzz.pipGo', { name: holderName }), key, pose: 'stand' })
    else if (missed) onPip({ text: t('buzz.pipTryOthers', { name: missed.name, n: -WRONG }), key, pose: 'stand' })
    else onPip({ text: t('buzz.pipBuzz'), key, pose: 'stand' })
    // The tries and the answer are fixed for each key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, stage, buzzed, tries.length, roundNo, mine, holderName, onPip, t])

  /* ---------- The panel ---------- */

  let status = ''
  if (!playing) status = t('iceberg.watching')
  else if (out) status = t('rooms.lockedOut')
  else if (buzzed && !mine) status = t('buzz.answering', { name: holderName })
  else if (missed) status = t('buzz.tryOthers', { name: missed.name, n: -WRONG })
  else if (left === 0) status = t('iceberg.timeUp')
  else status = t('buzz.buzzRoom')

  let resultText = ''
  if (revealed?.how === 'right' && lastTry) resultText = t('buzz.gained', { name: lastTry.id === me ? t('play.you') : lastTry.name, n: POINTS })
  else if (revealed?.how === 'time') resultText = t('buzz.timeUp', { answer: answerSaid })
  else if (revealed) resultText = t('buzz.nobody', { answer: answerSaid })

  return (
    <div className="ice-board br-board" data-phase={stage}>
      <div className="ice-stage">
        <BuzzSea q={q} phase={stage} />
      </div>

      <div className="ice-panel br-panel">
        {stage === 'flash' && <p className="ice-status">{t('buzz.watch')}</p>}

        {stage === 'ask' && (
          <div className="br-ask">
            {!typed && (
              <Choices q={q} label={mine ? t('buzz.pickOne') : t('buzz.answers')} enabled={mine && !sentAnswer} onPick={answer} focus={mine && !sentAnswer} />
            )}
            <div className="br-ask-bar">
              {mine ? (
                typed ? (
                  <AnswerForm label={t('buzz.yourAnswer')} onAnswer={answer} />
                ) : (
                  <p className="ice-status" role="status">
                    {t('buzz.pickOne')} <span className="br-keys-hint">{t('buzz.keysHint')}</span>
                  </p>
                )
              ) : (
                <div className="br-room-buzz">
                  <p className="ice-status" role="status">
                    {status}
                  </p>
                  {playing && !out && !buzzed && (
                    <>
                      <button
                        type="button"
                        className="buzzer"
                        disabled={!canBuzz || sentBuzz}
                        onPointerDown={(e) => {
                          // Pointer down, not click: on a phone every millisecond counts
                          if (!canBuzz) return
                          e.preventDefault()
                          buzz()
                        }}
                        onClick={(e) => {
                          // Keyboard activation still works through click
                          if (e.detail === 0) buzz()
                        }}
                      >
                        {t('rooms.buzz')}
                      </button>
                      <p className="ctl-hint buzzer-hint">{t('rooms.buzzKey')}</p>
                    </>
                  )}
                </div>
              )}
              {buzzed ? <AnswerClock left={handLeft} total={handMs} /> : <AnswerClock left={left} total={answerMs} />}
            </div>
          </div>
        )}

        {revealed && (
          <div className="br-ask">
            {!typed && <Choices q={q} label={t('buzz.answers')} enabled={false} onPick={() => {}} revealed />}
            <div className="ice-reveal">
              <p className="ice-result" data-kind={revealed.how === 'right' ? 'right' : 'miss'} role="status">
                {resultText}
              </p>
              <p className="ice-next">
                {state.round >= state.rounds ? t('iceberg.resultsIn', { n: Math.ceil(nextIn / 1000) }) : t('iceberg.nextIn', { n: Math.ceil(nextIn / 1000) })}
              </p>
              {room.isHost && (
                <button type="button" className="btn btn-secondary" onClick={next}>
                  {state.round >= state.rounds ? t('rooms.showResults') : t('iceberg.nextNow')}
                </button>
              )}
            </div>
            <div className="fl-ranking">
              <p className="fl-ranking-title">{t('buzz.tries')}</p>
              {tries.length ? (
                <ol>
                  {tries.map((tr, i) => (
                    <li key={i} className="fl-rank br-try" data-me={tr.id === me || undefined} data-scored={tr.right || undefined}>
                      <span className="fl-rank-n" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="fl-rank-name">{tr.id === me ? t('fold.youName', { name: tr.name }) : tr.name}</span>
                      <span className="fl-rank-how">{tr.right ? t('buzz.tryRight') : tr.late ? t('buzz.tryLate') : t('buzz.tryWrong')}</span>
                      <span className="fl-rank-points">{tr.right ? `+${POINTS}` : `−${-WRONG}`}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="ice-status">{t('buzz.noTries')}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
