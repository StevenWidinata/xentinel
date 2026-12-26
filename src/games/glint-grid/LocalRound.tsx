import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import type { LocalRoundProps } from '../types'
import { QUESTION_MS, QUESTION_POINTS, answerType, checkPlacement, makeRound, newSeed, readGlintOptions, type PlaceCheck } from './logic'
import { AnswerList, AskPanel, GlintGrid, PlacePanel } from './Board'
import { useGridInView, usePlacing } from './hooks'

type Outcome = { check: PlaceCheck; right: number; points: number }

/**
 * One round of Glint Grid, solo: the gems show for the depth's time, then vanish. Put each
 * back in its square and give it its number, then answer quick questions about where the
 * gems really were. Only then does the real layout come back.
 */
export function GlintRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readGlintOptions(options), [options])
  const [seed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o.questions), [depth, seed, o.questions])
  const placeMs = o.time * 1000
  const [looked, setLooked] = useState(0)
  const [placeLeft, setPlaceLeft] = useState(placeMs)
  const [placingDone, setPlacingDone] = useState(false)
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [qLeft, setQLeft] = useState(QUESTION_MS)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const qi = answers.length
  // Placing ends with Done, or by itself when its clock runs out
  const phase = outcome ? 'reveal' : looked < round.lookMs ? 'look' : !placingDone && placeLeft > 0 ? 'place' : 'ask'
  const q = phase === 'ask' ? round.questions[qi] : null
  const placing = usePlacing(round, phase === 'place' && !paused)
  const { placed } = placing

  // The look clock only runs while the game does, so a pause never costs a moment of looking
  useEffect(() => {
    if (phase !== 'look' || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const step = now - last
      last = now
      setLooked((v) => v + step)
    }, 40)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // The placing clock, then each question's clock
  useEffect(() => {
    if ((phase !== 'place' && phase !== 'ask') || paused) return
    const id = window.setInterval(() => {
      if (phase === 'place') setPlaceLeft((v) => Math.max(0, v - 100))
      else setQLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  useEffect(() => {
    if (phase === 'place' || phase === 'ask') play('tap')
  }, [phase, qi])

  const boardRef = useRef<HTMLDivElement>(null)
  useGridInView(boardRef, phase === 'ask')

  /* ---------- Placing ---------- */

  const finishPlacing = () => {
    if (placingDone) return
    setPlacingDone(true)
    placing.letGo()
  }

  /* ---------- Questions ---------- */

  const ended = useRef(false)
  const answer = (a: number | null) => {
    if (phase !== 'ask' || ended.current) return
    const all = [...answers, a]
    setAnswers(all)
    setQLeft(QUESTION_MS)
    if (all.length < round.questions.length) return
    ended.current = true
    const c = checkPlacement(round, placed)
    const right = round.questions.filter((x, i) => all[i] === x.answer).length
    const points = c.points + right * QUESTION_POINTS
    setOutcome({ check: c, right, points })
    if (points > 0) {
      onPoint(points)
      if (c.squares === round.gems.length && c.numbers === round.gems.length && right === round.questions.length) play('correct')
    } else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }
  useEffect(() => {
    if (phase === 'ask' && qLeft === 0) answer(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qLeft, phase])

  // The answer that finishes must not also press the next-round button it lands on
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

  const n = round.gems.length
  const nq = round.questions.length

  /* What Pip says, and how he stands */
  let line = t('glint.pipLook', { n, s: (round.lookMs / 1000).toLocaleString() })
  let lineKey = 'look'
  let pose: PipPose = 'think'
  if (outcome) {
    const c = outcome.check
    const all = c.squares === n && c.numbers === n && outcome.right === nq
    pose = all || outcome.points * 2 >= n * 3 + nq * QUESTION_POINTS ? 'cheer' : outcome.points > 0 ? 'stand' : 'think'
    lineKey = all ? 'all' : outcome.points > 0 ? 'some' : 'none'
    line = all ? (streak >= 2 ? t('glint.pipStreak', { n: streak }) : t('glint.pipAll')) : outcome.points > 0 ? t('glint.pipSome', { s: c.squares, n, q: outcome.right, nq }) : t('glint.pipNone')
  } else if (phase === 'place') {
    lineKey = 'place'
    line = t('glint.pipPlace')
    pose = 'stand'
  } else if (phase === 'ask') {
    lineKey = 'ask'
    line = t('glint.pipAsk')
    pose = 'think'
  }

  const hidden = paused && phase !== 'reveal'
  const view =
    phase === 'look'
      ? ({ kind: 'look', round } as const)
      : phase === 'place'
        ? ({ kind: 'place', round, placed, selected: placing.selected, onCell: placing.onCell } as const)
        : phase === 'ask'
          ? ({ kind: 'ask', round, onCell: q && answerType(q) === 'cell' ? (c: number) => answer(c) : undefined } as const)
          : ({ kind: 'reveal', round, placed, check: outcome!.check } as const)

  return (
    <div ref={boardRef} className="ice-board gg-board" data-phase={phase}>
      <div className="ice-stage">
        <GlintGrid view={view} hidden={hidden} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel gg-panel">
        {phase === 'look' && <p className="ice-status">{t('glint.watch', { n })}</p>}

        {phase === 'place' && !hidden && <PlacePanel round={round} placing={placing} left={placeLeft} total={placeMs} onDone={finishPlacing} />}

        {phase === 'ask' && q && !hidden && <AskPanel key={qi} round={round} q={q} k={qi} left={qLeft} onAnswer={answer} />}

        {phase === 'reveal' && outcome && (
          <div className="gg-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={outcome.points > 0 ? 'right' : 'miss'} role="status">
                {t('glint.tally', { s: outcome.check.squares, nums: outcome.check.numbers, n, q: outcome.right, nq, p: outcome.points })}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
            <AnswerList round={round} answers={answers} />
          </div>
        )}
      </div>
    </div>
  )
}
