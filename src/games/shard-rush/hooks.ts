import { useCallback, useState } from 'react'
import { useMediaQuery } from '../../hooks/usePreferences'
import { play } from '../../lib/sound'
import { SHARDS, covers, emptyPlaces, fits, put, type Deal, type Place, type Places, type Turn } from './logic'

/** On a narrow screen the loose shards lie under the frame instead of beside it */
export const useNarrow = () => useMediaQuery('(max-width: 760px)')

/** The place nearest to a spot, in squares, where a shard can lie; null when none is within reach */
export function nearest(deal: Deal, places: Places, shard: number, turn: Turn, r: number, c: number, reach: number): Place | null {
  let best: Place | null = null
  let least = reach
  for (let y = 0; y < deal.rows; y++)
    for (let x = 0; x < deal.cols; x++) {
      const far = Math.hypot(y - r, x - c)
      const place = { turn, r: y, c: x }
      if (far <= least && fits(deal, places, shard, place)) {
        best = place
        least = far
      }
    }
  return best
}

export interface Lying {
  places: Places
  /** How each shard is turned, in the frame or beside it */
  turns: readonly Turn[]
}

/**
 * One player's shards, for solo and rooms alike: where they lie, how they are turned, and
 * the moves that change them. Nothing moves unless live
 */
export function useShards(deal: Deal, live: boolean) {
  const [lying, setLying] = useState<Lying>(() => ({ places: emptyPlaces(), turns: Array(SHARDS).fill(0) }))

  /** Lays a shard in the frame, or with null back beside it */
  const lay = useCallback(
    (shard: number, place: Place | null) => {
      if (!live) return
      setLying((s) => ({ places: put(deal, s.places, shard, place), turns: place && fits(deal, s.places, shard, place) ? s.turns.map((t, i) => (i === shard ? place.turn : t)) : s.turns }))
      play('tap')
    },
    [deal, live],
  )

  /** A quarter turn. In the frame the shard stays, shifting a square if it must; with no room it comes out */
  const turn = useCallback(
    (shard: number) => {
      if (!live) return
      setLying((s) => {
        const to = ((s.turns[shard] + 1) % 4) as Turn
        const at = s.places[shard]
        const out = put(deal, s.places, shard, null)
        return { places: at ? put(deal, out, shard, nearest(deal, out, shard, to, at.r, at.c, 1.5)) : s.places, turns: s.turns.map((t, i) => (i === shard ? to : t)) }
      })
      play('tap')
    },
    [deal, live],
  )

  /** Lays a shard over one free square, as close to centred on it as fits. False when it can't lie there */
  const layOver = (shard: number, cell: number): boolean => {
    let best: Place | null = null
    let least = Infinity
    for (let r = 0; r < deal.rows; r++)
      for (let c = 0; c < deal.cols; c++) {
        const place: Place = { turn: lying.turns[shard], r, c }
        const cells = covers(deal, shard, place)
        if (!cells?.includes(cell) || !fits(deal, lying.places, shard, place)) continue
        const far = cells.reduce((a, x) => a + Math.hypot(Math.floor(x / deal.cols) - Math.floor(cell / deal.cols), (x % deal.cols) - (cell % deal.cols)), 0)
        if (far < least) {
          best = place
          least = far
        }
      }
    if (best) lay(shard, best)
    return best !== null
  }

  const clear = () => {
    if (!live) return
    setLying((s) => ({ ...s, places: emptyPlaces() }))
    play('tap')
  }

  return { ...lying, lay, turn, layOver, clear }
}

export type Shards = ReturnType<typeof useShards>
