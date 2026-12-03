import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { ROUND_MS, TYPE_MS, faceOf, isRight, makeCube, readSpinOptions, spinPoints, type FaceId } from './logic'
import { CubeNet, PickForm, SpinCube } from './Board'

type Outcome =
  | { kind: 'right'; who: string; points: number }
  | { kind: 'wrong'; face: FaceId; value: number | null }
  | { kind: 'time' }
  | { kind: 'nobody' }

/** One round of Spin Floe on this device. The match mounts a fresh one for every round */
export function SpinRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const { per, answer: answerMode } = readSpinOptions(options)
  const [seed] = useState(newSeed)
  const cube = useMemo(() => makeCube(depth, seed, per), [depth, seed, per])
  const winner = faceOf(cube, cube.winner)
  const [left, setLeft] = useState(ROUND_MS)
  // The typing clock belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [typeClock, setTypeClock] = useState<{ who: string | null; left: number }>({ who: null, left: TYPE_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [miss, setMiss] = useState<{ face: FaceId; id: number } | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const device = mode === 'device'
  const withTotal = answerMode === 'total'

  const answering = !outcome
  const typing = device && answering && !!buzzed
  const typeLeft = typeClock.who === buzzed ? typeClock.left : TYPE_MS
  const timeUp = answering && !typing && left === 0
  const nobody = device && answering && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : nobody ? { kind: 'nobody' } : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // Buzzers are open the whole time the cube turns, for whoever is not locked out
  const open = device && phase === 'play' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // The round clock; it waits while someone who buzzed is answering
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => {
      if (typing) setTypeClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : TYPE_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, typing, buzzed])

  // Whoever buzzed and runs out of time counts as a wrong answer
  const typeLeftRef = useRef(typeLeft)
  useEffect(() => {
    typeLeftRef.current = typeLeft
  })
  useEffect(() => {
    if (!typing || paused || !buzzed) return
    const id = window.setTimeout(() => {
      onWrong(buzzed)
      play('wrong')
    }, typeLeftRef.current)
    return () => window.clearTimeout(id)
  }, [typing, paused, buzzed, onWrong])

  useEffect(() => {
    if (timeUp || nobody) play('wrong')
  }, [timeUp, nobody])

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
    const who = device ? buzzed! : 'you'
    if (isRight(cube, answerMode, face, value)) {
      const points = spinPoints(cube, ROUND_MS - left)
      onPoint(who, points)
      setOutcome({ kind: 'right', who, points })
      return
    }
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    if (device) setMiss((m) => ({ face, id: (m?.id ?? 0) + 1 }))
    else setOutcome({ kind: 'wrong', face, value })
  }

  const name = (id: string) => players.find((p) => p.id === id)?.name ?? ''
  const faceName = (id: FaceId) => t(`cube.faces.${id}`).toLocaleLowerCase()
  const win = { face: faceName(cube.winner), sum: winner.sum }

  /* What Pip says, and how he stands */
  let line = t('cube.pipWatch')
  let lineKey = 'watch'
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (typing) {
      line = t('cube.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
      pose = 'stand'
    } else if (miss) {
      line = t('cube.pipTryOthers', { face: faceName(miss.face) })
      lineKey = `miss-${miss.id}`
      pose = 'stand'
    } else if (left < ROUND_MS - cube.motion.lapMs) {
      line = device ? t('cube.pipBuzz') : t('cube.pipAsk')
      lineKey = 'ask'
      pose = 'stand'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'right') {
      pose = 'cheer'
      const run = streaks[shownOutcome.who] ?? 0
      line =
        run >= 2
          ? device
            ? t('cube.pipStreakDevice', { name: name(shownOutcome.who), n: run })
            : t('cube.pipStreak', { n: run })
          : device
            ? t('cube.pipRight', { name: name(shownOutcome.who), ...win })
            : t('cube.pipRightSolo', win)
    } else {
      line = shownOutcome.kind === 'time' ? t('cube.pipTime', win) : shownOutcome.kind === 'nobody' ? t('cube.pipNobody', win) : t('cube.pipWrongSolo', win)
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
        {phase === 'play' && !device && (
          <div className="ice-answer-wrap spin-answer">
            <PickForm label={t('cube.pickFace')} withTotal={withTotal} onAnswer={answer} focus={false} />
            <AnswerClock left={left} total={ROUND_MS} />
          </div>
        )}

        {phase === 'play' && device && !typing && (
          <div className="ice-answer-wrap">
            <div>
              <p className="ice-status" role="status">
                {miss ? t('cube.pipTryOthers', { face: faceName(miss.face) }) : t('cube.buzzNow')}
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
            <AnswerClock left={left} total={ROUND_MS} />
          </div>
        )}

        {typing && (
          <div className="ice-answer-wrap spin-answer">
            <PickForm key={buzzed} label={t('cube.pickFor', { name: name(buzzed!) })} withTotal={withTotal} onAnswer={answer} />
            <AnswerClock left={typeLeft} total={TYPE_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="ice-reveal">
            <p className="ice-result" data-kind={shownOutcome.kind === 'right' ? 'right' : 'miss'} role="status">
              {shownOutcome.kind === 'right'
                ? t('cube.gained', { name: device ? name(shownOutcome.who) : t('play.you'), n: shownOutcome.points })
                : shownOutcome.kind === 'wrong' && shownOutcome.face === cube.winner
                  ? t('cube.rightFace', { sum: winner.sum, value: shownOutcome.value ?? '' })
                  : shownOutcome.kind === 'wrong'
                    ? t('cube.youPicked', { pick: faceName(shownOutcome.face), ...win })
                    : t('cube.itWas', win)}
              {shownOutcome.kind === 'right' && (streaks[shownOutcome.who] ?? 0) >= 2 && (
                <span className="ice-streak">{t('iceberg.streak', { n: streaks[shownOutcome.who] })}</span>
              )}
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
