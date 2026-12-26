import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { LocalRoundProps } from '../types'
import { ANSWER_MS, makeRound, newSeed, pointsFor, readCount, readOps } from './logic'
import { AnswerClock, AnswerForm, Berg, FlashRun } from './Board'

type Outcome = { kind: 'right'; points: number } | { kind: 'wrong'; value: number } | { kind: 'time' }

type Phase = 'flash' | 'answer' | 'reveal'

/** One round on this phone. The match mounts a fresh one for every round */
export function LocalRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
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
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // Pausing while numbers surface would let someone study them, so the round is dealt again
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'flash') setSeed(newSeed())
  }

  const answering = stage === 'answer' && !outcome
  const timeUp = answering && left === 0
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase: Phase = shownOutcome ? 'reveal' : stage

  // The clock to answer
  useEffect(() => {
    if (phase !== 'answer' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // Running out counts as a miss, once
  const counted = useRef(false)
  useEffect(() => {
    if (!timeUp || counted.current) return
    counted.current = true
    onWrong()
    play('wrong')
  }, [timeUp, onWrong])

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
    if (!answering || counted.current) return
    counted.current = true
    if (value === round.sum) {
      const points = pointsFor(ANSWER_MS - left)
      onPoint(points)
      reveal({ kind: 'right', points })
      return
    }
    onWrong()
    play('wrong')
    buzzDevice(80)
    reveal({ kind: 'wrong', value })
  }

  /* What Pip says, and how he stands */
  let line = t('iceberg.pipWatch')
  let lineKey = `watch-${seed}`
  let pose: PipPose = 'think'
  if (phase === 'answer') {
    pose = 'stand'
    line = t('iceberg.pipAsk')
    lineKey = 'ask'
  } else if (phase === 'reveal' && shownOutcome) {
    const outcome = shownOutcome
    lineKey = `reveal-${outcome.kind}`
    if (outcome.kind === 'right') {
      pose = 'cheer'
      line = streak >= 2 ? t('iceberg.pipStreak', { sum: round.sum, n: streak }) : t('iceberg.pipRightSolo', { sum: round.sum })
    } else {
      pose = 'think'
      line = outcome.kind === 'wrong' ? t('iceberg.pipWrongSolo', { sum: round.sum, value: outcome.value }) : t('iceberg.pipTime', { sum: round.sum })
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

        {phase === 'answer' && (
          <div className="ice-answer-wrap">
            <AnswerForm label={t('iceberg.yourSum')} onAnswer={answer} />
            <AnswerClock left={left} total={ANSWER_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shownOutcome.kind === 'right' ? 'right' : 'miss'} role="status">
              {shownOutcome.kind === 'right'
                ? t('iceberg.gained', { name: t('play.you'), n: shownOutcome.points })
                : t('iceberg.itWas', { sum: round.sum })}
              {shownOutcome.kind === 'right' && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
