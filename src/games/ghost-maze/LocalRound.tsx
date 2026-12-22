import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { MazeSea, MovePad } from './Board'
import { useWalking } from './hooks'
import { distances, makeMaze, mazePoints, newSeed, readMazeOptions } from './logic'

/**
 * One round of Ghost Maze, solo: walk the dark maze a square at a time until the exit or
 * the end of the clock, then see the walls that were there.
 */
export function MazeRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readMazeOptions(options), [options])
  const [seed] = useState(newSeed)
  const maze = useMemo(() => makeMaze(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const [left, setLeft] = useState(roundMs)
  const { walked, lit, go } = useWalking(maze, !paused && left > 0)
  const nextRef = useRef<HTMLButtonElement>(null)

  const { reached, bumps } = walked
  const phase = reached || left === 0 ? 'reveal' : 'walk'
  const points = mazePoints(reached, bumps)

  // The clock, which a pause stops
  useEffect(() => {
    if (phase !== 'walk' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // Scored once, as the round ends
  const ended = useRef(false)
  useEffect(() => {
    if (phase !== 'reveal' || ended.current) return
    ended.current = true
    if (reached) onPoint(points)
    else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }, [phase, reached, points, onPoint, onWrong])

  // The key or tap that finishes must not also press the next-round button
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

  const seconds = ((roundMs - left) / 1000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })
  const bumpText = bumps === 0 ? t('maze.bumpsNone') : bumps === 1 ? t('maze.bumpsOne') : t('maze.bumps', { n: bumps })
  const away = distances(maze, maze.exit)[walked.at]

  /* What Pip says, and how he stands */
  let line = t('maze.pipStart')
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (phase === 'reveal' && reached) {
    pose = 'cheer'
    lineKey = 'out'
    line = streak >= 2 ? t('maze.pipStreak', { n: streak }) : bumps === 0 ? t('maze.pipClean') : t('maze.pipOut')
  } else if (phase === 'reveal') {
    lineKey = 'time'
    line = t('maze.pipTime')
  } else if (lit.length) {
    lineKey = 'bump'
    line = t('maze.pipBump')
  } else if (walked.steps > 0) {
    lineKey = 'walk'
    line = t('maze.pipWalk')
    pose = 'stand'
  }

  const hidden = paused && phase !== 'reveal'
  const hit = lit.at(-1)

  return (
    <div className="ice-board gm-board" data-phase={phase}>
      <div className="ice-stage">
        <MazeSea maze={maze} walked={walked} lit={lit} revealed={phase === 'reveal'} hidden={hidden} onMove={phase === 'walk' ? go : undefined} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel gm-panel">
        {phase === 'walk' && !hidden && (
          <div className="gm-bar">
            <div className="gm-tally">
              <p className="gm-bumps">{bumpText}</p>
              <p className="gm-worth">{t('maze.worth', { p: mazePoints(true, bumps) })}</p>
              <p className="visually-hidden" aria-live="polite">
                {hit ? t(`maze.wall.${hit.dir}`) : walked.steps ? t('maze.square', { r: Math.floor(walked.at / maze.size) + 1, c: (walked.at % maze.size) + 1 }) : ''}
              </p>
            </div>
            <MovePad onMove={go} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'reveal' && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={reached ? 'right' : 'miss'} role="status">
              {reached ? t('maze.out', { s: seconds, bumps: bumpText.toLocaleLowerCase(), p: points }) : t(away === 1 ? 'maze.timeUpOne' : 'maze.timeUp', { n: away })}
              {reached && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
