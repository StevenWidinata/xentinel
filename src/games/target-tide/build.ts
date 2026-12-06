import { useCallback, useMemo, useState } from 'react'
import { play } from '../../lib/sound'
import { combine, replay, SIGN, type Op, type Step, type Tile } from './logic'

/*
  A build in progress: the merges made so far, the tile and sign picked, and the tiles
  left afloat. Tapping a number, a sign and another number freezes the two into one new
  tile where the first one floated.
*/

/** Where each tile floats: a merged tile takes the first one's place, the second leaves a gap that closes */
export function layout(count: number, steps: readonly Step[]): number[] {
  const order = Array.from({ length: count }, (_, i) => i)
  steps.forEach((s, i) => {
    const at = order.indexOf(s.a)
    if (at >= 0) order[at] = count + i
    order.splice(order.indexOf(s.b), 1)
  })
  return order
}

export interface Build {
  steps: Step[]
  /** The tiles left, in the order they float */
  tiles: Tile[]
  /** What each made tile was made from, by id: "75 − 3" */
  how: Map<number, string>
  picked: number | null
  sign: Op | null
  /** The tile an answer would use: the one picked if it was made, else the newest made one still afloat */
  answerTile: Tile | null
  newest: number | null
  tap: (id: number) => void
  pickSign: (op: Op) => void
  undo: () => void
  reset: () => void
  /** Whether tapping this tile now would finish a merge that works */
  canFinish: (id: number) => boolean
}

/** The tiles a list of merges leaves afloat, in place, and what each made one came from */
export function settle(numbers: readonly number[], steps: readonly Step[], ops: readonly Op[]) {
  const played = replay(numbers, steps, ops)
  const values = new Map<number, number>()
  numbers.forEach((n, i) => values.set(i, n))
  played?.made.forEach((t) => values.set(t.id, t.value))
  const how = new Map<number, string>()
  steps.forEach((s, i) => how.set(numbers.length + i, `${values.get(s.a)} ${SIGN[s.op]} ${values.get(s.b)}`))
  const tiles: Tile[] = layout(numbers.length, steps).map((id) => ({ id, value: values.get(id)! }))
  return { tiles, how }
}

/** A build in progress, from the dealt numbers and the signs in play */
export function useBuild(numbers: readonly number[], ops: readonly Op[]): Build {
  const [steps, setSteps] = useState<Step[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  const [sign, setSign] = useState<Op | null>(null)

  const { tiles, how } = useMemo(() => settle(numbers, steps, ops), [numbers, steps, ops])

  const valueOf = useCallback((id: number) => tiles.find((t) => t.id === id)?.value ?? null, [tiles])
  const newest = steps.length ? numbers.length + steps.length - 1 : null
  // Only a tile made from a merge answers: the one picked, else the newest still afloat
  const made = (id: number | null) => (id !== null && id >= numbers.length ? (tiles.find((t) => t.id === id) ?? null) : null)
  const answerTile = made(picked) ?? made(newest)

  const canFinish = (id: number) => {
    if (picked === null || sign === null || id === picked) return false
    return combine(valueOf(picked)!, sign, valueOf(id)!) !== null
  }

  const tap = (id: number) => {
    if (picked === null || id === picked) {
      // A first pick, or a second tap on the same tile to let go of it
      setPicked(id === picked ? null : id)
      setSign(null)
      play('tap')
      return
    }
    if (sign === null) {
      setPicked(id)
      play('tap')
      return
    }
    if (!canFinish(id)) return
    const next = [...steps, { a: picked, op: sign, b: id }]
    setSteps(next)
    // The new tile stays picked, so the next sign can follow straight on
    setPicked(numbers.length + next.length - 1)
    setSign(null)
    play('tap')
  }

  const pickSign = (op: Op) => {
    if (picked === null || !ops.includes(op)) return
    setSign((s) => (s === op ? null : op))
  }

  const undo = () => {
    if (sign !== null) {
      setSign(null)
      return
    }
    setSteps((s) => s.slice(0, -1))
    setPicked(null)
  }

  const reset = () => {
    setSteps([])
    setPicked(null)
    setSign(null)
  }

  return { steps, tiles, how, picked, sign, answerTile, newest, tap, pickSign, undo, reset, canFinish }
}
