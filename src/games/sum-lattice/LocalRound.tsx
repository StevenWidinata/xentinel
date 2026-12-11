import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { makePuzzle, pointsFor, readLatticeOptions, rowCells, colCells, type Grid, type LineState } from './logic'
import { FillBar, LatticeSea, SmallGrid } from './Board'
import { useFill } from './fill'

type Outcome = { kind: 'solved'; grid: Grid; points: number } | { kind: 'time'; grid: Grid }

/** A line that just went wrong, for Pip to point at */
interface Slip {
  side: 'row' | 'col'
  n: number
  sum: number
  total: number
  id: number
}

/**
 * One round of Sum Lattice on this phone: fill the grid in against the clock; it counts
 * the moment every total is hit. Running out of time is a miss. Any grid that hits every
 * total counts.
 */
export function LatticeRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readLatticeOptions(options), [options])
  const [seed] = useState(newSeed)
  const puzzle = useMemo(() => makePuzzle(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const fill = useFill(puzzle)
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [slip, setSlip] = useState<Slip | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const answering = !outcome
  const timeUp = answering && left === 0
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time', grid: fill.grid } : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // A round that runs out scores nothing, once
  const scored = useRef(false)
  useEffect(() => {
    if (outcome || !timeUp || scored.current) return
    scored.current = true
    setOutcome({ kind: 'time', grid: fill.grid })
    onWrong()
    play('wrong')
    // fill.grid is read as the round ended on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp, outcome])

  // Solved the moment every total is hit
  const solved = fill.check.solved
  useEffect(() => {
    if (!solved || outcome || scored.current) return
    scored.current = true
    const points = pointsFor(true)
    setOutcome({ kind: 'solved', grid: fill.grid, points })
    onPoint(points)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solved])

  // Pip points at a line the moment it goes past its total or fills up off it
  const lines = useMemo(() => [...fill.check.rows, ...fill.check.cols], [fill.check])
  const before = useRef<LineState[]>(lines)
  useEffect(() => {
    const was = before.current
    before.current = lines
    const i = lines.findIndex((s, k) => (s === 'off' || s === 'over') && was[k] !== s)
    if (i < 0) return
    const side = i < 3 ? 'row' : 'col'
    const n = i % 3
    const cells = side === 'row' ? rowCells(n) : colCells(n)
    const sum = cells.reduce((s, c) => s + fill.grid[c], 0)
    const total = side === 'row' ? puzzle.rows[n] : puzzle.cols[n]
    setSlip((x) => ({ side, n: n + 1, sum, total, id: (x?.id ?? 0) + 1 }))
  }, [lines, fill.grid, puzzle])

  // The round clock
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // The digit or tap that solves it must not also press the next-round button it lands on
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

  const given = Object.keys(puzzle.givens).length

  /* What Pip says, and how he stands */
  let line = given ? t('lattice.pipStartGiven', { n: 9 - given }) : t('lattice.pipStart')
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (slip) {
      line = t('lattice.pipSlip', { line: t(slip.side === 'row' ? 'lattice.row' : 'lattice.col', { n: slip.n }), sum: slip.sum, total: slip.total })
      lineKey = `slip-${slip.id}`
      pose = 'stand'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'solved') {
      pose = 'cheer'
      line = streak >= 2 ? t('lattice.pipStreak', { n: streak }) : t('lattice.pipSolved')
    } else {
      line = t('lattice.pipTime')
    }
  }

  const hidden = paused && phase === 'play'
  // What the sea shows: the grid being filled in, or the grid that counted
  const shownGrid = shownOutcome?.grid
  const liveFill = phase === 'play' && !hidden ? fill : null

  const resultText = shownOutcome?.kind === 'solved' ? t('lattice.solved', { name: t('play.you'), n: shownOutcome.points }) : t('lattice.timeUp')

  // The grid the totals were read from, shown when the round wasn't solved, or was solved another way
  const theirs = shownOutcome?.kind === 'solved' ? shownOutcome.grid.join('') : null
  const showWay = shownOutcome && theirs !== puzzle.solution.join('')

  return (
    <div className="ice-board lat-board" data-phase={phase}>
      <div className="ice-stage">
        <LatticeSea puzzle={puzzle} fill={liveFill} grid={shownGrid} hidden={hidden} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel lat-panel">
        {phase === 'play' && (
          <div className="lat-panel-play">
            <FillBar fill={fill} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="lat-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shownOutcome.kind === 'solved' ? 'right' : 'miss'} role="status">
                {resultText}
                {shownOutcome.kind === 'solved' && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
            {showWay && (
              <div className="lat-ways">
                <SmallGrid title={shownOutcome.kind === 'solved' ? t('lattice.otherWay') : t('lattice.oneWay')} grid={puzzle.solution} givens={puzzle.givens} tone="way" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
