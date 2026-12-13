import { useEffect, useRef, useState } from 'react'
import type { Depth } from '../../store/settings'
import { LEVELS, WAITED, litAt, miss, playMs, startRun, tapStar, type Run, type Sky, type Step } from './logic'

/** What the sky shows for a moment between turns */
export type Flash =
  /** The chain came back whole: it grows next */
  | { kind: 'cleared'; length: number }
  /** A miss: the star that was due, and the one tapped (none when the wait ran out) */
  | { kind: 'missed'; due: number; tapped: number | null }

export type Stage = 'watch' | 'tap' | 'flash' | 'over'

/** How long the sky holds a turn's outcome before the next chain plays */
const CLEARED_MS = 750
const MISSED_MS = 1400

interface Hooks {
  /** A chain tapped back whole; length is the chain's */
  onClear: (length: number, top: boolean) => void
  onMiss: (out: boolean) => void
}

/**
 * One phone's run through the growing chain. The chain plays, then the clock to tap
 * starts and restarts with every star; a wrong star or a wait too long is a miss.
 * Paused, every clock holds, and a chain that was playing starts again from its first
 * light, so a pause never costs a light. Every tap and miss is kept in events, for a room
 */
export function useChainRun(depth: Depth, sky: Sky, lives: number, paused: boolean, hooks: Hooks) {
  const lv = LEVELS[depth]
  const [run, setRun] = useState<Run>(() => startRun(depth, lives))
  const [stage, setStage] = useState<Stage>('watch')
  const [elapsed, setElapsed] = useState(0)
  const [idle, setIdle] = useState(lv.idleMs)
  const [flash, setFlash] = useState<Flash | null>(null)
  /** The star just tapped right, so it can light as it is pressed */
  const [pressed, setPressed] = useState<{ star: number; n: number } | null>(null)
  const events = useRef<number[]>([])
  const hooksRef = useRef(hooks)
  useEffect(() => {
    hooksRef.current = hooks
  })

  // A pause in the middle of the chain plays it again from the start
  const [wasPaused, setWasPaused] = useState(paused)
  if (paused !== wasPaused) {
    setWasPaused(paused)
    if (paused && stage === 'watch') setElapsed(0)
  }

  const watching = stage === 'watch' && elapsed < playMs(depth, run.length)
  const phase: Stage = stage === 'watch' && !watching ? 'tap' : stage

  // The chain's clock, then the clock to tap; both hold while paused
  useEffect(() => {
    if (paused || (phase !== 'watch' && phase !== 'tap')) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const at = performance.now()
      const step = at - last
      last = at
      if (phase === 'watch') setElapsed((v) => v + step)
      else setIdle((v) => Math.max(0, v - step))
    }, 40)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const settle = (next: Run, step: Step, f: Flash | null) => {
    setRun(next)
    setPressed(null)
    if (step === 'cleared' || step === 'top') hooksRef.current.onClear(next.best, step === 'top')
    if (step === 'missed' || step === 'out') hooksRef.current.onMiss(step === 'out')
    if (next.over) {
      setFlash(f)
      setStage('over')
      return
    }
    setFlash(f)
    setStage('flash')
  }

  // After a turn's outcome has shown, the next chain plays (the same one after a miss)
  useEffect(() => {
    if (stage !== 'flash') return
    const id = window.setTimeout(
      () => {
        setFlash(null)
        setElapsed(0)
        setIdle(lv.idleMs)
        setStage('watch')
      },
      flash?.kind === 'missed' ? MISSED_MS : CLEARED_MS,
    )
    return () => window.clearTimeout(id)
  }, [stage, flash, lv.idleMs])

  // Waiting too long is a miss
  useEffect(() => {
    if (phase !== 'tap' || idle > 0 || paused) return
    events.current.push(WAITED)
    const { run: next, step } = miss(run)
    settle(next, step, { kind: 'missed', due: sky.chain[run.taps], tapped: null })
    // settle reads the run as the clock ran out on it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle, phase, paused])

  const tap = (star: number) => {
    if (phase !== 'tap' || paused) return
    events.current.push(star)
    const { run: next, step } = tapStar(depth, sky, run, star)
    if (step === 'next') {
      setRun(next)
      setIdle(lv.idleMs)
      setPressed((p) => ({ star, n: (p?.n ?? 0) + 1 }))
      return
    }
    const due = sky.chain[run.taps]
    settle(next, step, step === 'missed' || step === 'out' ? { kind: 'missed', due, tapped: star } : { kind: 'cleared', length: run.length })
  }

  const lit = phase === 'watch' ? litAt(depth, run.length, elapsed) : null
  return {
    run,
    phase,
    /** The star lit now while the chain plays */
    litStar: lit === null ? null : sky.chain[lit],
    /** Which light of the chain that is, so the same star twice in a row reads as two */
    litIndex: lit,
    pressed,
    flash,
    idle,
    idleMs: lv.idleMs,
    tap,
    events,
  }
}
