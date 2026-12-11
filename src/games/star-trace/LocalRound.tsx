import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { makeSky, newSeed, pointsFor, readTraceOptions, skyAt, trace, type Trace } from './logic'
import { Picker, StarSky } from './Board'

type Outcome = { picked: number | null; taps: number[]; trace: Trace | null; points: number; timeUp: boolean }

/**
 * One round of Star Trace, solo: the sky plays every constellation, then the clock starts.
 * Pick one and tap its stars in the order they lit. A slip or the whole order ends it;
 * so does the clock, counting whatever was tapped right.
 */
export function TraceRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readTraceOptions(options), [options])
  const [seed] = useState(newSeed)
  const sky = useMemo(() => makeSky(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [elapsed, setElapsed] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [taps, setTaps] = useState<number[]>([])
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const phase = outcome ? 'reveal' : elapsed < sky.doneAt ? 'watch' : 'trace'
  const now = skyAt(sky, elapsed)

  // The sky's clock only runs while the game does, so a pause never costs a light
  useEffect(() => {
    if (phase !== 'watch' || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const at = performance.now()
      const step = at - last
      last = at
      setElapsed((v) => v + step)
    }, 40)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // A soft tick as each light comes up
  const litKey = now.lit ? `${now.lit.c}-${now.lit.i}` : ''
  useEffect(() => {
    if (litKey && !paused) play('tap')
    // only a new light makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litKey])

  // The clock to pick and tap
  useEffect(() => {
    if (phase !== 'trace' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const ended = useRef(false)
  const finish = (p: number | null, run: number[], timeUp: boolean) => {
    if (ended.current) return
    ended.current = true
    const tr = p === null ? null : trace(sky.constellations[p].order, run)
    const points = tr ? pointsFor(tr) : 0
    setOutcome({ picked: p, taps: run, trace: tr, points, timeUp })
    if (points > 0) {
      onPoint(points)
      if (tr?.whole) play('correct')
    } else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }

  // Time up counts whatever was tapped right
  useEffect(() => {
    if (phase === 'trace' && left === 0) finish(picked, taps, true)
    // finish reads the taps as the clock ran out on them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, phase])

  const tap = (star: number) => {
    if (phase !== 'trace' || picked === null) return
    const run = [...taps, star]
    const tr = trace(sky.constellations[picked].order, run)
    setTaps(run)
    if (tr.slipped || tr.whole) finish(picked, run, false)
    else play('tap')
  }

  // Once a star is down the pick is locked in
  const pick = (c: number) => {
    if (phase !== 'trace' || taps.length) return
    setPicked(c)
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

  const n = sky.constellations.length
  const total = picked === null ? 0 : sky.constellations[picked].order.length

  /* What Pip says, and how he stands */
  let line = t('trace.pipWatch', { n })
  let lineKey = 'watch'
  let pose: PipPose = 'think'
  if (outcome) {
    const tr = outcome.trace
    if (tr?.whole) {
      pose = 'cheer'
      lineKey = 'whole'
      line = streak >= 2 ? t('trace.pipStreak', { n: streak }) : t('trace.pipWhole')
    } else if (tr && tr.right > 0) {
      pose = 'stand'
      lineKey = 'some'
      line = t('trace.pipSome', { k: tr.right, n: sky.constellations[outcome.picked!].order.length })
    } else {
      lineKey = 'none'
      line = outcome.timeUp && !outcome.taps.length ? t('trace.pipTime') : t('trace.pipNone')
    }
  } else if (phase === 'trace') {
    pose = 'stand'
    lineKey = picked === null ? 'pick' : 'tap'
    line = picked === null ? t('trace.pipPick') : t('trace.pipTap')
  }

  const hidden = paused && phase !== 'reveal'

  let resultText = ''
  if (outcome) {
    const tr = outcome.trace
    const k = tr?.right ?? 0
    const all = outcome.picked === null ? 0 : sky.constellations[outcome.picked].order.length
    if (tr?.whole) resultText = t('trace.whole', { n: outcome.points })
    else if (k > 0) resultText = t(outcome.timeUp ? 'trace.someTime' : 'trace.some', { k, total: all, n: outcome.points })
    else if (outcome.timeUp) resultText = t(outcome.picked === null ? 'trace.timeNoPick' : 'trace.timeNone')
    else resultText = t('trace.none')
  }

  return (
    <div className="ice-board st-board" data-phase={phase}>
      <div className="ice-stage">
        <div className="st-field">
          <StarSky
            sky={sky}
            hidden={hidden}
            view={
              phase === 'watch'
                ? { kind: 'watch', lit: now.lit, playing: now.playing }
                : phase === 'trace'
                  ? { kind: 'trace', picked, taps, onTap: tap }
                  : { kind: 'reveal', picked: outcome!.picked, taps: outcome!.taps }
            }
          />
          {phase === 'trace' && !hidden && <Picker sky={sky} picked={picked} onPick={pick} locked={taps.length > 0} />}
        </div>
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel st-panel">
        {phase === 'watch' && (
          <p className="ice-status">{now.playing === null ? t('trace.watch', { n }) : t('trace.watching', { c: now.playing + 1, n })}</p>
        )}

        {phase === 'trace' && !hidden && (
          <div className="st-trace-bar">
            <p className="st-hint" aria-live="polite">
              {picked === null ? t('trace.hintPick') : taps.length ? t('trace.progress', { k: taps.length, n: total }) : t('trace.hintTap')}
            </p>
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'reveal' && outcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={outcome.points > 0 ? 'right' : 'miss'} role="status">
              {resultText}
              {outcome.trace?.whole && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
