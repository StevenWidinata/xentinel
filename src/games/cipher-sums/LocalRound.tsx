import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { CHAIN, SOLVED_POINTS, SOLVE_MS, lettersOf, makeChain, pointsFor, readCipherOptions } from './logic'
import { ChainList, CipherSea, SolveBar, type Still } from './Board'
import { lockedBefore, useSolve } from './solve'

type Outcome = { kind: 'done' | 'time' | 'nobody' }

/** What Pip last reacted to: a check that marked columns, or a sum cracked */
type Notice = { kind: 'off'; id: number } | { kind: 'next'; letters: string[]; id: number } | { kind: 'miss'; id: number }

/**
 * One round of Cipher Sums on this device: a chain of three sums against one clock.
 * Solo: crack them in order; each sum that checks out scores 10 and brings the next,
 * with its letters already known. A wrong check marks the columns that don't add up.
 * One device: everyone works on the sum in front of them, the first to buzz cracks it
 * in 45 seconds. Right scores 10 and opens the buzzers for the next sum; a wrong check,
 * a pass or running out of time is a miss, and leaves the marked try up for the others.
 */
export function CipherRound({ mode, depth, options, last, players, buzzed, lockedOut, paused, onBuzzOpen, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readCipherOptions(options), [options])
  const [seed] = useState(newSeed)
  const chain = useMemo(() => makeChain(depth, seed, o), [depth, seed, o])
  const roundMs = o.time * 1000
  const solve = useSolve(chain)
  const [left, setLeft] = useState(roundMs)
  // The solve clock belongs to whoever holds the buzzer, so a new buzz always starts it full
  const [solveClock, setSolveClock] = useState<{ who: string | null; left: number }>({ who: null, left: SOLVE_MS })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [by, setBy] = useState<string[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const device = mode === 'device'

  const answering = !outcome
  const solving = device && answering && !!buzzed
  const solveLeft = solveClock.who === buzzed ? solveClock.left : SOLVE_MS
  const timeUp = answering && !solving && left === 0
  const nobody = device && answering && !buzzed && players.length > 0 && players.every((p) => lockedOut.includes(p.id))
  const ended = timeUp || nobody
  const shownOutcome: Outcome | null = outcome ?? (ended ? { kind: timeUp ? 'time' : 'nobody' } : null)
  const phase = shownOutcome ? 'reveal' : 'play'
  const cracked = by.length

  // A round that runs out ends once. The outcome is kept, because the match clears the
  // lockouts that ended a shared-device round, which would open it again
  const ender = useRef(false)
  useEffect(() => {
    if (outcome || !ended || ender.current) return
    ender.current = true
    setOutcome({ kind: timeUp ? 'time' : 'nobody' })
    if (!device) onWrong('you')
    play('wrong')
    // timeUp is read as the round ended on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, outcome])

  // Buzzers are open while a sum is waiting, for whoever is not out of it
  const open = device && phase === 'play' && !buzzed && !paused
  useEffect(() => {
    onBuzzOpen(open)
  }, [open, onBuzzOpen])
  useEffect(() => () => onBuzzOpen(false), [onBuzzOpen])

  // Every buzz cracks the sum from the letters already known; a miss leaves its try up until then
  const { reset } = solve
  useEffect(() => {
    if (device && buzzed) reset()
    // reset only clears this sum's guesses
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buzzed, device])

  // The round clock; it waits while someone who buzzed is cracking a sum
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => {
      if (solving) setSolveClock((c) => ({ who: buzzed, left: Math.max(0, (c.who === buzzed ? c.left : SOLVE_MS) - 100) }))
      else setLeft((v) => Math.max(0, v - 100))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase, paused, solving, buzzed])

  const bump = (n: Notice['kind'], extra: object = {}) => setNotice((x) => ({ kind: n, id: (x?.id ?? 0) + 1, ...extra }) as Notice)

  const miss = (who: string) => {
    onWrong(who)
    play('wrong')
    buzzDevice(80)
    bump('miss')
  }

  // Whoever buzzed and runs out of time counts as a miss
  const solveLeftRef = useRef(solveLeft)
  useEffect(() => {
    solveLeftRef.current = solveLeft
  })
  useEffect(() => {
    if (!solving || paused || !buzzed) return
    const id = window.setTimeout(() => miss(buzzed), solveLeftRef.current)
    return () => window.clearTimeout(id)
    // miss only reports the player
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solving, paused, buzzed])

  const check = () => {
    if (!answering || (device && !buzzed)) return
    const who = device ? buzzed! : 'you'
    const index = solve.index
    const result = solve.check()
    if (result === 'unfilled') return
    if (result === 'wrong') {
      // The marked try stays up, and Pip points at it rather than just asking for the next buzz
      if (device) onWrong(who)
      play('wrong')
      buzzDevice(80)
      bump('off')
      return
    }
    setBy((b) => [...b, who])
    onPoint(who, SOLVED_POINTS)
    if (index + 1 >= CHAIN) {
      ender.current = true
      setOutcome({ kind: 'done' })
    } else bump('next', { letters: lettersOf(chain.sums[index]).filter((l) => !lockedBefore(chain, index).has(l)) })
  }

  // The digit or tap that ends it must not also press the next-round button it lands on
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
  const offNow = solve.marks ? solve.marks.filter((m) => m === 'off').length : 0

  /* What Pip says, and how he stands */
  let line = solve.index === 0 ? t('cipher.pipStart') : t('cipher.pipSum', { n: Math.min(solve.index, CHAIN - 1) + 1, total: CHAIN })
  let lineKey = `start-${solve.index}`
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (notice?.kind === 'off' && solve.marks && (!device || !buzzed)) {
      line = offNow === 1 ? t('cipher.pipOffOne') : t('cipher.pipOffMany', { n: offNow })
      lineKey = `off-${notice.id}`
      pose = 'stand'
    } else if (solving) {
      line = t('cipher.pipGo', { name: name(buzzed!) })
      lineKey = `go-${buzzed}`
      pose = 'stand'
    } else if (notice?.kind === 'next') {
      line = t('cipher.pipNext', { letters: notice.letters.join(', '), n: solve.index + 1 })
      lineKey = `next-${notice.id}`
      pose = 'cheer'
    } else if (device && notice?.kind === 'miss') {
      line = t('cipher.pipMiss')
      lineKey = `miss-${notice.id}`
      pose = 'stand'
    } else if (device) {
      line = t('cipher.pipBuzz')
      lineKey = 'buzz'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'done') {
      // No streak lines: the match counts a streak per sum, so a single chain would already read as three in a row
      pose = 'cheer'
      line = t('cipher.pipDone')
    } else {
      line = shownOutcome.kind === 'nobody' ? t('cipher.pipNobody') : t('cipher.pipTime')
    }
  }

  const hidden = paused && phase === 'play'
  // What the sea shows: the sum being cracked; between buzzes, the last try and its marks; at the reveal, the key
  const shownIndex = Math.min(solve.index, CHAIN - 1)
  const revealStill: Still = useMemo(
    () => ({ index: shownIndex, guess: chain.key, locked: new Set(chain.sums.slice(0, shownIndex + 1).flatMap(lettersOf)), marks: null }),
    [chain, shownIndex],
  )
  const waitStill: Still = { index: solve.index, guess: solve.guess, locked: solve.locked, marks: solve.marks }
  const liveSolve = phase === 'play' && (solving || !device) && !hidden ? solve : null

  let resultText = ''
  if (shownOutcome) {
    if (!device) {
      resultText =
        cracked === CHAIN
          ? t('cipher.allCracked', { n: pointsFor(cracked) })
          : cracked > 0
            ? t('cipher.someCracked', { k: cracked, total: CHAIN, n: pointsFor(cracked) })
            : t('cipher.noneCracked')
    } else {
      resultText = shownOutcome.kind === 'done' ? t('cipher.chainDone') : shownOutcome.kind === 'nobody' ? t('cipher.nobody', { n: solve.index + 1 }) : t('cipher.timeUp')
    }
  }

  return (
    <div className="ice-board cip-board" data-phase={phase}>
      <div className="ice-stage">
        <CipherSea chain={chain} solve={liveSolve} still={phase === 'reveal' ? revealStill : waitStill} hidden={hidden} />
        <div className="ice-host" aria-hidden="true">
          <SpeechBubble line={line} lineKey={lineKey} tail="down" />
          <div className="ice-host-pip">
            <Pip pose={pose} track lean />
          </div>
        </div>
      </div>

      <div className="ice-panel cip-panel">
        {phase === 'play' && !device && (
          <div className="cip-panel-play">
            <SolveBar solve={solve} onCheck={check} />
            <AnswerClock left={left} total={roundMs} />
          </div>
        )}

        {phase === 'play' && device && !solving && (
          <div className="ice-answer-wrap">
            <div>
              <p className="ice-status" role="status">
                {notice?.kind === 'off' || notice?.kind === 'miss' ? t('cipher.pipMiss').replace(/\.$/, '') : t('cipher.buzzNow')}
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

        {solving && (
          <div className="cip-panel-play">
            <div className="cip-solver">
              <p className="cip-for">{t('cipher.solveFor', { name: name(buzzed!) })}</p>
              <SolveBar solve={solve} onCheck={check}>
                <button type="button" className="btn btn-secondary cip-tool" onClick={() => miss(buzzed!)}>
                  {t('cipher.pass')}
                </button>
              </SolveBar>
            </div>
            <AnswerClock left={solveLeft} total={SOLVE_MS} />
          </div>
        )}

        {phase === 'reveal' && shownOutcome && (
          <div className="cip-reveal">
            <div className="ice-reveal">
              <p className="ice-result" data-kind={cracked > 0 ? 'right' : 'miss'} role="status">
                {resultText}
              </p>
              <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
                {last ? t('iceberg.seeResults') : t('play.nextRound')}
              </button>
            </div>
            <ChainList chain={chain} title={t('cipher.theKey')} by={(i) => (by[i] !== undefined ? t('cipher.crackedBy', { name: name(by[i]) }) : null)} />
          </div>
        )}
      </div>
    </div>
  )
}
