import { useEffect, useRef, useState, type RefObject } from 'react'
import { useReducedMotion } from '../../hooks/usePreferences'
import { play } from '../../lib/sound'
import { emptyPlacement, nextOpen, type Placed, type Round } from './logic'

/**
 * Putting the gems back, for the solo board and the room alike: a gem in hand goes to the
 * square tapped and takes the number picked, and once it has both the next open gem comes
 * into hand. Tapping a placed gem picks it up; tapping the one in hand lifts it to the tray.
 * Keys 1 to 9 give the gem in hand its number. Nothing moves unless live.
 */
export function usePlacing(round: Round, live: boolean) {
  const [placed, setPlaced] = useState<Placed[]>(() => emptyPlacement(round))
  const [selected, setSelected] = useState<number | null>(0)

  const pickGem = (i: number) => {
    if (!live) return
    setSelected((s) => (s === i ? null : i))
    play('tap')
  }

  const onCell = (c: number) => {
    if (!live) return
    const here = placed.findIndex((p) => p.cell === c)
    if (here >= 0) {
      if (here === selected) setPlaced((ps) => ps.map((p, i) => (i === here ? { ...p, cell: null } : p)))
      else setSelected(here)
      play('tap')
      return
    }
    if (selected === null) return
    const next = placed.map((p, i) => (i === selected ? { ...p, cell: c } : p))
    setPlaced(next)
    if (next[selected].number !== null) setSelected(nextOpen(next, selected))
    play('tap')
  }

  const setNumber = (n: number) => {
    if (!live || selected === null) return
    const next = placed.map((p, i) => (i === selected ? { ...p, number: n } : p))
    setPlaced(next)
    if (next[selected].cell !== null) setSelected(nextOpen(next, selected))
    play('tap')
  }

  // Keys 1 to 9 give the gem in hand its number
  const numberRef = useRef(setNumber)
  useEffect(() => {
    numberRef.current = setNumber
  })
  useEffect(() => {
    if (!live) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault()
        numberRef.current(Number(e.key))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [live])

  /** Puts the hand down, as placing ends */
  const letGo = () => setSelected(null)

  return { placed, selected, pickGem, onCell, setNumber, letGo, count: placed.filter((p) => p.cell !== null).length }
}

export type Placing = ReturnType<typeof usePlacing>

/**
 * Done may leave the page scrolled down to the panel, while a "where" question needs the
 * whole grid: as the questions begin, the grid comes back into view if it is out of it
 */
export function useGridInView(board: RefObject<HTMLElement | null>, asking: boolean) {
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!asking) return
    const sea = board.current?.querySelector<HTMLElement>('.gg-sea')
    if (!sea) return
    const top = sea.getBoundingClientRect().top
    if (top < parseFloat(getComputedStyle(sea).scrollMarginTop) || top > window.innerHeight) sea.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    // only as the questions begin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking])
}
