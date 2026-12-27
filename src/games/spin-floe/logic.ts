import type { Depth } from '../../store/settings'
import { pointsFor, rng } from '../iceberg-sum/logic'

/*
  Spin Floe: a cube of numbers keeps turning, one face to the front at a time, and
  players find the face whose numbers add up highest.

  Pure and seeded like Iceberg Sum, so every phone in a room deals the same cube and,
  from the same start time, drifts it along the same path. The cube roams the sea and
  bounces off its edges; every bounce slowly turns another face toward the players, at
  a tilt that shows a neighbouring face too. The motion is the same at every depth;
  depth only sets how big the numbers are.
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

/** The longest a bounce takes to turn the next face round; a quick run of bounces turns quicker */
export const TURN_MS = 1500
/** Bounces closer together than this, as in a corner, count as one */
export const MIN_GAP_MS = 1100
/** How far the drift goes per second, in halves of the sea (the sea is 2 across) */
export const DRIFT_PER_S = 1.25
/** A full in-and-out swing toward the players and back */
export const DEPTH_PERIOD_MS = 9000
/** Time for a round: long enough for every face to come round at least twice */
export const ROUND_MS = 30000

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

/** A bounce: when it happens, and the face it turns toward the players, at what tilt */
export interface Bounce {
  at: number
  face: FaceId
  q: Quat
  /** How long the turn takes, never past the next bounce */
  turn: number
}

export interface Motion {
  /** Where the drift starts and how fast it goes, in sea halves and per ms */
  x0: number
  y0: number
  vx: number
  vy: number
  z0: number
  /** The first face, already turned to the players, and its tilt */
  q0: Quat
  bounces: Bounce[]
  /** By when every face has been turned to the players once */
  lapMs: number
}

export interface Cube {
  faces: Face[]
  /** The one heaviest face */
  winner: FaceId
  /** The order faces come to the front, repeated every lap */
  order: FaceId[]
  motion: Motion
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
    const order = tour(next)
    return { faces, winner, order, motion: makeMotion(seed, order) }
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
  const order = tour(next)
  return { faces, winner: faces.find((f) => f.sum === top)!.id, order, motion: makeMotion(seed, order) }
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

/** Rotation b, then a */
export function mul(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a
  const [bw, bx, by, bz] = b
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
  ]
}

/**
 * Back and forth between -1 and 1 like a ball between two walls: p runs on for ever,
 * and every odd whole number of it is a bounce
 */
export function bounceWave(p: number) {
  const u = (((p + 1) % 4) + 4) % 4
  return u < 2 ? u - 1 : 3 - u
}

/** How far the drift can run before the motion is worked out: well past any round, even one held up by buzzes */
const HORIZON_MS = 180000

/** A face turned to the players, then tipped a little on a slant so one of its neighbours shows */
function tilted(face: FaceId, next: () => number): Quat {
  const dir = next() * Math.PI * 2
  const deg = 10 + next() * 12
  return mul(axisAngle(Math.cos(dir), Math.sin(dir), 0, deg), facing(face))
}

/** The whole drift for a round, from its seed. Its own stream of numbers, so the faces stay as dealt */
export function makeMotion(seed: number, order: FaceId[]): Motion {
  const next = rng((seed ^ 0x5bd1e995) >>> 0)
  // A slanted heading, never close to straight across or straight up, split between the two directions
  const angle = ((25 + next() * 40) * Math.PI) / 180
  const share = Math.cos(angle) / (Math.cos(angle) + Math.sin(angle))
  const speed = DRIFT_PER_S / 1000
  const vx = speed * share * (next() < 0.5 ? -1 : 1)
  const vy = speed * (1 - share) * (next() < 0.5 ? -1 : 1)
  const x0 = next() * 1.2 - 0.6
  const y0 = next() * 1.2 - 0.6
  const z0 = next() * 4

  // Every wall the drift meets, in time order: whenever x0 + vx·t or y0 + vy·t reaches an odd number
  const hits = (p0: number, v: number) => {
    const out: number[] = []
    let k = Math.floor((p0 + (v > 0 ? 1 : -1)) / 2)
    for (;;) {
      const wall = 2 * k + 1
      const t = (wall - p0) / v
      if (t > HORIZON_MS) return out
      if (t > 0) out.push(t)
      k += v > 0 ? 1 : -1
    }
  }
  const times = [...hits(x0, vx), ...hits(y0, vy)].sort((a, b) => a - b)
  const kept: number[] = []
  for (const t of times) if (t - (kept[kept.length - 1] ?? -Infinity) >= MIN_GAP_MS) kept.push(t)

  const q0 = tilted(order[0], next)
  const bounces: Bounce[] = kept.map((at, i) => ({
    at,
    face: order[(i + 1) % order.length],
    q: tilted(order[(i + 1) % order.length], next),
    turn: Math.min(TURN_MS, ((kept[i + 1] ?? at + TURN_MS * 2) - at) * 0.85),
  }))
  const fifth = bounces[order.length - 2]
  return { x0, y0, vx, vy, z0, q0, bounces, lapMs: fifth ? fifth.at + fifth.turn : HORIZON_MS }
}

export interface SpinState {
  q: Quat
  /** The face turned to the players, or the one arriving once a turn is past halfway */
  front: FaceId
  /** 0 while a face rests, 0 to 1 through a turn */
  turn: number
  /** Where the cube is in the sea, -1 to 1 across and down, and -1 (far) to 1 (near) */
  x: number
  y: number
  z: number
}

/** Where the cube is and which way it faces, ms after the round started */
export function spinAt(cube: Pick<Cube, 'order' | 'motion'>, ms: number): SpinState {
  const t = Math.max(0, ms)
  const m = cube.motion
  const x = bounceWave(m.x0 + m.vx * t)
  const y = bounceWave(m.y0 + m.vy * t)
  const z = bounceWave(m.z0 + (4 * t) / DEPTH_PERIOD_MS)

  // The last bounce so far, by a binary search: the list is long
  let lo = 0
  let hi = m.bounces.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (m.bounces[mid].at <= t) lo = mid + 1
    else hi = mid
  }
  const k = lo - 1
  const to = k >= 0 ? m.bounces[k] : null
  const fromQ = k >= 1 ? m.bounces[k - 1].q : m.q0
  const fromFace = k >= 1 ? m.bounces[k - 1].face : cube.order[0]
  let q = to ? to.q : m.q0
  let front = to ? to.face : cube.order[0]
  let turn = 0
  if (to && t - to.at < to.turn) {
    turn = (t - to.at) / to.turn
    q = slerp(fromQ, to.q, ease(turn))
    front = turn < 0.5 ? fromFace : to.face
  }

  // A slow sway on top, so the cube is never quite still between bounces
  const sway = mul(axisAngle(0, 1, 0, 4 * Math.sin(t / 1100)), axisAngle(1, 0, 0, 3 * Math.sin(t / 1700)))
  return { q: mul(sway, q), front, turn, x, y, z }
}

/**
 * A quicker right answer scores more. The clock for speed starts once the cube has
 * shown every face, so nobody is rushed into guessing before the first lap is done.
 */
export const spinPoints = (cube: Cube, msTaken: number) =>
  pointsFor(Math.max(0, msTaken - cube.motion.lapMs), Math.max(1000, ROUND_MS - cube.motion.lapMs))

/** Is this answer right? In face mode the face is enough; in total mode its total must match too */
export function isRight(cube: Cube, mode: AnswerMode, face: FaceId, total?: number | null) {
  return pickKind(cube, mode, face, total) === 'right'
}

/** The heaviest total under the winner's */
const runnerUp = (cube: Cube) => Math.max(...cube.faces.filter((f) => f.id !== cube.winner).map((f) => f.sum))

/** The heaviest face is right, a second heaviest is close, and in total mode either needs its own total too */
export function pickKind(cube: Cube, mode: AnswerMode, face: FaceId, total?: number | null): 'right' | 'close' | 'miss' {
  const { sum } = faceOf(cube, face)
  if (mode === 'total' && total !== sum) return 'miss'
  if (face === cube.winner) return 'right'
  return sum === runnerUp(cube) ? 'close' : 'miss'
}

/** What a pick scores: the points for its speed when right, half of them when close */
export function pickPoints(cube: Cube, mode: AnswerMode, face: FaceId, total: number | null, msTaken: number) {
  const kind = pickKind(cube, mode, face, total)
  if (kind === 'miss') return 0
  const full = spinPoints(cube, msTaken)
  return kind === 'right' ? full : Math.round(full / 2)
}
