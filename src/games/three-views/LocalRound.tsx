import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { blocks, buildPoints, emptyBuild, isRight, makeShape, match, newSeed, readViewsOptions, tap, viewsOf, type Heights } from './logic'
import { ViewsSea } from './Board'

type Outcome = { right: boolean; ms: number; points: number; views: number }

/**
 * One round of Three Views, solo: the shape shows only as its three views. Stack blocks on
 * the grid until the build's own views match all three; it goes in the moment they do.
 * When the clock runs out first, one build that fits is shown.
 */
export function ViewsRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readViewsOptions(options, depth), [options, depth])
  const [seed] = useState(newSeed)
  const shape = useMemo(() => makeShape(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [build, setBuild] = useState<Heights>(() => emptyBuild(shape))
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const phase = outcome ? 'reveal' : 'build'
  const m = match(shape.views, viewsOf(shape.size, build))
  const viewsRight = [m.top, m.front, m.side].filter(Boolean).length

  // The build clock, which a pause stops
  useEffect(() => {
    if (phase !== 'build' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const ended = useRef(false)
  const finish = (b: Heights) => {
    if (ended.current) return
    ended.current = true
    const right = isRight(shape, b)
    const ms = roundMs - left
    const mm = match(shape.views, viewsOf(shape.size, b))
    const views = [mm.top, mm.front, mm.side].filter(Boolean).length
    const points = buildPoints(views, ms, roundMs)
    setOutcome({ right, ms, points, views })
    if (right) {
      onPoint(points)
      play('correct')
    } else {
      onWrong(points)
      play('wrong')
      buzzDevice(80)
    }
  }

  // A build goes in the moment all three views match
  const change = (b: Heights) => {
    if (phase !== 'build' || paused) return
    setBuild(b)
    play('tap')
    if (isRight(shape, b)) finish(b)
  }
  const onTap = (c: number) => change(tap(build, c, shape.maxH))
  const onSet = (c: number, h: number) => {
    if (h !== build[c]) change(build.map((x, i) => (i === c ? h : x)))
  }

  // Time up: the build as it stands, which is not right, or it would already have gone in
  useEffect(() => {
    if (phase === 'build' && left === 0) finish(build)
    // finish reads the build as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, phase])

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

  const seconds = (ms: number) => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })

  /* What Pip says, and how he stands */
  let line = t('views.pipBuild')
  let lineKey = 'build'
  let pose: PipPose = 'think'
  if (outcome?.right) {
    pose = 'cheer'
    lineKey = 'right'
    line = streak >= 2 ? t('views.pipStreak', { n: streak }) : t('views.pipRight', { s: seconds(outcome.ms) })
  } else if (outcome) {
    lineKey = 'time'
    line = t('views.pipTime')
  } else if (viewsRight === 2) {
    lineKey = 'close'
    line = t('views.pipClose')
    pose = 'stand'
  }

  const hidden = paused && phase !== 'reveal'
  const n = blocks(build)
  const missed = outcome && !outcome.right

  return (
    <div className="ice-board tv-board" data-phase={phase}>
      <div className="ice-stage">
        <ViewsSea
          shape={shape}
          build={build}
          shown={missed ? shape.heights : undefined}
          caption={missed ? t('views.oneThatFits') : t('views.yourBuild')}
          hidden={hidden}
          onTap={phase === 'build' ? onTap : undefined}
          onSet={phase === 'build' ? onSet : undefined}
        />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel tv-panel">
        {phase === 'build' && !hidden && (
          <div className="tv-bar">
            <p className="tv-hint" aria-live="polite">
              {n ? t(n === 1 ? 'views.countOne' : 'views.count', { n, k: viewsRight }) : t('views.hint')}
            </p>
            <div className="tv-bar-end">
              <button type="button" className="btn btn-quiet" disabled={!n} onClick={() => change(emptyBuild(shape))}>
                {t('views.clear')}
              </button>
              <AnswerClock left={left} total={roundMs} />
            </div>
          </div>
        )}

        {phase === 'reveal' && outcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={outcome.right ? 'right' : 'miss'} role="status">
              {outcome.right ? t('views.right', { s: seconds(outcome.ms), p: outcome.points }) : t('views.timeUp', { k: outcome.views, p: outcome.points })}
              {outcome.right && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
