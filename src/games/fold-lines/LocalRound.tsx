import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { POINTS, STUDY_MS, isRight, makeRound, netStays, readFoldOptions } from './logic'
import { AskPicture, Choices, FoldSea, FoldUp, NetView, askMarks, marksFor, useAnswerText, useAsk } from './Board'

/** How long the net takes to fold away */
export const FOLD_MS = 700

type Outcome = { kind: 'right'; choice: string } | { kind: 'wrong'; choice: string } | { kind: 'time' }

/**
 * One round of Fold Lines on this phone. The net is up for the depth's study time, folds
 * away, and one question follows: pick an answer before the clock runs out. At Shallow
 * the question comes at once and the net stays up beside it. A right answer scores 10,
 * and the reveal folds the net up into its cube
 */
export function FoldRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const ask = useAsk()
  const answerText = useAnswerText()
  const o = useMemo(() => readFoldOptions(options), [options])
  const [seed, setSeed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { cube, question: q } = round
  const answerMs = o.time * 1000
  const studyMs = STUDY_MS[depth]

  const stays = netStays(depth)
  const [stage, setStage] = useState<'study' | 'fold' | 'ask'>(stays ? 'ask' : 'study')
  const [studyLeft, setStudyLeft] = useState(studyMs)
  const [left, setLeft] = useState(answerMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // Pausing while the net is up would let someone study it for as long as they like, so the round is dealt again
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'study') {
      setSeed(newSeed())
      setStudyLeft(studyMs)
    }
  }

  const asking = stage === 'ask' && !outcome
  const timeUp = asking && left === 0
  const shown: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase = shown ? 'reveal' : stage

  // The study clock, then the fold
  useEffect(() => {
    if (stage !== 'study' || paused) return
    const id = window.setInterval(() => setStudyLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [stage, paused, seed])
  useEffect(() => {
    if (stage === 'study' && studyLeft === 0) setStage('fold')
  }, [stage, studyLeft])
  useEffect(() => {
    if (stage !== 'fold' || paused) return
    const id = window.setTimeout(() => {
      setStage('ask')
      play('go')
    }, FOLD_MS)
    return () => window.clearTimeout(id)
  }, [stage, paused])

  // The clock to answer
  useEffect(() => {
    if (phase !== 'ask' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // A round that runs out counts as a miss, once
  const counted = useRef(false)
  useEffect(() => {
    if (!timeUp || counted.current) return
    counted.current = true
    play('wrong')
    onWrong()
  }, [timeUp, onWrong])

  const pick = (choice: string) => {
    if (!asking || counted.current) return
    counted.current = true
    if (isRight(q, choice)) {
      onPoint(POINTS)
      setOutcome({ kind: 'right', choice })
      return
    }
    onWrong()
    play('wrong')
    buzzDevice(80)
    setOutcome({ kind: 'wrong', choice })
  }

  // The click that answers must not also press the next-round button it lands on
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
  let line = t('fold.pipStudy')
  let lineKey = `study-${seed}`
  let pose: PipPose = 'think'
  const answer = answerText(q)
  if (phase === 'fold') {
    line = t('fold.pipFold')
    lineKey = 'fold'
  } else if (phase === 'ask') {
    pose = 'stand'
    line = stays ? t('fold.pipAskNet') : t('fold.pipAsk')
    lineKey = 'ask'
  } else if (phase === 'reveal' && shown) {
    lineKey = `reveal-${shown.kind}`
    if (shown.kind === 'right') {
      pose = 'cheer'
      line = streak >= 2 ? t('fold.pipStreak', { n: streak }) : t('fold.pipRightSolo')
    } else {
      line = shown.kind === 'wrong' ? t('fold.pipWrong', { answer }) : t('fold.pipTime', { answer })
    }
  }

  const picked = shown && shown.kind !== 'time' ? shown.choice : null
  const hidden = paused && phase !== 'reveal'
  const secs = Math.ceil(studyLeft / 1000)

  return (
    <div className="ice-board fl-board" data-phase={phase}>
      <div className="ice-stage">
        <FoldSea
          phase={phase}
          skyLabel={phase === 'study' || phase === 'fold' ? t('fold.foldsIn') : t('fold.question')}
          sky={phase === 'study' || phase === 'fold' ? t('fold.seconds', { n: phase === 'fold' ? 0 : secs }) : hidden ? '' : ask(q)}
        >
          {hidden ? (
            <p className="fl-water-note">{t(phase === 'study' ? 'fold.hidden' : 'fold.hiddenAsk')}</p>
          ) : phase === 'study' || phase === 'fold' ? (
            <div key={seed} className="fl-net-wrap" data-folding={phase === 'fold' || undefined}>
              <NetView cells={cube.cells} symbols={cube.symbols} />
            </div>
          ) : phase === 'ask' ? (
            stays ? (
              <div className="fl-with-net">
                <div className="fl-net-wrap">
                  <NetView cells={cube.cells} symbols={cube.symbols} marks={askMarks(q)} />
                </div>
                {q.kind === 'top' && <AskPicture q={q} />}
              </div>
            ) : (
              <AskPicture q={q} />
            )
          ) : (
            <FoldUp cells={cube.cells} symbols={cube.symbols} marks={marksFor(q)} />
          )}
        </FoldSea>
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel fl-panel">
        {(phase === 'study' || phase === 'fold') && <p className="ice-status">{t('fold.watch')}</p>}

        {phase === 'ask' && !hidden && (
          <div className="fl-ask">
            <Choices q={q} label={t('fold.answers')} enabled onPick={pick} focus />
            <div className="fl-ask-bar">
              <p className="ice-status" role="status">
                {t('fold.pickOne')}
              </p>
              <AnswerClock left={left} total={answerMs} />
            </div>
          </div>
        )}

        {phase === 'reveal' && shown && (
          <div className="fl-ask">
            <Choices q={q} label={t('fold.answers')} enabled={false} onPick={() => {}} revealed picked={picked} />
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shown.kind === 'right' ? 'right' : 'miss'} role="status">
                {shown.kind === 'right' ? t('fold.gained', { name: t('play.you'), n: POINTS }) : shown.kind === 'wrong' ? t('fold.wrong', { answer }) : t('fold.timeUp', { answer })}
                {shown.kind === 'right' && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
