import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { POINTS, STUDY_MS, isRight, makeRound, readFoldOptions } from './logic'
import { AskPicture, Choices, FoldSea, NetView, marksFor, useAnswerText, useAsk } from './Board'

/** How long the net takes to fold away */
export const FOLD_MS = 700
/** On a shared device, how long whoever buzzed has to pick */
export const PICK_MS = 8000

type Outcome = { kind: 'right'; who: string; choice: string } | { kind: 'wrong'; choice: string } | { kind: 'time' } | { kind: 'nobody' }

/**
 * One round of Fold Lines on this device. The net is up for the depth's study time, folds
 * away, and one question follows. Solo: pick an answer before the clock runs out. One
 * device: the first to buzz picks; a wrong pick locks that player out and the others can
 * still buzz, without being told what the wrong pick was. A right answer scores 10
 */
export function FoldRound({ mode, depth, options, streaks, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const ask = useAsk()
  const answerText = useAnswerText()
  const o = useMemo(() => readFoldOptions(options), [options])
  const [seed, setSeed] = useState(newSeed)
  const round = useMemo(() => makeRound(depth, seed, o), [depth, seed, o])
  const { cube, question: q } = round
  const answerMs = o.time * 1000
  const studyMs = STUDY_MS[depth]
  const device = mode === 'device'

  const [stage, setStage] = useState<'study' | 'fold' | 'ask'>('study')
  const [studyLeft, setStudyLeft] = useState(studyMs)
  const [left, setLeft] = useState(answerMs)
  const [pickClock, setPickClock] = useState<{ who: string | null; left: number }>({ who: null, left: PICK_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [miss, setMiss] = useState<{ name: string; id: number } | null>(null)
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
  const picking = device && asking && !!buzzed
  const pickLeft = pickClock.who === buzzed ? pickClock.left : PICK_MS
  const timeUp = asking && !picking && left === 0
  const nobody = device && asking && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const shown: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : nobody ? { kind: 'nobody' } : null)
  const phase = shown ? 'reveal' : stage

  // Buzzers open once the question is up, for whoever is not locked out
  const open = device && phase === 'ask' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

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
    if (stage !== 'fold') return
    const id = window.setTimeout(() => {
      setStage('ask')
      play('go')
    }, FOLD_MS)
    return () => window.clearTimeout(id)
  }, [stage])

  // The clock to answer; it waits while someone who buzzed is picking
  useEffect(() => {
    if (phase !== 'ask' || paused) return
    const id = window.setInterval(() => {
      if (picking) setPickClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : PICK_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, picking, buzzed])

  const name = (id: string) => players.find((p) => p.id === id)?.name ?? ''

  // Whoever buzzed and runs out of time to pick counts as a wrong answer
  const pickLeftRef = useRef(pickLeft)
  useEffect(() => {
    pickLeftRef.current = pickLeft
  })
  useEffect(() => {
    if (!picking || paused || !buzzed) return
    const who = buzzed
    const id = window.setTimeout(() => {
      onWrong(who)
      play('wrong')
      setMiss((m) => ({ name: name(who), id: (m?.id ?? 0) + 1 }))
    }, pickLeftRef.current)
    return () => window.clearTimeout(id)
    // name reads the players, which do not change mid-round
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, paused, buzzed, onWrong])

  useEffect(() => {
    if (timeUp || nobody) play('wrong')
  }, [timeUp, nobody])

  // A round that runs out solo counts as a miss, once
  const counted = useRef(false)
  useEffect(() => {
    if (timeUp && !device && !counted.current) {
      counted.current = true
      onWrong('you')
    }
  }, [timeUp, device, onWrong])

  const pick = (choice: string) => {
    if (!asking || (device && !buzzed) || counted.current) return
    const who = device ? buzzed! : 'you'
    if (isRight(q, choice)) {
      counted.current = true
      onPoint(who, POINTS)
      setOutcome({ kind: 'right', who, choice })
      return
    }
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    if (device) setMiss((m) => ({ name: name(who), id: (m?.id ?? 0) + 1 }))
    else {
      counted.current = true
      setOutcome({ kind: 'wrong', choice })
    }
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
    if (picking) {
      line = t('fold.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
    } else if (miss) {
      line = t('fold.pipTryOthers', { name: miss.name })
      lineKey = `miss-${miss.id}`
    } else {
      line = device ? t('fold.pipBuzz') : t('fold.pipAsk')
      lineKey = 'ask'
    }
  } else if (phase === 'reveal' && shown) {
    lineKey = `reveal-${shown.kind}`
    if (shown.kind === 'right') {
      pose = 'cheer'
      const run = streaks[shown.who] ?? 0
      line = run >= 2 ? t('fold.pipStreak', { n: run }) : device ? t('fold.pipRight', { name: name(shown.who) }) : t('fold.pipRightSolo')
    } else {
      line = shown.kind === 'wrong' ? t('fold.pipWrong', { answer }) : shown.kind === 'time' ? t('fold.pipTime', { answer }) : t('fold.pipNobody', { answer })
    }
  }

  const picked = shown && (shown.kind === 'right' || shown.kind === 'wrong') ? shown.choice : null
  const hidden = paused && phase === 'study'
  const secs = Math.ceil(studyLeft / 1000)

  return (
    <div className="ice-board fl-board" data-phase={phase}>
      <div className="ice-stage">
        <FoldSea
          phase={phase}
          skyLabel={phase === 'study' || phase === 'fold' ? t('fold.foldsIn') : t('fold.question')}
          sky={phase === 'study' || phase === 'fold' ? t('fold.seconds', { n: phase === 'fold' ? 0 : secs }) : ask(q)}
        >
          {hidden ? (
            <p className="fl-water-note">{t('fold.hidden')}</p>
          ) : phase === 'study' || phase === 'fold' ? (
            <div key={seed} className="fl-net-wrap" data-folding={phase === 'fold' || undefined}>
              <NetView cells={cube.cells} symbols={cube.symbols} />
            </div>
          ) : phase === 'ask' ? (
            <AskPicture q={q} />
          ) : (
            <div className="fl-net-wrap">
              <NetView cells={cube.cells} symbols={cube.symbols} marks={marksFor(q)} />
            </div>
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

        {phase === 'ask' && (
          <div className="fl-ask">
            <Choices
              q={q}
              label={picking ? t('fold.pickFor', { name: name(buzzed!) }) : t('fold.answers')}
              enabled={device ? picking : true}
              onPick={pick}
              focus={(device ? picking : true) && !paused}
            />
            <div className="fl-ask-bar">
              {device && !picking ? (
                <div>
                  <p className="ice-status" role="status">
                    {miss ? t('fold.pipTryOthers', { name: miss.name }) : t('fold.buzzNow')}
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
              ) : (
                <p className="ice-status" role="status">
                  {picking ? t('fold.pickFor', { name: name(buzzed!) }) : t('fold.pickOne')}
                </p>
              )}
              {picking ? <AnswerClock left={pickLeft} total={PICK_MS} /> : <AnswerClock left={left} total={answerMs} />}
            </div>
          </div>
        )}

        {phase === 'reveal' && shown && (
          <div className="fl-ask">
            <Choices q={q} label={t('fold.answers')} enabled={false} onPick={() => {}} revealed picked={picked} />
            <div className="ice-reveal">
              <p className="ice-result" data-kind={shown.kind === 'right' ? 'right' : 'miss'} role="status">
                {shown.kind === 'right'
                  ? t('fold.gained', { name: device ? name(shown.who) : t('play.you'), n: POINTS })
                  : shown.kind === 'wrong'
                    ? t('fold.wrong', { answer })
                    : shown.kind === 'time'
                      ? t('fold.timeUp', { answer })
                      : t('fold.nobody', { answer })}
                {shown.kind === 'right' && (streaks[shown.who] ?? 0) >= 2 && <span className="ice-streak">{t('iceberg.streak', { n: streaks[shown.who] })}</span>}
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
