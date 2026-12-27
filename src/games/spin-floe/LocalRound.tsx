import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { ROUND_MS, faceOf, isRight, makeCube, pickPoints, readSpinOptions, type FaceId } from './logic'
import { CubeNet, PickForm, SpinCube } from './Board'

type Outcome = { kind: 'right'; points: number } | { kind: 'wrong'; face: FaceId; value: number | null; points: number } | { kind: 'time' }

/** One round of Spin Floe on this phone. The match mounts a fresh one for every round */
export function SpinRound({ depth, options, streak, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const { per, answer: answerMode } = readSpinOptions(options)
  const [seed] = useState(newSeed)
  const cube = useMemo(() => makeCube(depth, seed, per), [depth, seed, per])
  const winner = faceOf(cube, cube.winner)
  const [left, setLeft] = useState(ROUND_MS)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const withTotal = answerMode === 'total'

  const answering = !outcome
  const timeUp = answering && left === 0
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // The round clock
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  // Running out counts as a miss, once
  const counted = useRef(false)
  useEffect(() => {
    if (!timeUp || counted.current) return
    counted.current = true
    onWrong()
    play('wrong')
  }, [timeUp, onWrong])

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

  const answer = (face: FaceId, value: number | null) => {
    if (!answering || counted.current) return
    counted.current = true
    const points = pickPoints(cube, answerMode, face, value, ROUND_MS - left)
    if (isRight(cube, answerMode, face, value)) {
      onPoint(points)
      setOutcome({ kind: 'right', points })
      return
    }
    // A second heaviest face scores half, but still ends the streak
    onWrong(points)
    play('wrong')
    buzzDevice(80)
    setOutcome({ kind: 'wrong', face, value, points })
  }

  const faceName = (id: FaceId) => t(`cube.faces.${id}`).toLocaleLowerCase()
  const win = { face: faceName(cube.winner), sum: winner.sum }

  /* What Pip says, and how he stands */
  let line = t('cube.pipWatch')
  let lineKey = 'watch'
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (left < ROUND_MS - cube.motion.lapMs) {
      line = t('cube.pipAsk')
      lineKey = 'ask'
      pose = 'stand'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'right') {
      pose = 'cheer'
      line = streak >= 2 ? t('cube.pipStreak', { n: streak }) : t('cube.pipRightSolo', win)
    } else {
      line = shownOutcome.kind === 'time' ? t('cube.pipTime', win) : shownOutcome.points ? t('cube.pipClose', win) : t('cube.pipWrongSolo', win)
    }
  }

  const pick = shownOutcome?.kind === 'wrong' ? shownOutcome.face : null

  return (
    <div className="ice-board spin-board" data-phase={phase}>
      <div className="ice-stage">
        <div className="spin-sea">
          {phase === 'reveal' ? <CubeNet cube={cube} per={per} pick={pick} /> : <SpinCube cube={cube} per={per} paused={paused} />}
        </div>
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel">
        {phase === 'play' && (
          <div className="ice-answer-wrap spin-answer">
            <PickForm label={t('cube.pickFace')} withTotal={withTotal} onAnswer={answer} focus={false} />
            <AnswerClock left={left} total={ROUND_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shownOutcome.kind === 'right' ? 'right' : 'miss'} role="status">
              {shownOutcome.kind === 'right'
                ? t('cube.gained', { name: t('play.you'), n: shownOutcome.points })
                : shownOutcome.kind === 'wrong' && shownOutcome.face === cube.winner
                  ? t('cube.rightFace', { sum: winner.sum, value: shownOutcome.value ?? '' })
                  : shownOutcome.kind === 'wrong' && shownOutcome.points
                    ? t('cube.close', { pick: faceName(shownOutcome.face), n: shownOutcome.points, ...win })
                  : shownOutcome.kind === 'wrong'
                    ? t('cube.youPicked', { pick: faceName(shownOutcome.face), ...win })
                    : t('cube.itWas', win)}
              {shownOutcome.kind === 'right' && streak >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streak })}</span>}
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
