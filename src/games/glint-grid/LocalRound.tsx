import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useReducedMotion } from '../../hooks/usePreferences'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock, AnswerForm } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { QUESTION_MS, QUESTION_POINTS, answerType, checkPlacement, emptyPlacement, makeRound, newSeed, nextOpen, readGlintOptions, type PlaceCheck, type Placed } from './logic'
import { AnswerList, GemChoices, GlintGrid, NumberPad, Tray } from './Board'
import { useGemName, useQuestionText } from './text'

type Outcome = { check: PlaceCheck; right: number; points: number }

/**
 * One round of Glint Grid, solo: the gems show for the depth's time, then vanish. Put each
 * back in its square and give it its number, then answer quick questions about where the
 * gems really were. Only then does the real layout come back.
 */
export function GlintRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const gemName = useGemName()
  const ask = useQuestionText()
  const o = useMemo(() => readGlintOptions(options), [options])
  const [seed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o.questions), [depth, seed, o.questions])
  const placeMs = o.time * 1000
  const [looked, setLooked] = useState(0)
  const [placed, setPlaced] = useState<Placed[]>(() => emptyPlacement(round))
  const [selected, setSelected] = useState<number | null>(0)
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

  // Done may leave the page scrolled down to the panel; a "where" question needs the whole grid
  const reduced = useReducedMotion()
  const boardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (phase !== 'ask') return
    const sea = boardRef.current?.querySelector<HTMLElement>('.gg-sea')
    if (!sea) return
    const top = sea.getBoundingClientRect().top
    if (top < parseFloat(getComputedStyle(sea).scrollMarginTop) || top > window.innerHeight) sea.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    // only as the questions begin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  /* ---------- Placing ---------- */

  const finishPlacing = () => {
    if (placingDone) return
    setPlacingDone(true)
    setSelected(null)
  }
  const pickGem = (i: number) => {
    if (phase !== 'place') return
    setSelected((s) => (s === i ? null : i))
    play('tap')
  }

  const onCell = (c: number) => {
    if (phase !== 'place') return
    const here = placed.findIndex((p) => p.cell === c)
    if (here >= 0) {
      // Tapping the gem in hand lifts it back to the tray; tapping another picks it up
      if (here === selected) setPlaced((ps) => ps.map((p, i) => (i === here ? { ...p, cell: null } : p)))
      else setSelected(here)
      play('tap')
      return
    }
    if (selected === null) return
    const next = placed.map((p, i) => (i === selected ? { ...p, cell: c } : p))
    setPlaced(next)
    if (next[selected].number !== null) setSelected(nextOpen(next, selected))
    play('tap')
  }

  const setNumber = (n: number) => {
    if (phase !== 'place' || selected === null) return
    const next = placed.map((p, i) => (i === selected ? { ...p, number: n } : p))
    setPlaced(next)
    if (next[selected].cell !== null) setSelected(nextOpen(next, selected))
    play('tap')
  }

  // Keys 1 to 9 give the gem in hand its number
  const numberRef = useRef(setNumber)
  useEffect(() => {
    numberRef.current = setNumber
  })
  useEffect(() => {
    if (phase !== 'place') return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault()
        numberRef.current(Number(e.key))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase])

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
  const placedCount = placed.filter((p) => p.cell !== null).length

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
        ? ({ kind: 'place', round, placed, selected, onCell } as const)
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

        {phase === 'place' && !hidden && (
          <div className="gg-place">
            <Tray round={round} placed={placed} selected={selected} onPick={pickGem} />
            {selected !== null ? (
              <div className="gg-hand">
                <p className="gg-hint">{placed[selected].cell === null ? t('glint.hintPlace', { gem: gemName(round.gems[selected]) }) : t('glint.hintNumber', { gem: gemName(round.gems[selected]) })}</p>
                <NumberPad value={placed[selected].number} gem={gemName(round.gems[selected])} onPick={setNumber} />
              </div>
            ) : (
              <p className="gg-hint">{placedCount === n ? t('glint.hintAll') : t('glint.hintPick')}</p>
            )}
            <div className="gg-bar">
              <p className="gg-count">{t('glint.placed', { k: placedCount, n })}</p>
              <div className="gg-bar-end">
                <button type="button" className="btn btn-primary" disabled={!placedCount} onClick={finishPlacing}>
                  {t('glint.done')}
                </button>
                <AnswerClock left={placeLeft} total={placeMs} />
              </div>
            </div>
          </div>
        )}

        {phase === 'ask' && q && !hidden && (
          <div className="gg-ask" key={qi}>
            <div className="gg-ask-head">
              <p className="gg-ask-n">{t('glint.questionOf', { k: qi + 1, n: nq })}</p>
              <AnswerClock left={qLeft} total={QUESTION_MS} />
            </div>
            {answerType(q) === 'number' && <AnswerForm label={ask(round, q)} onAnswer={answer} />}
            {answerType(q) === 'cell' && (
              <p className="gg-ask-q" role="status">
                {ask(round, q)} <span className="gg-hint">{t('glint.hintWhere')}</span>
              </p>
            )}
            {q.kind === 'most' && (
              <>
                <p className="gg-ask-q" role="status">
                  {ask(round, q)}
                </p>
                <GemChoices round={round} q={q} onPick={answer} />
              </>
            )}
          </div>
        )}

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
