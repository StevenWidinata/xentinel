import { useEffect, useRef, useState } from 'react'
import { hush, isSaying, speak } from '../../lib/voice'
import type { Depth } from '../../store/settings'
import { RATE, readingLength, readingTimes, type Speed } from './logic'

/** The longest a slow voice may run on past its last slot before the answer clock starts anyway */
const OVERRUN_MS = 2500

interface Reading {
  lines: readonly string[]
  depth: Depth
  speed: Speed
  /** The step to take up from; the first when left out */
  from?: number
  /** Changes for every reading, so the same question can be read again */
  run: string
  /** Off while the game is paused or nothing is being read; turning it off stops the voice */
  on: boolean
  onDone: () => void
}

/** Reads the lines out, each in its own slot, and returns which one is up; -1 before the first */
export function useReading({ lines, depth, speed, from = 0, run, on, onDone }: Reading): number {
  const [at, setAt] = useState({ run, i: -1 })
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    if (!on) return
    const timers = readingTimes(depth, speed, from).map((ms, k) =>
      window.setTimeout(() => {
        setAt({ run, i: from + k })
        speak(lines[from + k], RATE[speed])
      }, ms),
    )
    const end = readingLength(depth, speed, from)
    let poll = 0
    timers.push(
      window.setTimeout(() => {
        const since = performance.now()
        const check = () => {
          if (isSaying() && performance.now() - since < OVERRUN_MS) poll = window.setTimeout(check, 80)
          else done.current()
        }
        check()
      }, end),
    )
    return () => {
      timers.forEach((id) => window.clearTimeout(id))
      window.clearTimeout(poll)
      hush()
    }
  }, [lines, depth, speed, from, run, on])
  return at.run === run ? at.i : -1
}
