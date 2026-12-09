import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { PACE, cardAt, emptyRebuild, inPlace, lift, makeDeal, place, pointsFor, readCurrentOptions, type Card, type Rebuild } from './logic'
import { CurrentSea, Tray } from './Board'

type Outcome = { rebuild: Rebuild; right: number; points: number; timeUp: boolean }

/**
 * One round of Card Current, solo: the deck turns over a card at a time, every card at
 * the depth's pace, then sinks. Rebuild the run from the tray against the clock; every
 * card in its right place scores, and running out of time counts whatever was placed.
 * Card Current has no shared-device mode, so this is only ever played solo
 */
export function CurrentRound({ depth, options, streaks, last, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readCurrentOptions(options), [options])
  const [seed] = useState(newSeed)
  const deal = useMemo(() => makeDeal(depth, seed), [depth, seed])
  const n = deal.order.length
  const roundMs = o.time * 1000
  const [studied, setStudied] = useState(0)
  const [rebuild, setRebuild] = useState<Rebuild>(() => emptyRebuild(deal))
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)

  const index = cardAt(depth, studied)
  const phase = outcome ? 'reveal' : index !== null ? 'study' : 'rebuild'

  // Nobody buzzes here
  useEffect(() => {
    onBuzzOpen(false)
  }, [onBuzzOpen])

  // The study clock: it only runs while the game does, so a pause never costs a card
  useEffect(() => {
    if (phase !== 'study' || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      // The step is worked out here, not inside the update, which may run after last has moved on
      const now = performance.now()
      const step = now - last
      last = now
      setStudied((v) => v + step)
    }, 50)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // A soft tick as each card turns
  useEffect(() => {
    if (phase === 'study' && index !== null && index > 0 && !paused) play('tap')
    // only a new card makes the sound
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  // The rebuild clock
  useEffect(() => {
    if (phase !== 'rebuild' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const ended = useRef(false)
  const finish = (r: Rebuild, timeUp: boolean) => {
    if (ended.current) return
    ended.current = true
    const right = inPlace(deal, r)
    const points = pointsFor(deal, r)
    setOutcome({ rebuild: r, right, points, timeUp })
    if (points > 0) onPoint('you', points)
    else {
      onWrong('you')
      play('wrong')
      buzzDevice(80)
    }
  }

  // Time up counts whatever is placed
  useEffect(() => {
    if (phase === 'rebuild' && left === 0) finish(rebuild, true)
    // finish reads the rebuild as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, phase])

  const pick = (card: Card) => {
    if (phase !== 'rebuild') return
    const at = rebuild.indexOf(card)
    const next = at >= 0 ? lift(rebuild, at) : place(rebuild, card)
    setRebuild(next)
    play('tap')
    // With the last card down, the way on is the Done button
    if (at < 0 && !next.includes(null)) window.setTimeout(() => doneRef.current?.focus({ preventScroll: true }), 0)
  }
  const full = !rebuild.includes(null)

  // The Enter that finishes must not also press the next-round button it lands on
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
  let line = t('current.pipStudy', { n, s: (PACE[depth] / 1000).toLocaleString() })
  let lineKey = 'study'
  let pose: PipPose = 'think'
  if (outcome) {
    const run = streaks.you ?? 0
    if (outcome.right === n) {
      pose = 'cheer'
      lineKey = 'all'
      line = run >= 2 ? t('current.pipStreak', { n: run }) : t('current.pipAll')
    } else if (outcome.right > 0) {
      pose = outcome.right * 2 >= n ? 'cheer' : 'stand'
      lineKey = 'some'
      line = t('current.pipSome', { k: outcome.right, n })
    } else {
      lineKey = 'none'
      line = outcome.timeUp && outcome.rebuild.every((c) => c === null) ? t('current.pipTime') : t('current.pipNone')
    }
  } else if (phase === 'rebuild') {
    lineKey = 'rebuild'
    line = t('current.pipRebuild')
    pose = 'stand'
  }

  const hidden = paused && phase !== 'reveal'

  let resultText = ''
  if (outcome) {
    if (outcome.right === n) resultText = t('current.all', { n: outcome.points })
    else if (outcome.right > 0) resultText = t('current.some', { k: outcome.right, total: n, n: outcome.points })
    else resultText = outcome.timeUp ? t('current.timeUp') : t('current.none')
  }

  return (
    <div className="ice-board cc-board" data-phase={phase}>
      <div className="ice-stage">
        <CurrentSea
          deal={deal}
          hidden={hidden}
          view={
            phase === 'study'
              ? { kind: 'study', index: index ?? n - 1 }
              : phase === 'rebuild'
                ? { kind: 'rebuild', rebuild, onLift: (slot) => setRebuild((r) => lift(r, slot)) }
                : { kind: 'reveal', rebuild: outcome!.rebuild }
          }
        />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel cc-panel">
        {phase === 'study' && <p className="ice-status">{t('current.watch')}</p>}

        {phase === 'rebuild' && !hidden && (
          <div className="cc-rebuild">
            <Tray deal={deal} rebuild={rebuild} onPick={pick} />
            <div className="cc-rebuild-bar">
              <p className="cc-hint">{full ? t('current.hintFull') : t('current.hint')}</p>
              <div className="cc-rebuild-end">
                <button ref={doneRef} type="button" className="btn btn-primary" disabled={!full} onClick={() => finish(rebuild, false)}>
                  {t('current.done')}
                </button>
                <AnswerClock left={left} total={roundMs} />
              </div>
            </div>
          </div>
        )}

        {phase === 'reveal' && outcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={outcome.points > 0 ? 'right' : 'miss'} role="status">
              {resultText}
              {outcome.right === n && (streaks.you ?? 0) >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streaks.you })}</span>}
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
