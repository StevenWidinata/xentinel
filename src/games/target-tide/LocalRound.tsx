import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { BUILD_MS, makeRound, pointsFor, readTideOptions, trim, type Step, type Tile } from './logic'
import { BuildBar, TideSea, Working } from './Board'
import { settle, useBuild } from './build'

/** An answer that counts: who, what they made and how */
interface Claim {
  who: string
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
 * One round of Target Tide on this device. Solo: build against the clock and answer;
 * when time runs out, your closest made number counts. One device: everyone works it
 * out, the first to buzz builds it. An exact hit wins the round at once; a claim closer
 * than the best so far stands while the others can still buzz; a claim that isn't closer,
 * or lands more than 10 away, is a miss. The best claim scores when the round ends.
 */
export function TideRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onHold, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readTideOptions(options), [options])
  const [seed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { numbers, target, solution } = round
  const roundMs = o.time * 1000
  const build = useBuild(numbers, o.ops)
  const [left, setLeft] = useState(roundMs)
  // The build clock belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [buildClock, setBuildClock] = useState<{ who: string | null; left: number }>({ who: null, left: BUILD_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [best, setBest] = useState<Claim | null>(null)
  const [notice, setNotice] = useState<{ kind: 'best' | 'worse'; id: number } | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const device = mode === 'device'

  const answering = !outcome
  const building = device && answering && !!buzzed
  const buildLeft = buildClock.who === buzzed ? buildClock.left : BUILD_MS
  const timeUp = answering && !building && left === 0
  const nobody = device && answering && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const ended = timeUp || nobody

  // When the round runs out: solo, the closest number you made; one device, the best claim that stood
  const endOutcome = (): Outcome => {
    if (device) return best ? judge(best, target) : { kind: 'none' }
    const made = build.tiles.filter((x) => x.id >= numbers.length)
    const pool = o.all ? (build.tiles.length === 1 ? made : []) : made
    if (!pool.length) return { kind: 'none' }
    const closest = pool.reduce((a, b) => (Math.abs(b.value - target) < Math.abs(a.value - target) ? b : a))
    return judge({ who: 'you', value: closest.value, off: Math.abs(closest.value - target), steps: build.steps, tile: closest.id }, target)
  }
  const shownOutcome: Outcome | null = outcome ?? (ended ? endOutcome() : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // A round that runs out scores once, whatever it lands on. The outcome is kept, because
  // scoring clears the lockouts that ended a shared-device round, which would open it again
  const scored = useRef(false)
  useEffect(() => {
    if (outcome || !ended || scored.current) return
    scored.current = true
    const end = endOutcome()
    setOutcome(end)
    if (end.kind !== 'none' && end.points > 0) onPoint(end.who, end.points)
    else {
      if (!device) onWrong('you')
      play('wrong')
    }
    // endOutcome reads this render's build and best, which is what the round ended on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, outcome])

  // Buzzers are open the whole round, for whoever is not out of it
  const open = device && phase === 'play' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // Every buzz builds from the dealt numbers again
  const { reset } = build
  useEffect(() => {
    if (device) reset()
    // reset only clears the build's own state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buzzed, device])

  // The round clock; it waits while someone who buzzed is building
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => {
      if (building) setBuildClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : BUILD_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, building, buzzed])

  // Whoever buzzed and runs out of time to build counts as a miss
  const buildLeftRef = useRef(buildLeft)
  useEffect(() => {
    buildLeftRef.current = buildLeft
  })
  useEffect(() => {
    if (!building || paused || !buzzed) return
    const id = window.setTimeout(() => {
      onWrong(buzzed)
      play('wrong')
      setNotice((n) => ({ kind: 'worse', id: (n?.id ?? 0) + 1 }))
    }, buildLeftRef.current)
    return () => window.clearTimeout(id)
  }, [building, paused, buzzed, onWrong])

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
    const who = device ? buzzed! : 'you'
    const claim: Claim = { who, value: tile.value, off: Math.abs(tile.value - target), steps: build.steps, tile: tile.id }
    const verdict = judge(claim, target)
    if (verdict.kind === 'none') return
    if (!device) {
      scored.current = true
      setOutcome(verdict)
      if (verdict.points > 0) onPoint(who, verdict.points)
      else {
        onWrong(who)
        play('wrong')
        buzzDevice(80)
      }
      return
    }
    if (verdict.kind === 'exact') {
      scored.current = true
      setOutcome(verdict)
      onPoint(who, verdict.points)
      return
    }
    if (verdict.points > 0 && (!best || claim.off < best.off)) {
      // A claim that stands: the others can still buzz to beat it
      setBest(claim)
      ;(onHold ?? onWrong)(who)
      play('tap')
      setNotice((n) => ({ kind: 'best', id: (n?.id ?? 0) + 1 }))
      return
    }
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    setNotice((n) => ({ kind: 'worse', id: (n?.id ?? 0) + 1 }))
  }

  const name = (id: string) => (id === 'you' ? t('play.you') : (players.find((p) => p.id === id)?.name ?? ''))

  /* What Pip says, and how he stands */
  let line = t('tide.pipStart', { target })
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (building) {
      line = t('tide.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
      pose = 'stand'
    } else if (notice?.kind === 'best' && best) {
      line = t('tide.pipBest', { name: name(best.who), off: best.off })
      lineKey = `best-${notice.id}`
      pose = 'stand'
    } else if (notice?.kind === 'worse') {
      line = t('tide.pipWorse')
      lineKey = `worse-${notice.id}`
      pose = 'stand'
    } else if (device) {
      line = t('tide.pipBuzz')
      lineKey = 'buzz'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'exact' || shownOutcome.kind === 'near') {
      pose = 'cheer'
      const run = streaks[shownOutcome.who] ?? 0
      const who = name(shownOutcome.who)
      line =
        run >= 2
          ? device
            ? t('tide.pipStreakDevice', { name: who, n: run })
            : t('tide.pipStreak', { n: run })
          : shownOutcome.kind === 'exact'
            ? device
              ? t('tide.pipExactDevice', { name: who, target })
              : t('tide.pipExact', { target })
            : device
              ? t('tide.pipNearDevice', { name: who, off: shownOutcome.off })
              : t('tide.pipNear', { off: shownOutcome.off })
    } else {
      pose = shownOutcome.kind === 'far' ? 'stand' : 'think'
      line = shownOutcome.kind === 'far' ? t('tide.pipFar') : t('tide.pipTime')
    }
  }

  // What the sea shows: the build in progress, or at the reveal the build that counted
  const claimSteps = shownOutcome && shownOutcome.kind !== 'none' ? shownOutcome.steps : device ? null : build.steps
  const settled = useMemo(() => (claimSteps ? settle(numbers, claimSteps, o.ops) : settle(numbers, [], o.ops)), [claimSteps, numbers, o.ops])
  const hidden = paused && phase === 'play'

  let resultText = ''
  if (shownOutcome) {
    if (shownOutcome.kind === 'exact') resultText = t('tide.exact', { name: name(shownOutcome.who), n: shownOutcome.points })
    else if (shownOutcome.kind === 'near') resultText = t('tide.near', { name: name(shownOutcome.who), value: shownOutcome.value, off: shownOutcome.off, n: shownOutcome.points })
    else if (shownOutcome.kind === 'far') resultText = t('tide.far', { value: shownOutcome.value, off: shownOutcome.off })
    else resultText = device ? t('tide.nobody') : t('tide.noAnswer')
  }

  return (
    <div className="ice-board tide-board" data-phase={phase}>
      <div className="ice-stage">
        <div className="tide-stage" data-hidden={hidden || undefined}>
          {phase === 'play' && (building || !device) && !hidden ? (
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
        {phase === 'play' && !device && (
          <div className="tide-panel-play">
            <BuildBar build={build} ops={o.ops} target={target} all={o.all} onAnswer={answer} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'play' && device && !building && (
          <div className="ice-answer-wrap">
            <div>
              <p className="ice-status" role="status">
                {notice?.kind === 'worse' ? t('tide.pipWorse').replace(/\.$/, '') : t('tide.buzzNow')}
              </p>
              {best && <p className="tide-best">{t('tide.best', { name: name(best.who), value: best.value, off: best.off })}</p>}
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
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {building && (
          <div className="tide-panel-play">
            <div className="tide-builder">
              <p className="tide-for">{t('tide.buildFor', { name: name(buzzed!) })}</p>
              <BuildBar key={buzzed} build={build} ops={o.ops} target={target} all={o.all} onAnswer={answer} />
            </div>
            <AnswerClock left={buildLeft} total={BUILD_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="tide-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shownOutcome.kind === 'exact' || shownOutcome.kind === 'near' ? 'right' : 'miss'} role="status">
                {resultText}
                {(shownOutcome.kind === 'exact' || shownOutcome.kind === 'near') && (streaks[shownOutcome.who] ?? 0) >= 2 && (
                  <span className="ice-streak">{t('iceberg.streak', { n: streaks[shownOutcome.who] })}</span>
                )}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
            <div className="tide-ways">
              {shownOutcome.kind !== 'none' && (
                <Working
                  title={device ? t('tide.theirWay', { name: name(shownOutcome.who) }) : t('tide.yourWay')}
                  numbers={numbers}
                  steps={o.all ? shownOutcome.steps : trim(numbers.length, shownOutcome.steps, shownOutcome.tile)}
                />
              )}
              {shownOutcome.kind !== 'exact' && <Working title={t('tide.oneWay', { target })} numbers={numbers} steps={solution} tone="way" />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
