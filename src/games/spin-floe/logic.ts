import type { Depth } from '../../store/settings'
import { pointsFor, rng } from '../iceberg-sum/logic'

/*
  Spin Floe: a cube of numbers keeps turning, one face to the front at a time, and
  players find the face whose numbers add up highest.

  Pure and seeded like Iceberg Sum, so every phone in a room deals the same cube and,
  from the same start time, shows the same face at the same moment. The spin is the
  same at every depth; depth only sets how big the numbers are.
*/

/** The six faces, named by the shape each one carries */
export type FaceId = 'circle' | 'triangle' | 'square' | 'diamond' | 'star' | 'cross'
export const FACES: readonly FaceId[] = ['circle', 'triangle', 'square', 'diamond', 'star', 'cross']

/** Where each face sits on the cube, and so where it lands when the cube unfolds */
export type Side = 'front' | 'right' | 'back' | 'left' | 'top' | 'bottom'
export const SIDE: Record<FaceId, Side> = {
  circle: 'front',
  triangle: 'right',
  square: 'back',
  diamond: 'left',
  star: 'top',
  cross: 'bottom',
}
const OPPOSITE: Record<Side, Side> = { front: 'back', back: 'front', left: 'right', right: 'left', top: 'bottom', bottom: 'top' }

export const PER_CHOICES = [3, 4, 6, 9] as const
export type Per = (typeof PER_CHOICES)[number]
export const DEFAULT_PER: Per = 4
export type AnswerMode = 'face' | 'total'
export const DEFAULT_ANSWER: AnswerMode = 'face'

/** Number sizes by depth, inclusive */
export const RANGE: Record<Depth, [number, number]> = {
  shallow: [1, 9],
  mid: [1, 20],
  deep: [1, 50],
}

export const ROUND_CHOICES = [5, 8, 10] as const
export const DEFAULT_ROUNDS = 5

/** How long a face rests facing the players, and how long the turn to the next one takes */
export const DWELL_MS = 1600
export const TURN_MS = 600
export const STEP_MS = DWELL_MS + TURN_MS
/** One lap shows every face once */
export const LAP_MS = STEP_MS * FACES.length
/** Time for a round: a little over two laps */
export const ROUND_MS = 30000
/** Time a player who buzzed on a shared device has to answer */
export const TYPE_MS = 10000

/* ---------- Options ---------- */

export interface SpinOptions {
  per: Per
  answer: AnswerMode
}

export function readSpinOptions(raw: Partial<Record<string, string | null>> | undefined): SpinOptions {
  const per = Number(raw?.per)
  return {
    per: (PER_CHOICES as readonly number[]).includes(per) ? (per as Per) : DEFAULT_PER,
    answer: raw?.answer === 'total' ? 'total' : DEFAULT_ANSWER,
  }
}

/* ---------- Dealing a cube ---------- */

export interface Face {
  id: FaceId
  nums: number[]
  sum: number
}

export interface Cube {
  faces: Face[]
  /** The one heaviest face */
  winner: FaceId
  /** The order faces come to the front, repeated every lap */
  order: FaceId[]
}

/**
 * Deals six faces with exactly one heaviest. The runner-up is kept close (within about
 * a third of a number's size), so the answer takes adding up rather than a glance.
 */
export function makeCube(depth: Depth, seed: number, per: Per): Cube {
  const [lo, hi] = RANGE[depth]
  const closeEnough = Math.max(2, Math.ceil(hi / 3))
  for (let attempt = 0; attempt < 400; attempt++) {
    const next = rng((seed + Math.imul(attempt, 0x9e3779b9)) >>> 0)
    const between = (a: number, b: number) => a + Math.floor(next() * (b - a + 1))
    const faces: Face[] = FACES.map((id) => {
      const nums = Array.from({ length: per }, () => between(lo, hi))
      return { id, nums, sum: nums.reduce((a, b) => a + b, 0) }
    })
    const sums = faces.map((f) => f.sum).sort((a, b) => b - a)
    const gap = sums[0] - sums[1]
    if (gap < 1 || gap > closeEnough) continue
    const winner = faces.find((f) => f.sum === sums[0])!.id
    return { faces, winner, order: tour(next) }
  }
  // Never reached in the tests; a cube that is plainly won still plays
  const next = rng(seed)
  const faces: Face[] = FACES.map((id, i) => {
    const nums = Array.from({ length: per }, (_, k) => Math.min(hi, lo + ((i + k) % (hi - lo + 1))))
    return { id, nums, sum: nums.reduce((a, b) => a + b, 0) }
  })
  faces[0].nums[0] = hi
  faces[0].sum = faces[0].nums.reduce((a, b) => a + b, 0)
  const top = Math.max(...faces.map((f) => f.sum))
  return { faces, winner: faces.find((f) => f.sum === top)!.id, order: tour(next) }
}

/** A shuffled lap in which no face is followed by the one on its far side, so every turn is a quarter turn */
function tour(next: () => number): FaceId[] {
  for (;;) {
    const order = [...FACES]
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    const ok = order.every((f, i) => OPPOSITE[SIDE[f]] !== SIDE[order[(i + 1) % order.length]])
    if (ok) return order
  }
}

export const faceOf = (cube: Cube, id: FaceId) => cube.faces.find((f) => f.id === id)!

/* ---------- The spin ---------- */

/** A rotation as a unit quaternion [w, x, y, z] */
export type Quat = [number, number, number, number]

const axisAngle = (x: number, y: number, z: number, deg: number): Quat => {
  const h = (deg * Math.PI) / 360
  const s = Math.sin(h)
  return [Math.cos(h), x * s, y * s, z * s]
}

/** How each side is placed on the cube, the same rotations the CSS uses */
export const PLACE: Record<Side, { css: string; q: Quat }> = {
  front: { css: 'rotateY(0deg)', q: [1, 0, 0, 0] },
  right: { css: 'rotateY(90deg)', q: axisAngle(0, 1, 0, 90) },
  back: { css: 'rotateY(180deg)', q: axisAngle(0, 1, 0, 180) },
  left: { css: 'rotateY(-90deg)', q: axisAngle(0, 1, 0, -90) },
  top: { css: 'rotateX(90deg)', q: axisAngle(1, 0, 0, 90) },
  bottom: { css: 'rotateX(-90deg)', q: axisAngle(1, 0, 0, -90) },
}

/** The cube's rotation that brings a face to the front, upright: the inverse of its placement */
export const facing = (id: FaceId): Quat => {
  const [w, x, y, z] = PLACE[SIDE[id]].q
  return [w, -x, -y, -z]
}

export function slerp(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  let bb = b
  if (dot < 0) {
    dot = -dot
    bb = [-b[0], -b[1], -b[2], -b[3]]
  }
  if (dot > 0.9995) {
    const q = a.map((v, i) => v + (bb[i] - v) * t) as Quat
    const n = Math.hypot(...q)
    return q.map((v) => v / n) as Quat
  }
  const th = Math.acos(dot)
  const s = Math.sin(th)
  const wa = Math.sin((1 - t) * th) / s
  const wb = Math.sin(t * th) / s
  return a.map((v, i) => v * wa + bb[i] * wb) as Quat
}

/** As a CSS rotate3d() */
export function toCss([w, x, y, z]: Quat) {
  const angle = 2 * Math.acos(Math.max(-1, Math.min(1, w)))
  const s = Math.sqrt(1 - w * w)
  if (s < 1e-6) return 'rotate3d(0, 1, 0, 0rad)'
  return `rotate3d(${(x / s).toFixed(5)}, ${(y / s).toFixed(5)}, ${(z / s).toFixed(5)}, ${angle.toFixed(5)}rad)`
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

export interface SpinState {
  q: Quat
  /** The face at the front, or the one arriving once a turn is past halfway */
  front: FaceId
  /** 0 while a face rests, 0 to 1 through a turn */
  turn: number
}

/** Where the cube is at a moment of the round, ms after it started */
export function spinAt(order: FaceId[], ms: number): SpinState {
  const k = Math.floor(Math.max(0, ms) / STEP_MS)
  const within = Math.max(0, ms) - k * STEP_MS
  const from = order[k % order.length]
  const to = order[(k + 1) % order.length]
  if (within < DWELL_MS) return { q: facing(from), front: from, turn: 0 }
  const turn = (within - DWELL_MS) / TURN_MS
  return { q: slerp(facing(from), facing(to), ease(turn)), front: turn < 0.5 ? from : to, turn }
}

/**
 * A quicker right answer scores more. The clock for speed starts once the cube has
 * shown every face, so nobody is rushed into guessing before the first lap is done.
 */
export const spinPoints = (msTaken: number) => pointsFor(Math.max(0, msTaken - LAP_MS), ROUND_MS - LAP_MS)

/** Is this answer right? In face mode the face is enough; in total mode its total must match too */
export function isRight(cube: Cube, mode: AnswerMode, face: FaceId, total?: number | null) {
  if (face !== cube.winner) return false
  return mode === 'face' || total === faceOf(cube, face).sum
}
