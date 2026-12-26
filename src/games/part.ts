import { lazy, type ComponentType } from 'react'
import type { Part } from './types'

/**
 * A piece of a game that downloads only when that game is about to be played, so opening
 * one game never costs the other twenty-one. `preload` fetches it ahead of time, from the
 * setup page or the lobby, so the board is there before the countdown ends.
 */
export function part<P extends object>(load: () => Promise<ComponentType<P>>): Part<P> {
  const Lazy = lazy(() => load().then((c) => ({ default: c })))
  return Object.assign(Lazy, {
    preload: () => {
      // A failed early download is tried again when the board is really needed
      load().catch(() => {})
    },
  })
}
