import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { makeRound, pointsFor, readTideOptions, trim, type Step, type Tile } from './logic'
import { BuildBar, TideSea, Working } from './Board'
import { settle, useBuild } from './build'

/** An answer that counts: what was made and how */
interface Claim {
  value: number
  off: number
  steps: Step[]
  tile: number
}

type Outcome = (Claim & { kind: 'exact' | 'near' | 'far'; points: number }) | { kind: 'none' }

const judge = (c: Claim, target: number): Outcome => {
  const points = pointsFor(c.value, target)
  return { ...c, kind: c.off === 0 ? 'exact' : points > 0 ? 'near' : 'far', points }
}

/**
 * One round of Target Tide on this phone: build against the clock and answer. When time
 * runs out, your closest made number counts.
 */
export function TideRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readTideOptions(options), [options])
  const [seed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { numbers, target, solution } = round
  const roundMs = o.time * 1000
  const build = useBuild(numbers, o.ops)
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const answering = !outcome
  const timeUp = answering && left === 0

  // When the round runs out, the closest number you made counts
  const endOutcome = (): Outcome => {
    const made = build.tiles.filter((x) => x.id >= numbers.length)
    const pool = o.all ? (build.tiles.length === 1 ? made : []) : made
    if (!pool.length) return { kind: 'none' }
    const closest = pool.reduce((a, b) => (Math.abs(b.value - target) < Math.abs(a.value - target) ? b : a))
    return judge({ value: closest.value, off: Math.abs(closest.value - target), steps: build.steps, tile: closest.id }, target)
  }
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? endOutcome() : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // A round that runs out scores once, whatever it lands on
  const scored = useRef(false)
  useEffect(() => {
    if (outcome || !timeUp || scored.current) return
    scored.current = true
    const end = endOutcome()
    setOutcome(end)
    if (end.kind !== 'none' && end.points > 0) onPoint(end.points)
    else {
      onWrong()
      play('wrong')
    }
    // endOutcome reads this render's build, which is what the round ended on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp, outcome])

  // The round clock
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // The Enter or tap that answers must not also press the next-round button it lands on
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

  const answer = (tile: Tile) => {
    if (!answering || scored.current) return
    const verdict = judge({ value: tile.value, off: Math.abs(tile.value - target), steps: build.steps, tile: tile.id }, target)
    if (verdict.kind === 'none') return
    scored.current = true
    setOutcome(verdict)
    if (verdict.points > 0) onPoint(verdict.points)
    else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }

  /* What Pip says, and how he stands */
  let line = t('tide.pipStart', { target })
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'exact' || shownOutcome.kind === 'near') {
      pose = 'cheer'
      line =
        streak >= 2
          ? t('tide.pipStreak', { n: streak })
          : shownOutcome.kind === 'exact'
            ? t('tide.pipExact', { target })
            : t('tide.pipNear', { off: shownOutcome.off })
    } else {
      pose = shownOutcome.kind === 'far' ? 'stand' : 'think'
      line = shownOutcome.kind === 'far' ? t('tide.pipFar') : t('tide.pipTime')
    }
  }

  // What the sea shows: the build in progress, or at the reveal the build that counted
  const claimSteps = shownOutcome && shownOutcome.kind !== 'none' ? shownOutcome.steps : build.steps
  const settled = useMemo(() => settle(numbers, claimSteps, o.ops), [claimSteps, numbers, o.ops])
  const hidden = paused && phase === 'play'

  let resultText = ''
  if (shownOutcome) {
    const you = t('play.you')
    if (shownOutcome.kind === 'exact') resultText = t('tide.exact', { name: you, n: shownOutcome.points })
    else if (shownOutcome.kind === 'near') resultText = t('tide.near', { name: you, value: shownOutcome.value, off: shownOutcome.off, n: shownOutcome.points })
    else if (shownOutcome.kind === 'far') resultText = t('tide.far', { value: shownOutcome.value, off: shownOutcome.off })
    else resultText = t('tide.noAnswer')
  }

  return (
    <div className="ice-board tide-board" data-phase={phase}>
      <div className="ice-stage">
        <div className="tide-stage" data-hidden={hidden || undefined}>
          {phase === 'play' && !hidden ? (
            <TideSea target={target} build={build} live />
          ) : (
            <TideSea target={target} build={null} tiles={hidden ? [] : settled.tiles} how={settled.how} live={false} lit={shownOutcome && shownOutcome.kind !== 'none' ? shownOutcome.tile : null} />
          )}
          {hidden && <p className="tide-hidden">{t('tide.hidden')}</p>}
        </div>
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel tide-panel">
        {phase === 'play' && (
          <div className="tide-panel-play">
            <BuildBar build={build} ops={o.ops} target={target} all={o.all} onAnswer={answer} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="tide-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shownOutcome.kind === 'exact' || shownOutcome.kind === 'near' ? 'right' : 'miss'} role="status">
                {resultText}
                {(shownOutcome.kind === 'exact' || shownOutcome.kind === 'near') && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
            <div className="tide-ways">
              {shownOutcome.kind !== 'none' && (
                <Working title={t('tide.yourWay')} numbers={numbers} steps={o.all ? shownOutcome.steps : trim(numbers.length, shownOutcome.steps, shownOutcome.tile)} />
              )}
              {shownOutcome.kind !== 'exact' && <Working title={t('tide.oneWay', { target })} numbers={numbers} steps={solution} tone="way" />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
