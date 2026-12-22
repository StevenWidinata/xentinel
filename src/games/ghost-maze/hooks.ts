import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buzzDevice, play } from '../../lib/sound'
import { MAX_MOVES, move, walk, type Dir, type Maze } from './logic'

/** How long a bumped wall stays lit */
export const LIT_MS = 1000

export interface Lit {
  id: number
  cell: number
  dir: Dir
}

const KEYS: Record<string, Dir> = {
  ArrowUp: 'N',
  ArrowRight: 'E',
  ArrowDown: 'S',
  ArrowLeft: 'W',
  KeyW: 'N',
  KeyD: 'E',
  KeyS: 'S',
  KeyA: 'W',
}

/**
 * One player's walk, for solo and rooms alike: the moves so far, the walls still lit, and
 * go() to make a move. While live, arrow keys and W A S D move too. A held key moves only
 * once, so holding on against a wall never piles up bumps.
 */
export function useWalking(maze: Maze, live: boolean) {
  const [moves, setMoves] = useState('')
  const [lit, setLit] = useState<Lit[]>([])
  // Two quick presses can land before a render; the ref always has the latest walk
  const latest = useRef('')
  const timers = useRef(new Set<number>())
  useEffect(() => {
    const all = timers.current
    return () => all.forEach((id) => window.clearTimeout(id))
  }, [])

  const go = useCallback(
    (dir: Dir) => {
      const before = walk(maze, latest.current)
      if (!live || before.reached || latest.current.length >= MAX_MOVES) return
      latest.current += dir
      setMoves(latest.current)
      if (!move(maze, before.at, dir).bump) {
        play('tap')
        return
      }
      play('buzz')
      buzzDevice(40)
      const wall: Lit = { id: latest.current.length, cell: before.at, dir }
      setLit((l) => [...l, wall])
      const id = window.setTimeout(() => {
        timers.current.delete(id)
        setLit((l) => l.filter((x) => x.id !== wall.id))
      }, LIT_MS)
      timers.current.add(id)
    },
    [maze, live],
  )

  useEffect(() => {
    if (!live) return
    const onKey = (e: KeyboardEvent) => {
      const dir = KEYS[e.code]
      if (!dir || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return
      e.preventDefault()
      if (!e.repeat) go(dir)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [live, go])

  return { moves, walked: useMemo(() => walk(maze, moves), [maze, moves]), lit, go }
}
