import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { QUESTION_MS, isRight, makeFile, makeQuestions, newSeed, nextKind, questionPoints, readDossierOptions, type FileKind } from './logic'
import { AnswerList, Closed, Folder, Sheet, Slip } from './Board'

/** The last two kinds of file dealt on this phone, so a match of three never repeats one */
let recent: FileKind[] = []

/**
 * One file, solo: study it until the clock runs out or it is closed early, then answer
 * six questions about it from memory. The file comes back at the end, marked.
 */
export function DossierRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const studyMs = readDossierOptions(options).study * 1000
  const [seed] = useState(newSeed)
  const [kind] = useState(() => nextKind(seed, recent))
  const file = useMemo(() => makeFile(depth, seed, kind), [depth, seed, kind])
  const questions = useMemo(() => makeQuestions(file, seed), [file, seed])
  const [studyLeft, setStudyLeft] = useState(studyMs)
  const [closed, setClosed] = useState(false)
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [points, setPoints] = useState(0)
  const [left, setLeft] = useState(QUESTION_MS)
  const board = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const n = questions.length
  const k = answers.length
  const phase = k === n ? 'reveal' : closed || studyLeft <= 0 ? 'ask' : 'study'

  useEffect(() => {
    if (recent[recent.length - 1] !== kind) recent = [...recent, kind].slice(-2)
  }, [kind])

  // The study clock, then each question's; neither runs while the game is paused
  useEffect(() => {
    if (phase === 'reveal' || paused) return
    let then = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const step = now - then
      then = now
      const drain = (v: number) => Math.max(0, v - step)
      if (phase === 'study') setStudyLeft(drain)
      else setLeft(drain)
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const answer = (choice: number | null) => {
    if (phase !== 'ask' || paused) return
    const right = isRight(questions[k], choice)
    const sum = points + questionPoints(right, QUESTION_MS - left)
    setAnswers([...answers, choice])
    setPoints(sum)
    setLeft(QUESTION_MS)
    if (k + 1 < n) return play('tap')
    if (sum > 0) {
      onPoint(sum)
      play('correct')
    } else {
      onWrong()
      play('wrong')
      buzzDevice(80)
    }
  }
  useEffect(() => {
    if (phase === 'ask' && left === 0) answer(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, phase])

  // Closing the file, or its return, may leave its top above the screen
  useEffect(() => {
    if (phase === 'study') return
    const folder = board.current?.querySelector<HTMLElement>('.ds-folder')
    if (folder && folder.getBoundingClientRect().top < parseFloat(getComputedStyle(folder).scrollMarginTop)) folder.scrollIntoView({ block: 'start' })
  }, [phase])

  // The answer that finishes must not also press the button that takes its place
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

  const right = answers.filter((a, i) => isRight(questions[i], a)).length

  /* What Pip says, and how he stands */
  let line = t('dossier.pipStudy', { s: studyMs / 1000 })
  let lineKey = 'study'
  let pose: PipPose = 'think'
  if (phase === 'ask') {
    lineKey = 'ask'
    line = t('dossier.pipAsk')
    pose = 'stand'
  } else if (phase === 'reveal') {
    lineKey = right === n ? 'all' : right > 0 ? 'some' : 'none'
    line = right === n ? (streak >= 2 ? t('dossier.pipAgain') : t('dossier.pipAll')) : right > 0 ? t('dossier.pipSome', { k: right, n }) : t('dossier.pipNone')
    pose = right * 2 > n ? 'cheer' : right > 0 ? 'stand' : 'think'
  }

  const hidden = paused && phase !== 'reveal'

  return (
    <div ref={board} className="ice-board ds-board" data-phase={phase}>
      <div className="ice-stage">
        <Folder kind={kind}>
          {hidden ? (
            <Closed>{t('dossier.hidden')}</Closed>
          ) : phase === 'ask' ? (
            <Slip key={k} file={file} q={questions[k]} k={k} n={n} left={left} onAnswer={answer} />
          ) : (
            <Sheet file={file} questions={questions} answers={phase === 'reveal' ? answers : undefined} />
          )}
        </Folder>
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      {phase !== 'ask' && (
        <div className="ice-panel">
          {phase === 'study' ? (
            <div className="ds-bar">
              <p className="ice-status">{t('dossier.studying', { n })}</p>
              <div className="ds-bar-end">
                <button type="button" className="btn btn-primary" disabled={paused} onClick={() => setClosed(true)}>
                  {t('dossier.close')}
                </button>
                <AnswerClock left={studyLeft} total={studyMs} />
              </div>
            </div>
          ) : (
            <div className="ds-reveal">
              <div className="ice-reveal">
                <p className="ice-result" data-kind={right > 0 ? 'right' : 'miss'} role="status">
                  {t('dossier.tally', { k: right, n, p: points })}
                </p>
                <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                  {last ? t('iceberg.seeResults') : t('dossier.nextFile')}
                </button>
              </div>
              <AnswerList file={file} questions={questions} answers={answers} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
