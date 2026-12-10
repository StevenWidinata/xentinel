import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { Depth } from '../../store/settings'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { PICK_MS, POINTS, TYPE_MS, WRONG, isRight, makeQuestion, readBuzzOptions, type BuzzOptions } from './logic'
import { BuzzSea, Choices, useAnswerText } from './Board'
import type { Question } from './tools'

type Outcome = { kind: 'right'; who: string; picked: number | null } | { kind: 'wrong'; picked: number | null } | { kind: 'time' } | { kind: 'nobody' }

/**
 * The makers asked lately, across rounds on this device, so a match keeps changing
 * the sort of question even though each round mounts fresh
 */
const recent: string[] = []

function deal(depth: Depth, o: BuzzOptions): Question {
  const q = makeQuestion(depth, newSeed(), o, recent.slice(-8))
  recent.push(q.maker)
  if (recent.length > 16) recent.shift()
  return q
}

/**
 * One Buzz Rush question on this device. A memory question flashes its items first;
 * then the question is up and the buzzers open. Whoever buzzes first types the number
 * or picks one of four. Right scores 10; wrong, or running out of time after buzzing,
 * costs 5 and locks that player out, and the others can still buzz. Nobody is told
 * what the wrong answer was
 */
export function BuzzRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const answerText = useAnswerText()
  const o = useMemo(() => readBuzzOptions(options), [options])
  const [q, setQ] = useState(() => deal(depth, o))
  const typed = q.answer.type === 'number'
  const answerMs = o.time * 1000
  const handMs = typed ? TYPE_MS : PICK_MS
  const device = mode === 'device'

  const [stage, setStage] = useState<'flash' | 'ask'>(q.flash ? 'flash' : 'ask')
  const [left, setLeft] = useState(answerMs)
  // The clock to answer belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [handClock, setHandClock] = useState<{ who: string | null; left: number }>({ who: null, left: handMs })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [miss, setMiss] = useState<{ name: string; id: number } | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // Pausing while a memory question's items are up would let someone study them, so a new question comes
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'flash') setQ(deal(depth, o))
  }

  const asking = stage === 'ask' && !outcome
  const holding = device && asking && !!buzzed
  const handLeft = handClock.who === buzzed ? handClock.left : handMs
  const timeUp = asking && !holding && left === 0
  const nobody = device && asking && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const shown: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : nobody ? { kind: 'nobody' } : null)
  const phase = shown ? 'reveal' : stage

  // Buzzers open once the question is up, for whoever is not locked out
  const open = device && phase === 'ask' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // A memory question's items stay up for their time, then go under
  useEffect(() => {
    if (stage !== 'flash' || paused || !q.flash) return
    const id = window.setTimeout(() => {
      setStage('ask')
      play('go')
    }, q.flash.ms)
    return () => window.clearTimeout(id)
  }, [stage, paused, q])

  // The clock to buzz; it waits while whoever buzzed is answering
  useEffect(() => {
    if (phase !== 'ask' || paused) return
    const id = window.setInterval(() => {
      if (holding) setHandClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : handMs) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, holding, buzzed, handMs])

  const name = (id: string) => players.find((p) => p.id === id)?.name ?? ''

  const missed = (who: string) => {
    onWrong(who, WRONG)
    play('wrong')
    buzzDevice(80)
    setMiss((m) => ({ name: name(who), id: (m?.id ?? 0) + 1 }))
  }

  // Whoever buzzed and runs out of time to answer counts as a wrong answer
  const handLeftRef = useRef(handLeft)
  const missedRef = useRef(missed)
  useEffect(() => {
    handLeftRef.current = handLeft
    missedRef.current = missed
  })
  useEffect(() => {
    if (!holding || paused || !buzzed) return
    const who = buzzed
    const id = window.setTimeout(() => missedRef.current(who), handLeftRef.current)
    return () => window.clearTimeout(id)
  }, [holding, paused, buzzed])

  useEffect(() => {
    if (timeUp || nobody) play('wrong')
  }, [timeUp, nobody])

  const counted = useRef(false)
  const answer = (given: number) => {
    if (!asking || (device && !buzzed) || counted.current) return
    const who = device ? buzzed! : 'you'
    const picked = typed ? null : given
    if (isRight(q, given)) {
      counted.current = true
      onPoint(who, POINTS)
      setOutcome({ kind: 'right', who, picked })
      return
    }
    if (device) missed(who)
    else {
      counted.current = true
      onWrong(who, WRONG)
      play('wrong')
      setOutcome({ kind: 'wrong', picked })
    }
  }

  // The click or Enter that answers must not also press the next-question button it lands on
  const revealedAt = useRef(0)
  useEffect(() => {
    if (phase !== 'reveal') return
    revealedAt.current = performance.now()
    const id = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [phase])
  const next = () => {
    if (performance.now() - revealedAt.current > 250) onNext()
  }

  /* What Pip says, and how he stands */
  const answerSaid = answerText(q)
  let line = t('buzz.pipRemember')
  let lineKey = `flash-${q.maker}-${q.text.key}`
  let pose: PipPose = 'think'
  if (phase === 'ask') {
    pose = 'stand'
    if (holding) {
      line = t('buzz.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
    } else if (miss) {
      line = t('buzz.pipTryOthers', { name: miss.name, n: -WRONG })
      lineKey = `miss-${miss.id}`
    } else {
      line = device ? t('buzz.pipBuzz') : t('buzz.pipAsk')
      lineKey = 'ask'
    }
  } else if (phase === 'reveal' && shown) {
    lineKey = `reveal-${shown.kind}`
    if (shown.kind === 'right') {
      pose = 'cheer'
      const run = streaks[shown.who] ?? 0
      line = run >= 2 ? t('buzz.pipStreak', { name: device ? name(shown.who) : t('play.you'), n: run }) : t('buzz.pipRight', { name: device ? name(shown.who) : t('play.you') })
    } else {
      line = shown.kind === 'wrong' ? t('buzz.pipWrong', { answer: answerSaid }) : shown.kind === 'time' ? t('buzz.pipTime', { answer: answerSaid }) : t('buzz.pipNobody', { answer: answerSaid })
    }
  }

  const picked = shown && (shown.kind === 'right' || shown.kind === 'wrong') ? shown.picked : null
  const hidden = paused && phase === 'flash'
  const free = players.filter((p) => !lockedOut.includes(p.id))

  return (
    <div className="ice-board br-board" data-phase={phase}>
      <div className="ice-stage">
        <BuzzSea q={q} phase={phase} hidden={hidden} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel br-panel">
        {phase === 'flash' && <p className="ice-status">{t('buzz.watch')}</p>}

        {phase === 'ask' && (
          <div className="br-ask">
            {!typed && (
              <Choices
                q={q}
                label={holding ? t('buzz.pickFor', { name: name(buzzed!) }) : t('buzz.answers')}
                enabled={device ? holding : true}
                onPick={answer}
                focus={(device ? holding : true) && !paused}
              />
            )}
            <div className="br-ask-bar">
              {device && !holding ? (
                <div>
                  <p className="ice-status" role="status">
                    {miss ? t('buzz.tryOthers', { name: miss.name, n: -WRONG }) : t('buzz.buzzNow')}
                  </p>
                  <p className="ice-keys">
                    {free.map((p) => (
                      <span key={p.id}>
                        {p.name} {p.key && <Keycap>{p.key}</Keycap>}
                      </span>
                    ))}
                  </p>
                </div>
              ) : typed ? (
                <AnswerForm key={buzzed ?? 'you'} label={device ? t('buzz.typeFor', { name: name(buzzed!) }) : t('buzz.yourAnswer')} onAnswer={answer} focus={!paused} />
              ) : (
                <p className="ice-status" role="status">
                  {device ? t('buzz.pickFor', { name: name(buzzed!) }) : t('buzz.pickOne')} <span className="br-keys-hint">{t('buzz.keysHint')}</span>
                </p>
              )}
              {holding ? <AnswerClock left={handLeft} total={handMs} /> : <AnswerClock left={left} total={answerMs} />}
            </div>
          </div>
        )}

        {phase === 'reveal' && shown && (
          <div className="br-ask">
            {!typed && <Choices q={q} label={t('buzz.answers')} enabled={false} onPick={() => {}} revealed picked={picked} />}
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shown.kind === 'right' ? 'right' : 'miss'} role="status">
                {shown.kind === 'right'
                  ? t('buzz.gained', { name: device ? name(shown.who) : t('play.you'), n: POINTS })
                  : shown.kind === 'wrong'
                    ? t('buzz.wrong', { answer: answerSaid, n: -WRONG })
                    : shown.kind === 'time'
                      ? t('buzz.timeUp', { answer: answerSaid })
                      : t('buzz.nobody', { answer: answerSaid })}
                {shown.kind === 'right' && (streaks[shown.who] ?? 0) >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streaks[shown.who] })}</span>}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('buzz.nextQuestion')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
