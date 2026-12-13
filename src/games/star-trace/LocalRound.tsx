import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { LEVELS, clearPoints, makeSky, newSeed, readTraceOptions, runPoints } from './logic'
import { ChainBar, StarSky } from './Board'
import { useChainRun } from './useChainRun'

/**
 * One round of Star Trace, solo: one run of the growing chain. Watch it, tap it back;
 * each chain held adds to the score as it happens and the next one is a star longer.
 * Misses cost a life; the run ends with the last life or at the top of the sky.
 */
export function TraceRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readTraceOptions(options), [options])
  const [seed] = useState(newSeed)
  const sky = useMemo(() => makeSky(depth, seed), [depth, seed])
  const { top } = LEVELS[depth]
  const chain = useChainRun(depth, sky, o.lives, paused, {
    onClear: (length) => onPoint(clearPoints(depth, length)),
    onMiss: () => onWrong(),
  })
  const { run, phase, flash } = chain
  const nextRef = useRef<HTMLButtonElement>(null)

  // A soft tick as each light comes up
  const litKey = chain.litIndex === null ? '' : `${run.length}-${chain.litIndex}`
  useEffect(() => {
    if (litKey && !paused) play('tap')
    // only a new light makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litKey])
  const tap = (star: number) => {
    chain.tap(star)
    play('tap')
  }

  // The tap that ends the run must not also press the next-round button it lands on
  const revealedAt = useRef(0)
  useEffect(() => {
    if (phase !== 'over') return
    revealedAt.current = performance.now()
    const id = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [phase])
  const next = () => {
    if (performance.now() - revealedAt.current > 250) onNext()
  }

  /* What Pip says, and how he stands */
  let line = t('trace.pipWatch', { k: run.length })
  let lineKey = `watch-${run.length}-${run.lives}`
  let pose: PipPose = 'think'
  if (phase === 'over') {
    lineKey = 'over'
    if (run.best >= top) {
      pose = 'cheer'
      line = t('trace.pipTop')
    } else if (run.best > 0) {
      pose = streak >= 3 ? 'cheer' : 'stand'
      line = t('trace.pipOver', { k: run.best })
    } else line = t('trace.pipNone')
  } else if (flash?.kind === 'cleared') {
    pose = 'cheer'
    lineKey = `cleared-${flash.length}`
    line = t('trace.pipCleared', { k: flash.length })
  } else if (flash?.kind === 'missed') {
    lineKey = `missed-${run.lives}`
    const lastLife = run.lives === 1
    line = flash.tapped === null ? t(lastLife ? 'trace.pipWaitedLast' : 'trace.pipWaited', { n: run.lives }) : t(lastLife ? 'trace.pipMissedLast' : 'trace.pipMissed', { n: run.lives })
  } else if (phase === 'tap') {
    pose = 'stand'
    lineKey = `tap-${run.length}`
    line = t('trace.pipTap')
  }

  const hidden = paused && phase !== 'over'
  const points = runPoints(depth, run)

  let hint = t('trace.watch', { k: run.length })
  if (phase === 'tap') hint = t('trace.hintTap')
  else if (flash?.kind === 'cleared') hint = t('trace.cleared', { k: flash.length })
  else if (flash?.kind === 'missed') hint = flash.tapped === null ? t('trace.waited') : t('trace.missed')

  return (
    <div className="ice-board st-board" data-phase={phase}>
      <div className="ice-stage">
        <StarSky
          sky={sky}
          hidden={hidden}
          lit={chain.litStar}
          litIndex={chain.litIndex}
          pressed={chain.pressed}
          flash={flash}
          onTap={phase === 'tap' && !hidden ? tap : undefined}
          order={phase === 'over' ? run.length : undefined}
        />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel st-panel">
        <ChainBar length={phase === 'over' ? run.best : run.length} taps={phase === 'tap' ? run.taps : 0} lives={run.lives} of={o.lives} best={run.best} />

        {phase !== 'over' && !hidden && (
          <div className="st-turn">
            <p className="st-hint" role="status">
              {hint}
            </p>
            {phase === 'tap' && <AnswerClock left={chain.idle} total={chain.idleMs} />}
          </div>
        )}

        {phase === 'over' && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={points > 0 ? 'right' : 'miss'} role="status">
              {run.best >= top ? t('trace.top', { k: run.best, n: points }) : run.best > 0 ? t('trace.over', { k: run.best, n: points }) : t('trace.none')}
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
