import { useEffect, useMemo, useRef, useState } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import { AnswerClock } from '../iceberg-sum/Board'
import type { LocalRoundProps } from '../types'
import { CHAIN, SOLVED_POINTS, lettersOf, makeChain, pointsFor, readCipherOptions } from './logic'
import { ChainList, CipherSea, SolveBar, type Still } from './Board'
import { lockedBefore, useSolve } from './solve'

type Outcome = { kind: 'done' | 'time' }

/** What Pip last reacted to: a check that marked columns, or a sum cracked */
type Notice = { kind: 'off'; id: number } | { kind: 'next'; letters: string[]; id: number }

/**
 * One round of Cipher Sums on this phone: a chain of three sums against one clock. Crack
 * them in order; each sum that checks out scores 10 and brings the next, with its
 * letters already known. A wrong check marks the columns that don't add up.
 */
export function CipherRound({ depth, options, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = useMemo(() => readCipherOptions(options), [options])
  const [seed] = useState(newSeed)
  const chain = useMemo(() => makeChain(depth, seed, o), [depth, seed, o])
  const roundMs = o.time * 1000
  const solve = useSolve(chain)
  const [left, setLeft] = useState(roundMs)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [cracked, setCracked] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const answering = !outcome
  const timeUp = answering && left === 0
  const shownOutcome: Outcome | null = outcome ?? (timeUp ? { kind: 'time' } : null)
  const phase = shownOutcome ? 'reveal' : 'play'

  // A round that runs out ends once
  const ender = useRef(false)
  useEffect(() => {
    if (outcome || !timeUp || ender.current) return
    ender.current = true
    setOutcome({ kind: 'time' })
    onWrong()
    play('wrong')
  }, [timeUp, outcome, onWrong])

  // The round clock
  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 100)), 100)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const bump = (n: Notice['kind'], extra: object = {}) => setNotice((x) => ({ kind: n, id: (x?.id ?? 0) + 1, ...extra }) as Notice)

  const check = () => {
    if (!answering) return
    const index = solve.index
    const result = solve.check()
    if (result === 'unfilled') return
    if (result === 'wrong') {
      play('wrong')
      buzzDevice(80)
      bump('off')
      return
    }
    setCracked((n) => n + 1)
    onPoint(SOLVED_POINTS)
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

  const offNow = solve.marks ? solve.marks.filter((m) => m === 'off').length : 0

  /* What Pip says, and how he stands */
  let line = solve.index === 0 ? t('cipher.pipStart') : t('cipher.pipSum', { n: Math.min(solve.index, CHAIN - 1) + 1, total: CHAIN })
  let lineKey = `start-${solve.index}`
  let pose: PipPose = 'think'
  if (phase === 'play') {
    if (notice?.kind === 'off' && solve.marks) {
      line = offNow === 1 ? t('cipher.pipOffOne') : t('cipher.pipOffMany', { n: offNow })
      lineKey = `off-${notice.id}`
      pose = 'stand'
    } else if (notice?.kind === 'next') {
      line = t('cipher.pipNext', { letters: notice.letters.join(', '), n: solve.index + 1 })
      lineKey = `next-${notice.id}`
      pose = 'cheer'
    }
  } else if (shownOutcome) {
    lineKey = `reveal-${shownOutcome.kind}`
    if (shownOutcome.kind === 'done') {
      // No streak lines: the match counts a streak per sum, so a single chain would already read as three in a row
      pose = 'cheer'
      line = t('cipher.pipDone')
    } else {
      line = t('cipher.pipTime')
    }
  }

  const hidden = paused && phase === 'play'
  // What the sea shows: the sum being cracked, or at the reveal the key
  const shownIndex = Math.min(solve.index, CHAIN - 1)
  const revealStill: Still = useMemo(
    () => ({ index: shownIndex, guess: chain.key, locked: new Set(chain.sums.slice(0, shownIndex + 1).flatMap(lettersOf)), marks: null }),
    [chain, shownIndex],
  )
  const waitStill: Still = { index: solve.index, guess: solve.guess, locked: solve.locked, marks: solve.marks }
  const liveSolve = phase === 'play' && !hidden ? solve : null

  const resultText =
    cracked === CHAIN
      ? t('cipher.allCracked', { n: pointsFor(cracked) })
      : cracked > 0
        ? t('cipher.someCracked', { k: cracked, total: CHAIN, n: pointsFor(cracked) })
        : t('cipher.noneCracked')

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
        {phase === 'play' && (
          <div className="cip-panel-play">
            <SolveBar solve={solve} onCheck={check} />
            <AnswerClock left={left} total={roundMs} />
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
            <ChainList chain={chain} title={t('cipher.theKey')} by={(i) => (i < cracked ? t('cipher.crackedBy', { name: t('play.you') }) : null)} />
          </div>
        )}
      </div>
    </div>
  )
}
