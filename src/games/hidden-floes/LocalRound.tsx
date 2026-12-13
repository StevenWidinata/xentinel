import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { check, makeField, newSeed, readFloeOptions, type Cell, type Check } from './logic'
import { FloeGrid } from './Board'

type Outcome = { check: Check; filled: number; timeUp: boolean }

/**
 * One round of Hidden Floes, solo: the floes show for the depth's time, then sink. Tap the
 * cells to put them back against the clock and press Done; running out of time counts
 * whatever was filled.
 */
export function FloesRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readFloeOptions(options), [options])
  const [seed] = useState(newSeed)
  const field = useMemo(() => makeField(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [looked, setLooked] = useState(0)
  const [filled, setFilled] = useState<Cell[]>([])
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const phase = outcome ? 'reveal' : looked < field.lookMs ? 'look' : 'rebuild'

  // The look clock only runs while the game does, so a pause never costs a moment of looking
  useEffect(() => {
    if (phase !== 'look' || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const step = now - last
      last = now
      setLooked((v) => v + step)
    }, 40)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // A soft sound as the floes sink
  useEffect(() => {
    if (phase === 'rebuild') play('tap')
  }, [phase])

  // The rebuild clock
  useEffect(() => {
    if (phase !== 'rebuild' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const ended = useRef(false)
  const finish = (cells: Cell[], timeUp: boolean) => {
    if (ended.current) return
    ended.current = true
    const c = check(field, cells)
    setOutcome({ check: c, filled: cells.length, timeUp })
    if (c.points > 0) {
      onPoint(c.points)
      if (c.perfect) play('correct')
    } else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }

  // Time up counts whatever is filled
  useEffect(() => {
    if (phase === 'rebuild' && left === 0) finish(filled, true)
    // finish reads the grid as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, phase])

  const flip = (c: Cell) => {
    if (phase !== 'rebuild') return
    setFilled((f) => (f.includes(c) ? f.filter((x) => x !== c) : [...f, c]))
    play('tap')
  }

  // The tap that finishes must not also press the next-round button it lands on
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

  const n = field.floes.length
  const k = field.cells.length

  /* What Pip says, and how he stands */
  let line = t('floes.pipLook', { n, s: (field.lookMs / 1000).toLocaleString() })
  let lineKey = 'look'
  let pose: PipPose = 'think'
  if (outcome) {
    const c = outcome.check
    if (c.perfect) {
      pose = 'cheer'
      lineKey = 'perfect'
      line = streak >= 2 ? t('floes.pipStreak', { n: streak }) : t('floes.pipPerfect')
    } else if (c.points > 0) {
      pose = c.exact.length * 2 >= k ? 'cheer' : 'stand'
      lineKey = 'some'
      line = t('floes.pipSome', { e: c.exact.length, k })
    } else {
      lineKey = 'none'
      line = outcome.timeUp && outcome.filled === 0 ? t('floes.pipTime') : t('floes.pipNone')
    }
  } else if (phase === 'rebuild') {
    lineKey = 'rebuild'
    line = t('floes.pipRebuild')
    pose = 'stand'
  }

  const hidden = paused && phase !== 'reveal'

  let resultText = ''
  if (outcome) {
    const c = outcome.check
    if (c.perfect) resultText = t('floes.perfect', { n: c.points })
    else if (outcome.timeUp && outcome.filled === 0) resultText = t('floes.timeNone')
    else resultText = t('floes.tally', { e: c.exact.length, near: c.near.length, w: c.wrong.length, n: c.points })
  }

  return (
    <div className="ice-board hf-board" data-phase={phase}>
      <div className="ice-stage">
        <FloeGrid
          size={field.size}
          hidden={hidden}
          view={
            phase === 'look'
              ? { kind: 'look', field, left: Math.max(0, 1 - looked / field.lookMs) }
              : phase === 'rebuild'
                ? { kind: 'rebuild', filled, onFlip: flip }
                : { kind: 'reveal', check: outcome!.check }
          }
        />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel hf-panel">
        {phase === 'look' && <p className="ice-status">{t('floes.watch', { n })}</p>}

        {phase === 'rebuild' && !hidden && (
          <div className="hf-bar">
            <p className="hf-hint" aria-live="polite">
              {filled.length === 1 ? t('floes.filledOne') : filled.length ? t('floes.filled', { k: filled.length }) : t('floes.hint')}
            </p>
            <div className="hf-bar-end">
              <button type="button" className="btn btn-quiet" disabled={!filled.length} onClick={() => setFilled([])}>
                {t('floes.clear')}
              </button>
              <button type="button" className="btn btn-primary" disabled={!filled.length} onClick={() => finish(filled, false)}>
                {t('floes.done')}
              </button>
              <AnswerClock left={left} total={roundMs} />
            </div>
          </div>
        )}

        {phase === 'reveal' && outcome && (
          <div className="ice-reveal">
              <p className="ice-result" data-kind={outcome.check.points > 0 ? 'right' : 'miss'} role="status">
                {resultText}
                {outcome.check.perfect && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
