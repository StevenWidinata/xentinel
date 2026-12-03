import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { LocalRoundProps } from '../types'
import { ANSWER_MS, TYPE_MS, makeRound, newSeed, pointsFor, readCount, readOps } from './logic'
import { AnswerClock, AnswerForm, Berg, FlashRun } from './Board'

type Outcome =
  | { kind: 'right'; who: string; points: number }
  | { kind: 'wrong'; value: number }
  | { kind: 'time' }
  | { kind: 'nobody' }

type Phase = 'flash' | 'answer' | 'reveal'

/** One round on this device. The match mounts a fresh one for every round */
export function LocalRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const [seed, setSeed] = useState(newSeed)
  const opsRaw = options.ops
  const countRaw = options.count
  const round = useMemo(() => {
    const ops = readOps(opsRaw)
    return makeRound(depth, seed, ops, readCount(countRaw, ops))
  }, [depth, seed, opsRaw, countRaw])
  const [stage, setStage] = useState<'flash' | 'answer'>('flash')
  const [left, setLeft] = useState(ANSWER_MS)
  // The typing clock belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [typeClock, setTypeClock] = useState<{ who: string | null; left: number }>({ who: null, left: TYPE_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [miss, setMiss] = useState<{ value: number; id: number } | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const device = mode === 'device'

  // Pausing while numbers surface would let someone study them, so the round is dealt again
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'flash') setSeed(newSeed())
  }

  const answering = stage === 'answer' && !outcome
  const typing = device && answering && !!buzzed
  const typeLeft = typeClock.who === buzzed ? typeClock.left : TYPE_MS
  // Out of time, or everyone on the device got it wrong: the round is over
  const timeUp = answering && !typing && left === 0
  const nobody = device && answering && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : nobody ? { kind: 'nobody' } : null)
  const phase: Phase = shownOutcome ? 'reveal' : stage

  // Buzzers open once the last number sinks, for whoever is not locked out
  const open = device && phase === 'answer' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // The clock to answer; it waits while someone who buzzed is typing
  useEffect(() => {
    if (phase !== 'answer' || paused) return
    const id = window.setInterval(() => {
      if (typing) setTypeClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : TYPE_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, typing, buzzed])

  // Whoever buzzed and runs out of time to type counts as a wrong answer
  const typeLeftRef = useRef(typeLeft)
  useEffect(() => {
    typeLeftRef.current = typeLeft
  })
  useEffect(() => {
    if (!typing || paused || !buzzed) return
    const id = window.setTimeout(() => {
      onWrong(buzzed)
      play('wrong')
    }, typeLeftRef.current)
    return () => window.clearTimeout(id)
  }, [typing, paused, buzzed, onWrong])

  useEffect(() => {
    if (timeUp || nobody) play('wrong')
  }, [timeUp, nobody])

  // The Enter that submits an answer must not also press the next-round button it lands on,
  // so focus moves a moment later and presses right after the reveal are ignored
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

  const reveal = (o: Outcome) => setOutcome(o)

  const answer = (value: number) => {
    const who = device ? buzzed! : 'you'
    if (value === round.sum) {
      const points = pointsFor(ANSWER_MS - left)
      onPoint(who, points)
      reveal({ kind: 'right', who, points })
      return
    }
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    if (device) setMiss((m) => ({ value, id: (m?.id ?? 0) + 1 }))
    else reveal({ kind: 'wrong', value })
  }

  const name = (id: string) => players.find((p) => p.id === id)?.name ?? ''

  /* What Pip says, and how he stands */
  let line = t('iceberg.pipWatch')
  let lineKey = `watch-${seed}`
  let pose: PipPose = 'think'
  if (phase === 'answer') {
    pose = 'stand'
    if (typing) {
      line = t('iceberg.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
    } else if (miss) {
      line = t('iceberg.pipTryOthers', { value: miss.value })
      lineKey = `miss-${miss.id}`
    } else {
      line = device ? t('iceberg.pipBuzz') : t('iceberg.pipAsk')
      lineKey = 'ask'
    }
  } else if (phase === 'reveal' && shownOutcome) {
    const outcome = shownOutcome
    lineKey = `reveal-${outcome.kind}`
    if (outcome.kind === 'right') {
      pose = 'cheer'
      const run = streaks[outcome.who] ?? 0
      line =
        run >= 2
          ? device
            ? t('iceberg.pipStreakDevice', { name: name(outcome.who), n: run })
            : t('iceberg.pipStreak', { sum: round.sum, n: run })
          : device
            ? t('iceberg.pipRight', { name: name(outcome.who), sum: round.sum })
            : t('iceberg.pipRightSolo', { sum: round.sum })
    } else {
      pose = 'think'
      line =
        outcome.kind === 'wrong'
          ? t('iceberg.pipWrongSolo', { sum: round.sum, value: outcome.value })
          : outcome.kind === 'time'
            ? t('iceberg.pipTime', { sum: round.sum })
            : t('iceberg.pipNobody', { sum: round.sum })
    }
  }

  return (
    <div className="ice-board" data-phase={phase}>
      <div className="ice-stage">
        {phase === 'flash' && !paused ? (
          <FlashRun
            key={seed}
            terms={round.terms}
            depth={depth}
            onDone={() => {
              setStage('answer')
              play('go')
            }}
          />
        ) : (
          <Berg
            depth={depth}
            view={
              phase === 'reveal'
                ? {
                    kind: 'sum',
                    terms: round.terms,
                    totals: round.totals,
                    sum: round.sum,
                    result: shownOutcome?.kind === 'right' ? { kind: 'right', points: shownOutcome.points } : { kind: 'miss' },
                  }
                : phase === 'answer'
                  ? { kind: 'ask', terms: round.terms }
                  : { kind: 'idle' }
            }
          />
        )}
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel">
        {phase === 'flash' && <p className="ice-status">{t('iceberg.watch')}</p>}

        {phase === 'answer' && !device && (
          <div className="ice-answer-wrap">
            <AnswerForm label={t('iceberg.yourSum')} onAnswer={answer} />
            <AnswerClock left={left} total={ANSWER_MS} />
          </div>
        )}

        {phase === 'answer' && device && !typing && (
          <div className="ice-answer-wrap">
            <div>
              <p className="ice-status" role="status">
                {miss ? t('iceberg.pipTryOthers', { value: miss.value }) : t('iceberg.buzzNow')}
              </p>
              <p className="ice-keys">
                {players
                  .filter((p) => !lockedOut.includes(p.id))
                  .map((p) => (
                    <span key={p.id}>
                      {p.name} {p.key && <Keycap>{p.key}</Keycap>}
                    </span>
                  ))}
              </p>
            </div>
            <AnswerClock left={left} total={ANSWER_MS} />
          </div>
        )}

        {typing && (
          <div className="ice-answer-wrap">
            <AnswerForm key={buzzed} label={t('iceberg.sumFor', { name: name(buzzed!) })} onAnswer={answer} />
            <AnswerClock left={typeLeft} total={TYPE_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shownOutcome.kind === 'right' ? 'right' : 'miss'} role="status">
              {shownOutcome.kind === 'right'
                ? t('iceberg.gained', { name: device ? name(shownOutcome.who) : t('play.you'), n: shownOutcome.points })
                : t('iceberg.itWas', { sum: round.sum })}
              {shownOutcome.kind === 'right' && (streaks[shownOutcome.who] ?? 0) >= 2 && (
                <span className="ice-streak">{t('iceberg.streak', { n: streaks[shownOutcome.who] })}</span>
              )}
            </p>
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
              {last ? t('iceberg.seeResults') : t('play.nextRound')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
