import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type { PipPose } from '../../components/Pip'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { useVoice } from '../../lib/voice'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import { newSeed } from '../iceberg-sum/logic'
import type { LocalRoundProps } from '../types'
import { EchoSea } from './Board'
import { useReading } from './hooks'
import { makeQuestion, otherSeed, pointsFor, readEchoOptions } from './logic'
import { phrases } from './text'

type Outcome = { kind: 'right'; points: number } | { kind: 'wrong'; value: number } | { kind: 'time' }

/**
 * One question, solo: Pip reads it, the clock runs, and it can be read again for a point.
 * The answer can go in at any time, even while he is still reading.
 */
export function EchoRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const voice = useVoice()
  const { kinds, speed, time } = useMemo(() => readEchoOptions(options), [options])
  const total = time * 1000
  const [seed, setSeed] = useState(newSeed)
  const q = useMemo(() => makeQuestion(depth, seed, kinds), [depth, seed, kinds])
  const lines = useMemo(() => phrases(q, t), [q, t])
  const [stage, setStage] = useState<'read' | 'answer'>('read')
  const [repeats, setRepeats] = useState(0)
  /** Counts readings, so one cut short by a pause starts over */
  const [reads, setReads] = useState(0)
  const [left, setLeft] = useState(total)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // Pausing the first reading and hearing it over would be a free repeat, so another question
  // is dealt. A repeat is already paid for: it starts over
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'read' && !outcome) {
      if (repeats === 0) setSeed(otherSeed(depth, q, kinds, newSeed))
      setReads(reads + 1)
    }
  }

  const timeUp = stage === 'answer' && !outcome && left === 0
  const shown: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase = shown ? 'reveal' : stage

  const at = useReading({
    lines,
    depth,
    speed,
    run: `${seed}-${reads}`,
    on: phase === 'read' && !paused,
    onDone: () => setStage('answer'),
  })
  /** Easiest depth, or nothing to hear: the words come up as they are read */
  const words = depth === 'shallow' || voice !== 'on'

  useEffect(() => {
    if (phase !== 'answer' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // Time up ends a streak the same as a wrong answer
  const counted = useRef(false)
  const wrong = useRef(onWrong)
  useEffect(() => {
    wrong.current = onWrong
  })
  useEffect(() => {
    if (!timeUp || counted.current) return
    counted.current = true
    wrong.current()
    play('wrong')
  }, [timeUp])

  // The Enter that sends an answer must not also press the button that takes its place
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

  const answer = (value: number) => {
    if (shown || paused || counted.current) return
    counted.current = true
    if (value === q.answer) {
      const points = pointsFor(total - left, total, repeats)
      onPoint(points)
      setOutcome({ kind: 'right', points })
      return
    }
    onWrong()
    play('wrong')
    buzzDevice(80)
    setOutcome({ kind: 'wrong', value })
  }

  const again = () => {
    setRepeats(repeats + 1)
    setReads(reads + 1)
    setStage('read')
  }

  const step = phase === 'read' && at >= 0 && words && !paused ? lines[at] : ''
  let line = t('echo.pipListen')
  let lineKey = `listen-${reads}`
  let pose: PipPose = 'wave'
  if (step) {
    line = step
    lineKey = `step-${reads}-${at}`
  } else if (phase === 'answer') {
    line = t('echo.pipAsk')
    lineKey = 'ask'
    pose = 'think'
  } else if (shown) {
    lineKey = 'reveal'
    pose = shown.kind === 'right' ? 'cheer' : 'think'
    if (shown.kind === 'right') line = streak >= 2 ? t('iceberg.pipStreak', { sum: q.answer, n: streak }) : t('iceberg.pipRightSolo', { sum: q.answer })
    else line = shown.kind === 'wrong' ? t('iceberg.pipWrongSolo', { sum: q.answer, value: shown.value }) : t('iceberg.pipTime', { sum: q.answer })
  }

  return (
    <div className="ec-board" data-phase={phase}>
      <EchoSea
        steps={lines.length}
        reading={phase === 'read' ? at : null}
        line={line}
        lineKey={lineKey}
        large={!!step}
        spoken={voice === 'on' ? '' : step}
        pose={pose}
        shown={shown ? q : undefined}
      />

      <div className="ice-panel">
        {shown ? (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shown.kind === 'right' ? 'right' : 'miss'} role="status">
              {shown.kind === 'right'
                ? t('iceberg.gained', { name: t('play.you'), n: shown.points })
                : shown.kind === 'wrong'
                  ? t('iceberg.youSaid', { value: shown.value, sum: q.answer })
                  : t('iceberg.itWas', { sum: q.answer })}
              {shown.kind === 'right' && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
            </p>
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
              {last ? t('iceberg.seeResults') : t('play.nextRound')}
            </button>
          </div>
        ) : (
          <div className="ice-answer-wrap">
            <AnswerForm key={seed} label={t('iceberg.yourSum')} onAnswer={answer} focus={phase === 'answer' && !paused} />
            {phase === 'read' ? (
              <p className="ice-status ec-status">{t(`echo.status.${voice}`)}</p>
            ) : (
              <div className="ec-side">
                <button type="button" className="btn btn-secondary" onClick={again}>
                  <RotateCcw aria-hidden="true" />
                  {t('echo.again')}
                </button>
                <AnswerClock left={left} total={total} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
