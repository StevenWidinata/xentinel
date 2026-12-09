import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { makeField, pointsFor, readFieldOptions } from './logic'
import { FieldSea } from './Board'

type Outcome = { kind: 'exact' | 'near' | 'far'; value: number; off: number; points: number } | { kind: 'time' }

/**
 * One round of Flicker Field, solo: add up the grid against the clock while some of it
 * blinks, and type the total. It counts by how close it lands; running out of time
 * counts nothing. Flicker Field has no shared-device mode, so this is only ever played solo
 */
export function FieldRound({ depth, options, streaks, last, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readFieldOptions(options), [options])
  const [seed] = useState(newSeed)
  const field = useMemo(() => makeField(depth, seed, o), [depth, seed, o])
  const roundMs = o.time * 1000
  const [startedAt] = useState(() => Date.now())
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const { total } = field
  // The play screen puts focus on the game's heading as the round starts; the total field takes it straight after
  const [focusReady, setFocusReady] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setFocusReady(true), 50)
    return () => window.clearTimeout(id)
  }, [])

  const timeUp = !outcome && left === 0
  const shown: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase = shown ? 'reveal' : 'play'

  // Nobody buzzes here
  useEffect(() => {
    onBuzzOpen(false)
  }, [onBuzzOpen])

  // A round that runs out counts nothing, once
  const ended = useRef(false)
  useEffect(() => {
    if (!timeUp || ended.current) return
    ended.current = true
    setOutcome({ kind: 'time' })
    onWrong('you')
    play('wrong')
    // timeUp is what this waits for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])

  // The round clock
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const answer = (value: number) => {
    if (ended.current) return
    ended.current = true
    const off = Math.abs(value - total)
    const points = pointsFor(value, total)
    setOutcome({ kind: off === 0 ? 'exact' : points > 0 ? 'near' : 'far', value, off, points })
    if (points > 0) onPoint('you', points)
    else {
      onWrong('you')
      play('wrong')
      buzzDevice(80)
    }
  }

  // The Enter that answers must not also press the next-round button it lands on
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
  let line = t('flicker.pipStart')
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (shown) {
    lineKey = `reveal-${shown.kind}`
    const run = streaks.you ?? 0
    if (shown.kind === 'exact' || shown.kind === 'near') {
      pose = 'cheer'
      line = run >= 2 ? t('flicker.pipStreak', { n: run }) : shown.kind === 'exact' ? t('flicker.pipExact', { total }) : t('flicker.pipNear', { off: shown.off })
    } else {
      pose = shown.kind === 'far' ? 'stand' : 'think'
      line = shown.kind === 'far' ? t('flicker.pipFar', { total }) : t('flicker.pipTime', { total })
    }
  } else if (left <= roundMs / 2) {
    line = t('flicker.pipHalf')
    lineKey = 'half'
  }

  const hidden = paused && phase === 'play'

  let resultText = ''
  if (shown) {
    if (shown.kind === 'exact') resultText = t('flicker.exact', { total, n: shown.points })
    else if (shown.kind === 'near') resultText = t('flicker.near', { value: shown.value, off: shown.off, total, n: shown.points })
    else if (shown.kind === 'far') resultText = t('flicker.far', { value: shown.value, off: shown.off, total })
    else resultText = t('flicker.timeUp', { total })
  }

  return (
    <div className="ice-board ff-board" data-phase={phase}>
      <div className="ice-stage">
        <FieldSea field={field} depth={depth} revealed={phase === 'reveal'} hidden={hidden} startedAt={startedAt} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel ff-panel">
        {phase === 'play' && (
          <div className="ice-answer-wrap">
            <AnswerForm label={t('flicker.yourTotal')} onAnswer={answer} focus={focusReady && !paused} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'reveal' && shown && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shown.kind === 'exact' || shown.kind === 'near' ? 'right' : 'miss'} role="status">
              {resultText}
              {(shown.kind === 'exact' || shown.kind === 'near') && (streaks.you ?? 0) >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streaks.you })}</span>}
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
