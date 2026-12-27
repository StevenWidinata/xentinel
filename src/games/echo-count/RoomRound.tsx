import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type { PipPose } from '../../components/Pip'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import { useVoice } from '../../lib/voice'
import { useLeavers } from '../../rooms/useStragglers'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { PipLine, Room, RoomRoundProps } from '../types'
import { EchoSea } from './Board'
import { useReading } from './hooks'
import { makeQuestion, readEchoOptions } from './logic'
import { HAND_MS, LATE_MS, REVEAL_MS, advance, answerSchema, askSchema, leavers, readBoard, takeAgain, takeAnswer, takeBuzz, timeOut, timeUp, type Board } from './room'
import { phrases } from './text'

/*
  Echo Count in a room. Every phone deals the same question from the board and reads it
  itself, step by step in the same slots. Buzzes, repeats and answers go to every phone,
  so whoever hosts, even one who takes over mid-question, can rule on them; only the host
  scores, reveals and moves on.
*/

export function EchoRoomRound({ room, onPip }: RoomRoundProps) {
  const state = room.state!
  const board = readBoard(state)
  if (!board || state.phase !== 'playing') return <div className="ec-board" />
  // A fresh component per question, so nothing from the last one leaks into this one
  return <Round key={`${state.round}:${board.seed}`} room={room} board={board} onPip={onPip} />
}

function Round({ room, board, onPip }: { room: Room; board: Board; onPip: (line: PipLine) => void }) {
  const t = useT()
  const voice = useVoice()
  const state = room.state!
  const me = room.me.id
  const { depth, options, buzzed } = state
  const { seed, tries, reveal } = board
  const ask = useMemo(() => ({ round: state.round, seed }), [state.round, seed])
  const { kinds, speed, time } = useMemo(() => readEchoOptions(options), [options])
  const total = time * 1000
  // The room sends new option objects with every update; the letters keep the deal steady
  const kindsKey = kinds.join(',')
  const q = useMemo(() => makeQuestion(depth, seed, kinds), [depth, seed, kindsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => phrases(q, t), [q, t])

  const playing = me in state.scores
  const out = state.lockedOut.includes(me)
  const mine = buzzed === me

  /** Everything has been read on this phone, unless a buzz cut it short */
  const [heard, setHeard] = useState(board.from >= lines.length)
  /** This phone is hearing it again, on its own */
  const [again, setAgain] = useState(0)
  const [repeating, setRepeating] = useState(false)
  const [left, setLeft] = useState(total)
  const open = !reveal && !buzzed
  const reading = !heard || repeating
  const at = useReading({
    lines,
    depth,
    speed,
    from: heard ? 0 : board.from,
    run: `${heard ? `again-${again}` : 'first'}-${tries.length}`,
    on: open && reading,
    onDone: () => (heard ? setRepeating(false) : setHeard(true)),
  })
  const phase = reveal ? 'reveal' : buzzed ? 'buzzed' : reading ? 'read' : 'ask'
  const words = depth === 'shallow' || voice !== 'on'
  const step = open && reading && at >= 0 && words ? lines[at] : ''

  // Who is here and how far this phone is, for listeners that outlive renders
  const members = useRef(room.members)
  const progress = useRef({ from: 0, ms: 0 })
  useEffect(() => {
    members.current = room.members
    progress.current = heard ? { from: lines.length, ms: total - left } : { from: Math.max(at, 0), ms: 0 }
  })
  const present = () => members.current.map((m) => m.id)
  const { nameOf } = room

  /* ---------- Clocks ---------- */

  // The clock to buzz starts once the question has been read, and waits while someone answers.
  // It does not wait for a repeat: the race is still on for everyone else
  const counting = heard && open
  useEffect(() => {
    if (!counting) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [counting])
  const [hand, setHand] = useState({ who: buzzed, left: HAND_MS })
  if (hand.who !== buzzed) setHand({ who: buzzed, left: HAND_MS })
  useEffect(() => {
    if (!buzzed) return
    const id = window.setInterval(() => setHand((h) => ({ ...h, left: Math.max(0, h.left - 100) })), 100)
    return () => window.clearInterval(id)
  }, [buzzed])

  /* ---------- Host rules ---------- */

  const { isHost, actions, onGame } = room
  useEffect(
    () =>
      onGame((msg) => {
        if (!isHost) return
        const mineToRule = (a: { round: number; seed: number }) => a.round === ask.round && a.seed === ask.seed
        if (msg.type === 'buzz' || msg.type === 'again') {
          const a = askSchema.safeParse(msg.data)
          if (!a.success || !mineToRule(a.data)) return
          actions.update((s) => (msg.type === 'buzz' ? takeBuzz(s, msg.from, ask, progress.current, present()) : takeAgain(s, msg.from, ask, present())))
        } else if (msg.type === 'answer') {
          const a = answerSchema.safeParse(msg.data)
          if (!a.success || !mineToRule(a.data)) return
          actions.update((s) => takeAnswer(s, msg.from, nameOf(msg.from), ask, a.data.value === q.answer, total, present()))
        }
      }),
    // The handlers read who is here through a ref, and the room through its actions
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onGame, isHost, ask, q, total],
  )

  // Whoever holds the buzzer has the time to type, and a little for the answer to arrive
  useEffect(() => {
    if (!isHost || !buzzed || reveal) return
    const id = window.setTimeout(() => actions.update((s) => timeOut(s, buzzed, nameOf(buzzed), ask, present())), HAND_MS + LATE_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, buzzed, reveal, ask])

  useLeavers(room, !reveal, buzzed, (here) => actions.update((s) => leavers(s, ask, here, nameOf)))

  // Nobody buzzed in time; a buzz still on its way gets a moment to land
  const clockOut = counting && left === 0
  useEffect(() => {
    if (!isHost || !clockOut) return
    const id = window.setTimeout(() => actions.update((s) => timeUp(s, ask)), LATE_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, clockOut, ask])

  const next = () => actions.update((s) => advance(s, ask))
  const [nextIn, setNextIn] = useState(REVEAL_MS)
  const revealed = !!reveal
  useEffect(() => {
    if (!revealed) return
    const started = Date.now()
    const tick = window.setInterval(() => setNextIn(Math.max(0, REVEAL_MS - (Date.now() - started))), 250)
    const id = isHost ? window.setTimeout(next, REVEAL_MS) : 0
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, isHost])

  /* ---------- This phone ---------- */

  const canBuzz = playing && open && !out && !(heard && left === 0)
  // One buzz and one answer per opening: a second press would only be noise
  const [sent, setSent] = useState({ buzzed, buzz: false, answer: false })
  if (sent.buzzed !== buzzed) setSent({ buzzed, buzz: false, answer: false })

  // A buzz the host never heard must not keep the button shut
  useEffect(() => {
    if (!sent.buzz) return
    const id = window.setTimeout(() => setSent((s) => ({ ...s, buzz: false })), 2000)
    return () => window.clearTimeout(id)
  }, [sent.buzz])

  const buzz = () => {
    if (!canBuzz || sent.buzz) return
    setSent({ ...sent, buzz: true })
    if (isHost) actions.update((s) => takeBuzz(s, me, ask, progress.current, present()))
    else actions.sendGame('buzz', ask)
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
    if (!mine || sent.answer) return
    setSent({ ...sent, answer: true })
    if (isHost) actions.update((s) => takeAnswer(s, me, nameOf(me), ask, value === q.answer, total, present()))
    else actions.sendGame('answer', { ...ask, value })
  }

  const repeat = () => {
    if (!canBuzz || reading) return
    setAgain(again + 1)
    setRepeating(true)
    if (isHost) actions.update((s) => takeAgain(s, me, ask, present()))
    else actions.sendGame('again', ask)
  }

  // Every answer and every ending is heard on every phone
  const lastTry = tries[tries.length - 1]
  const lastRight = !!lastTry?.points
  useEffect(() => {
    if (tries.length) play(lastRight ? 'correct' : 'wrong')
  }, [tries.length, lastRight])
  const ranOut = reveal?.how === 'time'
  useEffect(() => {
    if (ranOut) play('wrong')
  }, [ranOut])

  /* ---------- What Pip says ---------- */

  const holder = buzzed ? room.nameOf(buzzed) : ''
  const lastName = lastTry ? (lastTry.id === me ? t('play.you') : lastTry.name) : ''
  let line = t('echo.pipListen')
  let pose: PipPose = 'wave'
  if (reveal) {
    pose = reveal.how === 'right' ? 'cheer' : 'think'
    line = reveal.how === 'right' ? t('buzz.pipRight', { name: lastName }) : t(reveal.how === 'time' ? 'buzz.pipTime' : 'buzz.pipNobody', { answer: q.answer })
  } else if (buzzed) {
    pose = 'think'
    line = mine ? t('buzz.pipYourTurn') : t('buzz.pipGo', { name: holder })
  } else if (reading && lastTry && at < 0) line = t('echo.pipOthers', { name: lastName })
  else if (!reading) {
    pose = 'think'
    line = lastTry ? t('echo.pipOthers', { name: lastName }) : t('buzz.pipBuzz')
  }
  const lineKey = `${phase}-${buzzed ?? ''}-${tries.length}-${again}-${line}`
  useEffect(() => {
    onPip({ text: line, key: `${ask.round}-${lineKey}`, pose })
  }, [onPip, line, lineKey, pose, ask.round])

  /* ---------- The panel ---------- */

  let status = t('echo.buzzRoom')
  if (!playing) status = t('iceberg.watching')
  else if (out) status = t('rooms.lockedOut')
  else if (buzzed) status = t('buzz.answering', { name: holder })
  else if (heard && left === 0) status = t('iceberg.timeUp')
  else if (lastTry) status = t('echo.pipOthers', { name: lastName })
  else if (reading && voice !== 'on') status = t(`echo.status.${voice}`)

  let result = ''
  if (reveal?.how === 'right') result = t('buzz.gained', { name: lastName, n: lastTry.points })
  else if (reveal) result = t(reveal.how === 'time' ? 'buzz.timeUp' : 'buzz.nobody', { answer: q.answer })
  const lastRound = state.round >= state.rounds
  const secs = Math.ceil(nextIn / 1000)

  return (
    <div className="ec-board" data-phase={phase}>
      <EchoSea
        steps={lines.length}
        reading={reveal || !reading ? null : buzzed ? board.from : at}
        line={step || line}
        lineKey={step ? `step-${again}-${at}` : lineKey}
        large={!!step}
        spoken={voice === 'on' ? '' : step}
        pose={pose}
        shown={reveal ? q : undefined}
      />

      <div className="ice-panel">
        {reveal ? (
          <div className="ec-room-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={reveal.how === 'right' ? 'right' : 'miss'} role="status">
                {result}
              </p>
              <p className="ice-next">{lastRound ? t('iceberg.resultsIn', { n: secs }) : t('iceberg.nextIn', { n: secs })}</p>
              {isHost && (
                <button type="button" className="btn btn-secondary" onClick={next}>
                  {lastRound ? t('rooms.showResults') : t('iceberg.nextNow')}
                </button>
              )}
            </div>
            <div className="fl-ranking">
              <p className="fl-ranking-title">{t('buzz.tries')}</p>
              {tries.length ? (
                <ol>
                  {tries.map((tr, i) => (
                    <li key={i} className="fl-rank br-try" data-me={tr.id === me || undefined} data-scored={tr.points > 0 || undefined}>
                      <span className="fl-rank-n" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="fl-rank-name">{tr.id === me ? t('fold.youName', { name: tr.name }) : tr.name}</span>
                      <span className="fl-rank-how">{tr.points ? t('buzz.tryRight') : tr.late ? t('buzz.tryLate') : t('buzz.tryWrong')}</span>
                      <span className="fl-rank-points">{tr.points ? `+${tr.points}` : '0'}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="ice-status">{t('buzz.noTries')}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="ec-ask">
            {mine ? (
              <AnswerForm label={t('iceberg.yourSum')} onAnswer={answer} />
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
                      disabled={!canBuzz || sent.buzz}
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
            {(buzzed || heard) && (
              <div className="ec-side">
                {canBuzz && !repeating && (
                  <button type="button" className="btn btn-secondary" onClick={repeat}>
                    <RotateCcw aria-hidden="true" />
                    {t('echo.again')}
                  </button>
                )}
                {buzzed ? <AnswerClock left={hand.left} total={HAND_MS} /> : <AnswerClock left={left} total={total} />}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
