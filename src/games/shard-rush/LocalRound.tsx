import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { ShardBar, ShardSea } from './Board'
import { useShards } from './hooks'
import { SHARDS, framePoints, isFull, makeDeal, newSeed, readShardOptions } from './logic'

/**
 * One round of Shard Rush, solo: turn the six shards and slide them into the frame. The
 * round ends the moment it is full; when the clock runs out first, one way to fill it shows.
 */
export function ShardRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readShardOptions(options), [options])
  const [seed] = useState(newSeed)
  const deal = useMemo(() => makeDeal(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [left, setLeft] = useState(roundMs)
  const [ended, setEnded] = useState(false)
  const shards = useShards(deal, !paused && left > 0 && !ended)
  const nextRef = useRef<HTMLButtonElement>(null)

  const full = isFull(deal, shards.places)
  const phase = full || left === 0 ? 'reveal' : 'fill'
  if (phase === 'reveal' && !ended) setEnded(true)
  const ms = roundMs - left
  const points = framePoints(full, ms, roundMs)

  // The clock, which a pause stops
  useEffect(() => {
    if (phase !== 'fill' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // Scored once, as the round ends
  const scored = useRef(false)
  useEffect(() => {
    if (phase !== 'reveal' || scored.current) return
    scored.current = true
    if (full) onPoint(points)
    else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }, [phase, full, points, onPoint, onWrong])

  // The tap or key that finishes must not also press the next-round button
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

  const seconds = (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })
  const n = shards.places.filter(Boolean).length

  /* What Pip says, and how he stands */
  let line = t('shards.pipStart')
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (phase === 'reveal' && full) {
    pose = 'cheer'
    lineKey = 'full'
    line = streak >= 2 ? t('shards.pipStreak', { n: streak }) : t('shards.pipFull')
  } else if (phase === 'reveal') {
    lineKey = 'time'
    line = t('shards.pipTime')
  } else if (n === SHARDS - 1) {
    lineKey = 'last'
    line = t('shards.pipLast')
    pose = 'stand'
  }

  const hidden = paused && phase !== 'reveal'

  return (
    <div className="ice-board sr-board" data-phase={phase}>
      <div className="ice-stage">
        <ShardSea deal={deal} shards={shards} live={phase === 'fill' && !paused} full={full} shown={phase === 'reveal' && !full ? deal.solution : undefined} caption={t('shards.oneWay')} hidden={hidden} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel sr-panel">
        {phase === 'fill' && !hidden && <ShardBar shards={shards} clock={<AnswerClock left={left} total={roundMs} />} />}

        {phase === 'reveal' && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={full ? 'right' : 'miss'} role="status">
              {full ? t('shards.full', { s: seconds, p: points }) : t('shards.timeUp', { n })}
              {full && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
