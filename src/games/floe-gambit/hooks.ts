import { useEffect, type RefObject } from 'react'
import { useReducedMotion } from '../../hooks/usePreferences'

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
