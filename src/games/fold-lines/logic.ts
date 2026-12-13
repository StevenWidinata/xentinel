import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Fold Lines: a flat cube net with a symbol on each face is up for a few seconds, then
  folds away, and one question about the folded cube follows: which face is opposite,
  whether two faces touch, which face is on top when two others are placed, or which of
  four drawn cubes it folds into. At Shallow the net stays up while you answer, and the
  which-cube question waits for Deep.

  The net folds by rolling: start from one face lying flat and roll the cube across the
  net square by square, noting which way each face points once folded. A shape of six
  squares that never puts two squares on the same side is a cube net; there are 11.

  Every symbol looks the same turned a quarter turn, so a face reads the same whichever
  way it lands, and no question depends on how a symbol is turned. Pure and seeded like
  the other games, so every phone in a room deals the same net and question.
*/

/* ---------- Symbols ---------- */

export const SYMBOLS = ['circle', 'ring', 'square', 'diamond', 'plus', 'cross', 'target', 'star'] as const
export type Symbol = (typeof SYMBOLS)[number]

/* ---------- Space ---------- */

export type Vec = readonly [number, number, number]
const neg = (v: Vec): Vec => [-v[0], -v[1], -v[2]]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const same = (a: Vec, b: Vec) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const key = (v: Vec) => v.join(',')

/* ---------- Nets ---------- */

/** A square of a net, by column and row */
export type Cell = readonly [number, number]

/** Moves a shape to start at 0, 0 and sorts its squares, so the same shape always reads the same */
function normalize(cells: readonly Cell[]): Cell[] {
  const minX = Math.min(...cells.map((c) => c[0]))
  const minY = Math.min(...cells.map((c) => c[1]))
  return cells.map(([x, y]) => [x - minX, y - minY] as Cell).sort((a, b) => a[1] - b[1] || a[0] - b[0])
}
const shapeKey = (cells: readonly Cell[]) => normalize(cells).map((c) => c.join(':')).join('|')

/** The eight ways to turn or flip a shape */
export function variants(cells: readonly Cell[]): Cell[][] {
  const out: Cell[][] = []
  const seen = new Set<string>()
  for (let flip = 0; flip < 2; flip++)
    for (let turn = 0; turn < 4; turn++) {
      const v = cells.map(([x, y]) => {
        let [a, b] = flip ? [-x, y] : [x, y]
        for (let i = 0; i < turn; i++) [a, b] = [-b, a]
        return [a, b] as Cell
      })
      const k = shapeKey(v)
      if (!seen.has(k)) {
        seen.add(k)
        out.push(normalize(v))
      }
    }
  return out
}

/**
 * Folds a shape: rolls a cube from the first square across the rest, and gives the side
 * each square ends up on, as the outward direction of that side. Null when two squares
 * would land on the same side, so the shape is not a cube net.
 *
 * The first square faces you, printed side out, as the net lies on the screen; the rest
 * fold away from you, so every symbol ends up outside, the right way round. Each square
 * keeps which way its east and north edges point once folded: stepping east over an
 * edge, the next square faces where east pointed, and its own east edge points back,
 * away from where the square before faced.
 */
export function fold(cells: readonly Cell[]): Vec[] | null {
  const at = new Map(cells.map((c, i) => [c.join(':'), i]))
  const normals: (Vec | null)[] = cells.map(() => null)
  const frames: { e: Vec; n: Vec }[] = []
  normals[0] = [0, 0, 1]
  frames[0] = { e: [1, 0, 0], n: [0, 1, 0] }
  const queue = [0]
  while (queue.length) {
    const i = queue.shift()!
    const [x, y] = cells[i]
    const nrm = normals[i]!
    const { e, n } = frames[i]
    // East, west, north (up the screen), south
    const steps: [number, number, Vec, { e: Vec; n: Vec }][] = [
      [1, 0, e, { e: neg(nrm), n }],
      [-1, 0, neg(e), { e: nrm, n }],
      [0, -1, n, { e, n: neg(nrm) }],
      [0, 1, neg(n), { e, n: nrm }],
    ]
    for (const [dx, dy, face, frame] of steps) {
      const j = at.get(`${x + dx}:${y + dy}`)
      if (j === undefined || normals[j]) continue
      normals[j] = face
      frames[j] = frame
      queue.push(j)
    }
  }
  if (normals.some((v) => !v)) return null
  const sides = new Set(normals.map((v) => key(v!)))
  return sides.size === cells.length ? (normals as Vec[]) : null
}

/** Every shape of six joined squares, each once, however it is turned */
function hexominoes(): Cell[][] {
  let level = new Map<string, Cell[]>([['0:0', [[0, 0]]]])
  for (let size = 1; size < 6; size++) {
    const next = new Map<string, Cell[]>()
    for (const cells of level.values()) {
      const taken = new Set(cells.map((c) => c.join(':')))
      for (const [x, y] of cells)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const c: Cell = [x + dx, y + dy]
          if (taken.has(c.join(':'))) continue
          const grown = normalize([...cells, c])
          next.set(shapeKey(grown), grown)
        }
    }
    level = next
  }
  // One of each, whichever way round
  const out = new Map<string, Cell[]>()
  for (const cells of level.values()) {
    const k = variants(cells).map(shapeKey).sort()[0]
    if (!out.has(k)) out.set(k, cells)
  }
  return [...out.values()]
}

/** The 11 cube nets, each in one standard position */
export const NETS: Cell[][] = hexominoes()
  .filter((cells) => fold(cells))
  .sort((a, b) => shapeKey(a).localeCompare(shapeKey(b)))

/** Whether a net has four squares in a straight row: the six easiest to picture */
export const hasRowOfFour = (cells: readonly Cell[]) =>
  variants(cells).some((v) => {
    const rows = new Map<number, number[]>()
    for (const [x, y] of v) rows.set(y, [...(rows.get(y) ?? []), x])
    return [...rows.values()].some((xs) => xs.length === 4 && Math.max(...xs) - Math.min(...xs) === 3)
  })

/* ---------- Depth ---------- */

/** How long the net stays up before it folds away, in milliseconds. Shallow has no study: the net never goes */
export const STUDY_MS: Record<Depth, number> = { shallow: 0, mid: 15000, deep: 9000 }

/** At Shallow the net stays on the water while you answer, so you fold it by looking, not from memory */
export const netStays = (depth: Depth) => depth === 'shallow'

/** Which nets a depth deals from: shallow keeps to the six with a row of four */
export const netsFor = (depth: Depth) => (depth === 'shallow' ? NETS.filter(hasRowOfFour) : NETS)

/* ---------- Options ---------- */

export const KINDS = ['opposite', 'touch', 'top', 'cube'] as const
export type Kind = (typeof KINDS)[number]
const LETTER: Record<Kind, string> = { opposite: 'o', touch: 't', top: 'p', cube: 'c' }

/** Seconds to answer once the net folds away */
export const TIME_CHOICES = [15, 20, 30] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 20

/** Kinds asked only at Deep: picking the right drawn cube is the hardest */
export const DEEP_ONLY: readonly Kind[] = ['cube']
export const kindPlays = (depth: Depth, k: Kind) => depth === 'deep' || !DEEP_ONLY.includes(k)

export const ROUND_CHOICES = [5, 8, 10] as const
export const DEFAULT_ROUNDS = 8

export interface FoldOptions {
  kinds: Kind[]
  time: Time
}

export const DEFAULT_OPTIONS: FoldOptions = { kinds: [...KINDS], time: DEFAULT_TIME }

/** "otpc": the kinds in a short, fixed order */
export const kindsKey = (kinds: readonly Kind[]) =>
  KINDS.filter((k) => kinds.includes(k))
    .map((k) => LETTER[k])
    .join('')

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults; there is always at least one kind */
export function readFoldOptions(raw: Partial<Record<string, string | null>> | undefined): FoldOptions {
  const k = raw?.kinds
  const kinds = k && /^[otpc]{1,4}$/.test(k) ? KINDS.filter((x) => k.includes(LETTER[x])) : [...KINDS]
  const n = Number(raw?.time)
  return {
    kinds: kinds.length ? kinds : [...KINDS],
    time: raw?.time && (TIME_CHOICES as readonly number[]).includes(n) ? (n as Time) : DEFAULT_TIME,
  }
}

export const writeFoldOptions = (o: FoldOptions): Record<string, string> => ({ kinds: kindsKey(o.kinds), time: String(o.time) })

/** The choices as they play at a depth: kinds that wait for Deep drop out, and if none is left, every kind that plays comes on */
export function playable(depth: Depth, o: FoldOptions): FoldOptions {
  const kinds = o.kinds.filter((k) => kindPlays(depth, k))
  return { ...o, kinds: kinds.length ? kinds : KINDS.filter((k) => kindPlays(depth, k)) }
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- The folded cube ---------- */

export interface Cube {
  /** The net as dealt: its squares, and the symbol on each */
  cells: Cell[]
  symbols: Symbol[]
  /** Where each square's side faces once folded, by square */
  normals: Vec[]
}

const sideOf = (cube: Cube, s: Symbol): Vec => cube.normals[cube.symbols.indexOf(s)]
const symbolAt = (cube: Cube, v: Vec): Symbol => cube.symbols[cube.normals.findIndex((n) => same(n, v))]

export const oppositeOf = (cube: Cube, s: Symbol): Symbol => symbolAt(cube, neg(sideOf(cube, s)))
export const touch = (cube: Cube, a: Symbol, b: Symbol) => a !== b && dot(sideOf(cube, a), sideOf(cube, b)) === 0

/** With one face toward you and a touching one on your right, the face on top */
export function onTop(cube: Cube, front: Symbol, right: Symbol): Symbol {
  return symbolAt(cube, cross(sideOf(cube, front), sideOf(cube, right)))
}

/**
 * A drawn cube shows three faces round one corner: top, front left, front right. It can
 * be this cube only if the three all touch and go round the corner the right way: the
 * front left face is the one toward you, the front right the one on your right, as in onTop
 */
export interface View {
  top: Symbol
  left: Symbol
  right: Symbol
}
export function fits(cube: Cube, v: View): boolean {
  const [t, l, r] = [sideOf(cube, v.top), sideOf(cube, v.left), sideOf(cube, v.right)]
  return dot(t, l) === 0 && dot(t, r) === 0 && dot(l, r) === 0 && same(cross(l, r), t)
}

/** All 24 ways the cube can be drawn */
export function views(cube: Cube): View[] {
  const out: View[] = []
  for (const top of cube.symbols)
    for (const left of cube.symbols)
      for (const right of cube.symbols) {
        const v = { top, left, right }
        if (fits(cube, v)) out.push(v)
      }
  return out
}

/* ---------- Dealing ---------- */

export type Question =
  | { kind: 'opposite'; of: Symbol; choices: Symbol[]; answer: Symbol }
  | { kind: 'touch'; a: Symbol; b: Symbol; choices: ['yes', 'no']; answer: 'yes' | 'no' }
  | { kind: 'top'; front: Symbol; right: Symbol; choices: Symbol[]; answer: Symbol }
  | { kind: 'cube'; choices: View[]; answer: number }

export interface Round {
  cube: Cube
  question: Question
}

/** Deals a net and one question from a seed: the same seed, depth and choices give the same round on every phone */
export function makeRound(depth: Depth, seed: number, o: FoldOptions = DEFAULT_OPTIONS): Round {
  const r = rng(seed)
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)]
  const shuffle = <T,>(list: readonly T[]): T[] => {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }

  // A net, turned or flipped any way, with six of the eight symbols on it
  const cells = pick(variants(pick(netsFor(depth))))
  const symbols = shuffle(SYMBOLS).slice(0, 6)
  const cube: Cube = { cells, symbols, normals: fold(cells)! }

  const kind = pick(playable(depth, o).kinds)
  let question: Question
  if (kind === 'opposite') {
    const of = pick(symbols)
    question = { kind, of, choices: shuffle(symbols.filter((s) => s !== of)), answer: oppositeOf(cube, of) }
  } else if (kind === 'touch') {
    // Half the time a pair that touches, half a pair that faces each other
    const a = pick(symbols)
    const yes = r() < 0.5
    const b = yes ? pick(symbols.filter((s) => touch(cube, a, s))) : oppositeOf(cube, a)
    question = { kind, a, b, choices: ['yes', 'no'], answer: yes ? 'yes' : 'no' }
  } else if (kind === 'top') {
    const front = pick(symbols)
    const right = pick(symbols.filter((s) => touch(cube, front, s)))
    question = { kind, front, right, choices: shuffle(symbols.filter((s) => s !== front && s !== right)), answer: onTop(cube, front, right) }
  } else {
    // One true drawing; its mirror, which shows the same three faces the wrong way round; and two more that cannot be
    const real = pick(views(cube))
    const mirror: View = { top: real.top, left: real.right, right: real.left }
    const wrong: View[] = []
    const seen = new Set([real, mirror].map((v) => `${v.top}${v.left}${v.right}`))
    while (wrong.length < 2) {
      const [top, left, right] = shuffle(symbols).slice(0, 3)
      const v = { top, left, right }
      const k = `${top}${left}${right}`
      if (fits(cube, v) || seen.has(k)) continue
      seen.add(k)
      wrong.push(v)
    }
    const choices = shuffle([real, mirror, ...wrong])
    question = { kind, choices, answer: choices.indexOf(real) }
  }
  return { cube, question }
}

/** Every answer a question offers, as they travel: symbols, yes and no, or the cubes by number */
export const choiceIds = (q: Question): string[] => (q.kind === 'cube' ? q.choices.map((_, i) => String(i)) : [...q.choices])

/** The answer as it travels and is checked: a symbol, yes or no, or which cube by number */
export const answerOf = (q: Question): string => String(q.answer)
export const isRight = (q: Question, given: string) => given === answerOf(q)

/* ---------- Scoring ---------- */

export const POINTS = 10
/** The most a right answer in a room can add for speed */
export const ROOM_BONUS = 3

/** In a room, a right answer adds up to 3 more the sooner it lands */
export function roomPoints(right: boolean, msTaken: number, answerMs: number): number {
  if (!right) return 0
  const share = Math.max(0, Math.min(1, 1 - msTaken / answerMs))
  return POINTS + Math.round(ROOM_BONUS * share)
}
