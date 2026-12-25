import { useEffect, useRef, type RefObject } from 'react'
import { useReducedMotion } from '../../hooks/usePreferences'

/** The keys 1 to 4 pick an answer, wherever focus is outside a field */
export function useNumberKeys(choose: (i: number) => void) {
  const ref = useRef(choose)
  useEffect(() => {
    ref.current = choose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !/^[1-4]$/.test(e.key)) return
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      ref.current(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/**
 * A phone may not fit the board and the question at once. Whichever matters now comes into
 * view if part of it is out: the question while it is asked, the board while somebody moves.
 * If both fit, both are shown
 */
export function useInView(wrap: RefObject<HTMLElement | null>, phase: string, question: number) {
  const reduced = useReducedMotion()
  useEffect(() => {
    if (phase === 'between') return
    const board = wrap.current?.querySelector<HTMLElement>('.fg-play')
    const panel = wrap.current?.querySelector<HTMLElement>('.fg-panel')
    if (!board || !panel) return
    const margin = parseFloat(getComputedStyle(board).scrollMarginTop)
    const wanted = phase === 'ask' || phase === 'over' ? panel : board
    const box = wanted.getBoundingClientRect()
    if (box.top >= margin && box.bottom <= window.innerHeight) return
    const both = panel.getBoundingClientRect().bottom - board.getBoundingClientRect().top + margin <= window.innerHeight
    ;(both ? board : wanted).scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    // only as the phase or the question changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, question])
}
