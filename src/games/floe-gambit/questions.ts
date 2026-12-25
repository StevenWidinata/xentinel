import type { Depth } from '../../store/settings'
import { blob, by, dice, flipLR, images, lopsidedBlob, patternKey, turns, type Dice, type Pattern } from '../buzz-rush/tools'
import { SYMBOLS, fits, fold, netsFor, variants, views, type Cell, type Cube, type Symbol, type View } from '../fold-lines/logic'
import type { Heights } from '../three-views/logic'

/*
  The questions that earn a move, each with four choices:

  - turn: which shape is this one turned? The other three are its mirror image, turned;
  - cube: which cube does this net fold into?
  - gap: which piece fills the gap? Away from shallow the pieces are turned, never flipped;
  - blocks: how many blocks are in the stack, the hidden ones too?

  Pure and seeded, so every phone in a room asks the same.
*/

export const KINDS = ['turn', 'cube', 'gap', 'blocks'] as const
export type Kind = (typeof KINDS)[number]

export type Question =
  | { kind: 'turn'; n: number; shape: Pattern; choices: Pattern[]; answer: number }
  | { kind: 'cube'; cells: Cell[]; symbols: Symbol[]; choices: View[]; answer: number }
  /** An n by n sheet with `hole` cut out; each choice is a set of cells of an n by n grid */
  | { kind: 'gap'; n: number; hole: Pattern; choices: Pattern[]; answer: number }
  | { kind: 'blocks'; size: number; maxH: number; heights: Heights; choices: number[]; answer: number }

function deal<T>(d: Dice, right: T, wrong: readonly T[]) {
  const choices = d.shuffle([right, ...wrong])
  return { choices, answer: choices.indexOf(right) }
}

/** A shape pushed into the top left corner, so where it stands says nothing */
export function cornered(n: number, p: Pattern): Pattern {
  const x0 = Math.min(...p.map((c) => c % n))
  const y0 = Math.min(...p.map((c) => Math.floor(c / n)))
  return p.map((c) => c - y0 * n - x0).sort((a, b) => a - b)
}
const shapeOf = (n: number, p: Pattern) => patternKey(cornered(n, p))
/** One name for a shape however it is turned; its mirror image has another */
export const turnKey = (n: number, p: Pattern) => [0, 1, 2, 3].map((k) => shapeOf(n, turns(n, p, k))).sort()[0]

/** A joined shape whose eight images all differ as shapes, wherever they stand */
function oddShape(d: Dice, n: number, k: number): Pattern {
  for (;;) {
    const p = lopsidedBlob(d, n, k)
    if (new Set(images(n, p).map((q) => shapeOf(n, q))).size === 8) return p
  }
}

function turn(d: Dice, depth: Depth): Question {
  const [n, k] = by(depth, [3, 4], [4, 5], [4, 7])
  const shape = oddShape(d, n, k)
  const right = turns(n, shape, d.int(1, 3))
  const flipped = flipLR(n, shape)
  const wrong = d.shuffle([0, 1, 2, 3]).slice(0, 3).map((q) => cornered(n, turns(n, flipped, q)))
  return { kind: 'turn', n, shape: cornered(n, shape), ...deal(d, cornered(n, right), wrong) }
}

function cube(d: Dice, depth: Depth): Question {
  const cells = d.pick(variants(d.pick(netsFor(depth))))
  const symbols = d.shuffle(SYMBOLS).slice(0, 6)
  const folded: Cube = { cells, symbols, normals: fold(cells)! }
  const right = d.pick(views(folded))
  const id = (v: View) => `${v.top},${v.left},${v.right}`
  // The mirror image is the likeliest slip, so it waits until mid
  const wrong: View[] = depth === 'shallow' ? [] : [{ top: right.top, left: right.right, right: right.left }]
  const real = views(folded).map((v) => [v.top, v.left, v.right].sort().join())
  const seen = new Set([right, ...wrong].map(id))
  while (wrong.length < 3) {
    const [top, left, rightSide] = d.shuffle(symbols).slice(0, 3)
    const v = { top, left, right: rightSide }
    // At shallow a wrong cube shows two faces that can't meet; deeper ones may show the right three the wrong way round
    if (seen.has(id(v)) || fits(folded, v) || (depth === 'shallow' && real.includes([top, left, rightSide].sort().join()))) continue
    seen.add(id(v))
    wrong.push(v)
  }
  return { kind: 'cube', cells, symbols, ...deal(d, right, wrong) }
}

function gap(d: Dice, depth: Depth): Question {
  const [n, k] = by(depth, [4, 4], [5, 5], [5, 6])
  const hole = oddShape(d, n, k)
  const name = turnKey(n, hole)
  const wrong: Pattern[] = []
  const seen = new Set([name])
  const add = (p: Pattern) => {
    const id = turnKey(n, p)
    if (seen.has(id)) return
    seen.add(id)
    wrong.push(p)
  }
  if (depth === 'deep') add(flipLR(n, hole))
  while (wrong.length < 3) {
    // As many cells as the gap, so counting is not enough, and at least three quarters the same
    const p = blob(d, n, k)
    if (p.filter((c) => hole.includes(c)).length >= Math.ceil(k * 0.6)) add(p)
  }
  const shown = (p: Pattern) => cornered(n, depth === 'shallow' ? p : turns(n, p, d.int(0, 3)))
  return { kind: 'gap', n, hole, ...deal(d, shown(hole), wrong.map(shown)) }
}

/**
 * Whether the top of a stack, or a bare floe, can be seen from the front corner. Looking
 * along the diagonal, each half of it can be hidden by the stacks in front that stand tall
 * enough, and one half in sight is enough to count by
 */
export function topShows(size: number, heights: Heights, cell: number): boolean {
  const [r, c] = [Math.floor(cell / size), cell % size]
  const h = heights[cell]
  const at = (y: number, x: number) => (y < size && x < size ? heights[y * size + x] : 0)
  const clear = (dy: number, dx: number) => {
    for (let k = 1; k <= size; k++) if (at(r + k, c + k) >= h + k || at(r + k - 1 + dy, c + k - 1 + dx) >= h + k) return false
    return true
  }
  return clear(1, 0) || clear(0, 1)
}

/** Blocks with at least one face in sight */
export function blocksInSight(size: number, heights: Heights): number {
  let n = 0
  heights.forEach((h, cell) => {
    const [r, c] = [Math.floor(cell / size), cell % size]
    for (let z = 0; z < h; z++) {
      // Its top is covered by a block above; its front and right by a neighbour as tall
      const front = r + 1 < size ? heights[cell + size] : 0
      const right = c + 1 < size ? heights[cell + 1] : 0
      if (z === h - 1 || front <= z || right <= z) n++
    }
  })
  return n
}

function blocks(d: Dice, depth: Depth): Question {
  const [size, maxH, lo, hi] = by(depth, [2, 3, 5, 9], [3, 3, 9, 17], [4, 4, 18, 32])
  for (;;) {
    const heights = Array.from({ length: size * size }, () => d.int(0, maxH))
    const total = heights.reduce((a, h) => a + h, 0)
    if (total < lo || total > hi || heights.some((_, i) => !topShows(size, heights, i))) continue
    const seen = blocksInSight(size, heights)
    if (seen === total) continue
    // The answer's place first, as the choices go up in order. Below it: forgetting the hidden
    // blocks, then being one or two out; above it: one to three too many
    const answer = d.int(0, 3)
    const under = [...new Set([seen, total - 1, total - 2, total - 3])].slice(0, answer)
    const over = [total + 1, total + 2, total + 3].slice(0, 3 - answer)
    return { kind: 'blocks', size, maxH, heights, choices: [...under, total, ...over].sort((a, b) => a - b), answer }
  }
}

const MAKE: Record<Kind, (d: Dice, depth: Depth) => Question> = { turn, cube, gap, blocks }

/** The kinds in the order a duel asks them: each once before any comes again, and never twice running if there are others */
export function kindAt(seed: number, i: number, kinds: readonly Kind[]): Kind {
  const d = dice(seed)
  let last: Kind | null = null
  for (let from = 0; ; from += kinds.length) {
    const round: Kind[] = d.shuffle(kinds)
    if (round.length > 1 && round[0] === last) round.push(round.shift()!)
    if (i < from + round.length) return round[i - from]
    last = round[round.length - 1]
  }
}

/** Question i of a duel, from 0 */
export const questionAt = (depth: Depth, seed: number, i: number, kinds: readonly Kind[]): Question => MAKE[kindAt(seed, i, kinds)](dice((seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0), depth)

export const isRight = (q: Question, choice: number) => choice === q.answer
