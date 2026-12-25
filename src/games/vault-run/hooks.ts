import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Board, Clocks } from './room'

/**
 * The room's clocks on this phone. Each stamp from the host sets them, and this phone counts
 * on by itself in between. `read` gives them to the moment, for the host to rule by.
 */
export function useSharedClocks(board: Board, total: number) {
  const { stamp } = board
  const base = useRef({ stamp: -1, at: 0, left: total, jams: [0, 0] })
  const [now, setNow] = useState<Clocks>({ left: board.left ?? total, jams: [board.sides[0].jam, board.sides[1].jam] })
  const latest = useRef(board)

  const read = useCallback(
    (b: Board): Clocks => {
      const { at, left, jams } = base.current
      // A change made a moment ago, which this phone has not drawn yet: its own numbers are the newest
      if (b.stamp !== base.current.stamp) return { left: b.left ?? total, jams: [b.sides[0].jam, b.sides[1].jam] }
      const gone = performance.now() - at
      return { left: Math.max(0, left - gone), jams: [Math.max(0, jams[0] - gone), Math.max(0, jams[1] - gone)] }
    },
    [total],
  )

  useLayoutEffect(() => {
    latest.current = board
  })
  useLayoutEffect(() => {
    const b = latest.current
    base.current = { stamp, at: performance.now(), left: b.left ?? total, jams: [b.sides[0].jam, b.sides[1].jam] }
    setNow(read(b))
  }, [stamp, total, read])

  const over = !!board.reveal
  useEffect(() => {
    if (over) return
    const id = window.setInterval(() => setNow(read(latest.current)), 200)
    return () => window.clearInterval(id)
  }, [over, read])

  return { ...now, read }
}
