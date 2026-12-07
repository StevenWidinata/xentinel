import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { FILL_MS, makePuzzle, pointsFor, readLatticeOptions, rowCells, colCells, type Grid, type LineState } from './logic'
import { FillBar, LatticeSea, SmallGrid } from './Board'
import { useFill } from './fill'

type Outcome = { kind: 'solved'; who: string; grid: Grid; points: number } | { kind: 'time'; grid: Grid } | { kind: 'nobody' }

/** A line that just went wrong, for Pip to point at */
interface Slip {
  /** Whoever was filling in, so a new buzz starts with nothing to point at */
  who: string
  side: 'row' | 'col'
  n: number
  sum: number
  total: number
  id: number
}

/**
 * One round of Sum Lattice on this device. Solo: fill the grid in against the clock;
 * it counts the moment every total is hit. One device: everyone works it out on the
 * grid as dealt, the first to buzz fills it in, from the start, in 45 seconds. A solved
 * grid wins the round; running out of time or passing is a miss, and the others can
 * still buzz. Any grid that hits every total counts.
 */
export function LatticeRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readLatticeOptions(options), [options])
  const [seed] = useState(newSeed)
  const puzzle = useMemo(() => makePuzzle(depth, seed), [depth, seed])
  const roundMs = o.time * 1000
  const fill = useFill(puzzle)
  const [left, setLeft] = useState(roundMs)
  // The fill clock belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [fillClock, setFillClock] = useState<{ who: string | null; left: number }>({ who: null, left: FILL_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [slip, setSlip] = useState<Slip | null>(null)
  const [missed, setMissed] = useState(0)
  const nextRef = useRef<HTMLButtonElement>(null)
  const device = mode === 'device'

  const answering = !outcome
  const filling = device && answering && !!buzzed
  const fillLeft = fillClock.who === buzzed ? fillClock.left : FILL_MS
  const timeUp = answering && !filling && left === 0
  const nobody = device && answering && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const ended = timeUp || nobody
  const shownOutcome: Outcome | null = outcome ?? (ended ? (device ? { kind: 'nobody' } : { kind: 'time', grid: fill.grid }) : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // A round that runs out scores nothing, once. The outcome is kept, because the match
  // clears the lockouts that ended a shared-device round, which would open it again
  const scored = useRef(false)
  useEffect(() => {
    if (outcome || !ended || scored.current) return
    scored.current = true
    setOutcome(device ? { kind: 'nobody' } : { kind: 'time', grid: fill.grid })
    if (!device) onWrong('you')
    play('wrong')
    // fill.grid is read as the round ended on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, outcome])

  // Solved the moment every total is hit
  const solved = fill.check.solved
  useEffect(() => {
    if (!solved || outcome || scored.current || (device && !buzzed)) return
    scored.current = true
    const who = device ? buzzed! : 'you'
    const points = pointsFor(true)
    setOutcome({ kind: 'solved', who, grid: fill.grid, points })
    onPoint(who, points)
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
    setSlip((x) => ({ who: buzzed ?? 'you', side, n: n + 1, sum, total, id: (x?.id ?? 0) + 1 }))
    // buzzed only names who made the slip
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, fill.grid, puzzle])

  // Buzzers are open the whole round, for whoever is not out of it
  const open = device && phase === 'play' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // Every buzz fills in from the grid as dealt
  const { reset } = fill
  useEffect(() => {
    if (device) reset()
  }, [buzzed, device, reset])

  // The round clock; it waits while someone who buzzed is filling in
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => {
      if (filling) setFillClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : FILL_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, filling, buzzed])

  const miss = (who: string) => {
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    setMissed((n) => n + 1)
  }

  // Whoever buzzed and runs out of time to fill in counts as a miss
  const fillLeftRef = useRef(fillLeft)
  useEffect(() => {
    fillLeftRef.current = fillLeft
  })
  useEffect(() => {
    if (!filling || paused || !buzzed) return
    const id = window.setTimeout(() => miss(buzzed), fillLeftRef.current)
    return () => window.clearTimeout(id)
    // miss only reports the player
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filling, paused, buzzed])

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

  const name = (id: string) => (id === 'you' ? t('play.you') : (players.find((p) => p.id === id)?.name ?? ''))
  const given = Object.keys(puzzle.givens).length
  const slipNow = slip && slip.who === (device ? buzzed : 'you') ? slip : null

  /* What Pip says, and how he stands */
  let line = given ? t('lattice.pipStartGiven', { n: 9 - given }) : t('lattice.pipStart')
  let lineKey = 'start'
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (filling && slipNow) {
      line = t('lattice.pipSlip', { line: t(slipNow.side === 'row' ? 'lattice.row' : 'lattice.col', { n: slipNow.n }), sum: slipNow.sum, total: slipNow.total })
      lineKey = `slip-${slipNow.id}`
      pose = 'stand'
    } else if (filling) {
      line = t('lattice.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
      pose = 'stand'
    } else if (device && missed > 0) {
      line = t('lattice.pipMiss')
      lineKey = `miss-${missed}`
      pose = 'stand'
    } else if (device) {
      line = t('lattice.pipBuzz')
      lineKey = 'buzz'
    } else if (slipNow) {
      line = t('lattice.pipSlip', { line: t(slipNow.side === 'row' ? 'lattice.row' : 'lattice.col', { n: slipNow.n }), sum: slipNow.sum, total: slipNow.total })
      lineKey = `slip-${slipNow.id}`
      pose = 'stand'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'solved') {
      pose = 'cheer'
      const run = streaks[shownOutcome.who] ?? 0
      const who = name(shownOutcome.who)
      line =
        run >= 2
          ? device
            ? t('lattice.pipStreakDevice', { name: who, n: run })
            : t('lattice.pipStreak', { n: run })
          : device
            ? t('lattice.pipSolvedDevice', { name: who })
            : t('lattice.pipSolved')
    } else {
      line = shownOutcome.kind === 'nobody' ? t('lattice.pipNobody') : t('lattice.pipTime')
    }
  }

  const hidden = paused && phase === 'play'
  // What the sea shows: the grid being filled in, the grid as dealt while players think, or the grid that counted
  const shownGrid = shownOutcome?.kind === 'solved' || shownOutcome?.kind === 'time' ? shownOutcome.grid : undefined
  const liveFill = phase === 'play' && (filling || !device) && !hidden ? fill : null

  let resultText = ''
  if (shownOutcome?.kind === 'solved') resultText = t('lattice.solved', { name: name(shownOutcome.who), n: shownOutcome.points })
  else if (shownOutcome?.kind === 'time') resultText = t('lattice.timeUp')
  else if (shownOutcome) resultText = t('lattice.nobody')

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
        {phase === 'play' && !device && (
          <div className="lat-panel-play">
            <FillBar fill={fill} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'play' && device && !filling && (
          <div className="ice-answer-wrap">
            <div>
              <p className="ice-status" role="status">
                {missed > 0 ? t('lattice.pipMiss').replace(/\.$/, '') : t('lattice.buzzNow')}
              </p>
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

        {filling && (
          <div className="lat-panel-play">
            <div className="lat-filler">
              <p className="lat-for">{t('lattice.fillFor', { name: name(buzzed!) })}</p>
              <FillBar fill={fill}>
                <button type="button" className="btn btn-secondary lat-tool" onClick={() => miss(buzzed!)}>
                  {t('lattice.pass')}
                </button>
              </FillBar>
            </div>
            <AnswerClock left={fillLeft} total={FILL_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="lat-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shownOutcome.kind === 'solved' ? 'right' : 'miss'} role="status">
                {resultText}
                {shownOutcome.kind === 'solved' && (streaks[shownOutcome.who] ?? 0) >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streaks[shownOutcome.who] })}</span>}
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
