import type { Depth } from '../../store/settings'
import { NETS, SYMBOLS, fold, hasRowOfFour, oppositeOf, variants, type Cube } from '../fold-lines/logic'
import {
  DIRS,
  by,
  clockTime,
  flipLR,
  flipTB,
  fourOf,
  grid,
  images,
  level,
  lopsidedBlob,
  nudge,
  num,
  patternKey,
  sym,
  text,
  txt,
  typed,
  turns,
  word,
  type Dir,
  type Maker,
  type Pattern,
  type Token,
} from './tools'

/*
  Spatial: shapes turned and flipped, cube nets, compass turns, routes on a grid, clock
  faces and dice. Shapes, directions and times are picked from four; angles and dice
  totals are typed.
*/

/** Whether any mirror line, straight or diagonal, maps a pattern onto itself */
export const anyMirrorLine = (n: number, p: Pattern) => images(n, p).slice(4).some((q) => patternKey(q) === patternKey(p))

const dirWord = (v: Dir) => word(`dir.${v}`)
const dirAfter = (from: Dir, eighths: number) => DIRS[(((DIRS.indexOf(from) + eighths) % 8) + 8) % 8]

/** A grid size and how many squares a depth's shapes have */
const shapeSize = (depth: Depth) => by(depth, [3, 4], [4, 5], [4, 6])

export const SPATIAL: Maker[] = [
  {
    id: 'turn',
    kind: 'spatial',
    make(d, depth) {
      const [n, k] = shapeSize(depth)
      const p = lopsidedBlob(d, n, k)
      const L = level(depth)
      // Easy turns it halfway; medium a quarter clockwise; hard a quarter either way
      const quarters = L === 0 ? 2 : L === 1 ? 1 : d.pick([1, 3])
      const answer = turns(n, p, quarters)
      const others = [flipLR(n, answer), flipTB(n, answer), ...[1, 2, 3].filter((q) => q !== quarters).map((q) => turns(n, p, q))]
      return {
        text: text(quarters === 2 ? 'buzz.q.turnHalf' : quarters === 1 ? 'buzz.q.turnRight' : 'buzz.q.turnLeft'),
        show: [[grid(n, p)]],
        answer: fourOf(d, grid(n, answer), d.shuffle(others).map((q) => grid(n, q))),
      }
    },
  },
  {
    id: 'mirror',
    kind: 'spatial',
    make(d, depth) {
      const [n, k] = shapeSize(depth)
      const p = lopsidedBlob(d, n, k)
      const sideways = level(depth) < 2 || d.chance(0.5)
      const answer = sideways ? flipLR(n, p) : flipTB(n, p)
      const others = [turns(n, p, 1), turns(n, p, 2), turns(n, p, 3), sideways ? flipTB(n, p) : flipLR(n, p)]
      return {
        text: text(sideways ? 'buzz.q.mirrorSide' : 'buzz.q.mirrorWater'),
        show: [[grid(n, p)]],
        answer: fourOf(d, grid(n, answer), d.shuffle(others).map((q) => grid(n, q))),
      }
    },
  },
  {
    // Three are the same shape turned; one is its mirror image
    id: 'oddTurn',
    kind: 'spatial',
    make(d, depth) {
      const [n, k] = shapeSize(depth)
      const p = lopsidedBlob(d, n, k)
      const same = d.shuffle([0, 1, 2, 3]).slice(0, 3).map((q) => turns(n, p, q))
      const odd = turns(n, flipLR(n, p), d.int(0, 3))
      return { text: text('buzz.q.oddTurn'), answer: fourOf(d, grid(n, odd), same.map((q) => grid(n, q))) }
    },
  },
  {
    // The shape itself turned, among three mirror images
    id: 'sameShape',
    kind: 'spatial',
    make(d, depth) {
      const [n, k] = shapeSize(depth)
      const p = lopsidedBlob(d, n, k)
      const answer = turns(n, p, d.int(1, 3))
      const mirrored = d.shuffle([0, 1, 2, 3]).map((q) => turns(n, flipLR(n, p), q))
      return { text: text('buzz.q.sameShape'), show: [[grid(n, p)]], answer: fourOf(d, grid(n, answer), mirrored.map((q) => grid(n, q))) }
    },
  },
  {
    // One shape folds onto itself along a line; the other three don't along any
    id: 'symmetry',
    kind: 'spatial',
    make(d, depth) {
      const n = by(depth, 3, 4, 5)
      const k = by(depth, 4, 6, 8)
      // Build a shape from its left half and its mirror, then maybe stand it on its side
      let sym_: Pattern
      do {
        const cells = new Set<number>()
        for (let y = 0; y < n; y++)
          for (let x = 0; x < Math.ceil(n / 2); x++)
            if (d.chance(0.45)) {
              cells.add(y * n + x)
              cells.add(y * n + (n - 1 - x))
            }
        sym_ = turns(n, [...cells], d.pick([0, 1]))
      } while (sym_.length < 3 || sym_.length > n * n - 3)
      const others = new Map<string, Token>()
      while (others.size < 3) {
        const q = d.distinct(k, 0, n * n - 1)
        if (!anyMirrorLine(n, q)) others.set(patternKey(q), grid(n, q))
      }
      return { text: text('buzz.q.symmetry'), answer: fourOf(d, grid(n, sym_), [...others.values()]) }
    },
  },
  {
    id: 'overlay',
    kind: 'spatial',
    make(d, depth) {
      const n = by(depth, 3, 4, 4)
      const k = by(depth, 3, 4, 5)
      for (;;) {
        const a = d.distinct(k, 0, n * n - 1)
        const b = d.distinct(k, 0, n * n - 1)
        const both = a.filter((c) => b.includes(c))
        const union = [...new Set([...a, ...b])]
        const onlyOne = union.filter((c) => !both.includes(c))
        // They must overlap a little, and not be the same
        if (both.length === 0 || both.length === k) continue
        const xor = level(depth) === 2 && d.chance(0.5)
        const answer = xor ? onlyOne : union
        const others = [xor ? union : onlyOne, both, nudge(d, n, answer), nudge(d, n, answer), a, b]
        return {
          text: text(xor ? 'buzz.q.overlayOnce' : 'buzz.q.overlay'),
          show: [[grid(n, a), txt('+'), grid(n, b)]],
          answer: fourOf(d, grid(n, answer), others.filter((q) => q.length).map((q) => grid(n, q))),
        }
      }
    },
  },
  {
    id: 'net',
    kind: 'spatial',
    make(d, depth) {
      const pool = level(depth) === 0 ? NETS.filter(hasRowOfFour) : NETS
      const cells = d.pick(variants(d.pick(pool)))
      const symbols = d.shuffle(SYMBOLS).slice(0, 6)
      const cube: Cube = { cells, symbols, normals: fold(cells)! }
      const of = d.pick(symbols)
      const answer = oppositeOf(cube, of)
      return {
        text: text('buzz.q.netOpposite'),
        show: [[{ t: 'net', cells, symbols }], [sym(of)]],
        answer: fourOf(d, sym(answer), d.shuffle(symbols.filter((s) => s !== of && s !== answer)).map((s) => sym(s))),
      }
    },
  },
  {
    // Face a way, then follow some turns
    id: 'facing',
    kind: 'spatial',
    make(d, depth) {
      const L = level(depth)
      const start = L === 2 ? d.pick(DIRS) : d.pick(['n', 'e', 's', 'w'] as const)
      const moves: [string, number][] = [
        ['right', 2],
        ['left', -2],
      ]
      if (L > 0) moves.push(['back', 4])
      if (L === 2) moves.push(['halfRight', 1], ['halfLeft', -1])
      const list = Array.from({ length: d.int(by(depth, 2, 3, 4), by(depth, 3, 4, 5)) }, () => d.pick(moves))
      const end = dirAfter(start, list.reduce((s, [, e]) => s + e, 0))
      const near = L === 2 ? [1, -1, 2, -2, 4].map((e) => dirAfter(end, e)) : [2, -2, 4].map((e) => dirAfter(end, e))
      return {
        text: text('buzz.q.facing', { dir: { word: `dir.${start}` } }),
        show: [list.map(([m]) => word(`turn.${m}`))],
        answer: fourOf(d, dirWord(end), near.map(dirWord)),
      }
    },
  },
  {
    id: 'compass',
    kind: 'spatial',
    make(d, depth) {
      const L = level(depth)
      if (L === 0 && d.chance(0.5)) {
        const from = d.pick(DIRS)
        const end = dirAfter(from, 4)
        return { text: text('buzz.q.opposite', { dir: { word: `dir.${from}` } }), answer: fourOf(d, dirWord(end), [2, -2, 1, -1].map((e) => dirWord(dirAfter(end, e)))) }
      }
      // Easy turns a quarter from a main point; medium any of the main turns from anywhere; hard by eighths
      const from = L === 0 ? d.pick(['n', 'e', 's', 'w'] as const) : d.pick(DIRS)
      const eighths = L === 0 ? 2 : L === 1 ? d.pick([2, 4, 6]) : d.pick([1, 3, 5, 7, 2, 6])
      const clockwise = d.chance(0.5)
      const end = dirAfter(from, clockwise ? eighths : -eighths)
      // Turning the other way round is the likeliest slip
      const near = [dirAfter(from, clockwise ? -eighths : eighths), dirAfter(end, 1), dirAfter(end, -1), dirAfter(end, 2), dirAfter(end, -2)]
      return {
        text: text(clockwise ? 'buzz.q.turnDegCw' : 'buzz.q.turnDegCcw', { dir: { word: `dir.${from}` }, deg: eighths * 45 }),
        answer: fourOf(d, dirWord(end), near.map(dirWord)),
      }
    },
  },
  {
    // Follow arrows across a grid from the dot
    id: 'path',
    kind: 'spatial',
    make(d, depth) {
      const n = by(depth, 4, 5, 5)
      const steps = by(depth, 2, 3, 4)
      const vec: Record<'n' | 'e' | 's' | 'w', [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }
      for (;;) {
        let [x, y] = [d.int(0, n - 1), d.int(0, n - 1)]
        const start = y * n + x
        const moves: { v: 'n' | 'e' | 's' | 'w'; k: number }[] = []
        let ok = true
        for (let i = 0; i < steps; i++) {
          const v = d.pick(['n', 'e', 's', 'w'] as const)
          const k = d.int(1, n - 2)
          const [nx, ny] = [x + vec[v][0] * k, y + vec[v][1] * k]
          if (nx < 0 || ny < 0 || nx >= n || ny >= n || (moves.length && moves[moves.length - 1].v === v)) {
            ok = false
            break
          }
          ;[x, y] = [nx, ny]
          moves.push({ v, k })
        }
        const end = y * n + x
        if (!ok || end === start) continue
        // Slips: a move the wrong way, one square short or long, or stopping a move early
        const near: number[] = []
        const walk = (change: (m: { v: 'n' | 'e' | 's' | 'w'; k: number }, i: number) => { v: 'n' | 'e' | 's' | 'w'; k: number }) => {
          let [px, py] = [start % n, Math.floor(start / n)]
          moves.forEach((m, i) => {
            const c = change(m, i)
            px += vec[c.v][0] * c.k
            py += vec[c.v][1] * c.k
          })
          if (px >= 0 && py >= 0 && px < n && py < n) near.push(py * n + px)
        }
        const back = { n: 's', s: 'n', e: 'w', w: 'e' } as const
        for (let i = 0; i < steps; i++) {
          walk((m, j) => (j === i ? { v: back[m.v], k: m.k } : m))
          walk((m, j) => (j === i ? { v: m.v, k: m.k + 1 } : m))
          walk((m, j) => (j === i ? { v: m.v, k: m.k - 1 } : m))
        }
        const choices = d.shuffle([...new Set(near)].filter((c) => c !== end && c !== start))
        if (choices.length < 3) continue
        return {
          text: text('buzz.q.path'),
          show: [[grid(n, [], start)], moves.map(({ v, k }): Token => ({ t: 'arrow', v, n: k }))],
          answer: fourOf(d, grid(n, [], end), choices.map((c) => grid(n, [], c))),
        }
      }
    },
  },
  {
    id: 'clock',
    kind: 'spatial',
    make(d, depth) {
      const L = level(depth)
      // Easy reads it; medium reads it or, on the quarter hours, sees it in a mirror; hard always the mirror
      const mirror = L === 2 || (L === 1 && d.chance(0.5))
      const step = L === 1 && mirror ? 15 : 5
      const t = d.int(1, 12) * 60 + step * d.int(0, 60 / step - 1)
      const [h, m] = [Math.floor(t / 60) % 12 || 12, t % 60]
      const swapped = (m / 5 || 12) * 60 + (h % 12) * 5
      if (!mirror) {
        // Reading the hands the wrong way round, or an hour off
        const others = [swapped, t + 60, t - 60, t + 30].map(clockTime)
        return { text: text('buzz.q.readClock'), show: [[{ t: 'clock', h, m }]], answer: fourOf(d, txt(clockTime(t)), others.map(txt)) }
      }
      // Seen in a mirror: the hands sit where the real time's would be flipped side to side
      const seen = 720 - (t % 720)
      const others = [seen, t + 60, t - 60, seen + 60, t + 30].map(clockTime)
      return { text: text('buzz.q.mirrorClock'), show: [[{ t: 'clock', h, m, mirror: true }]], answer: fourOf(d, txt(clockTime(t)), others.map(txt)) }
    },
  },
  {
    // The smaller angle between a clock's hands
    id: 'angle',
    kind: 'spatial',
    make(d, depth) {
      const L = level(depth)
      // The hour hand moves half a degree a minute, so an even number of minutes keeps it whole
      const h = d.int(1, 12)
      const m = L === 0 ? 0 : L === 1 ? d.pick([0, 20, 30, 40]) : 2 * d.int(0, 29)
      const raw = Math.abs(30 * (h % 12) - 5.5 * m)
      const angle = Math.min(raw, 360 - raw)
      return { text: text('buzz.q.angle'), show: [[{ t: 'clock', h, m }]], answer: typed(angle) }
    },
  },
  {
    // Opposite faces of a dice add up to 7
    id: 'dice',
    kind: 'spatial',
    make(d, depth) {
      const L = level(depth)
      // One face from each of the three opposite pairs
      const faces = [1, 2, 3].map((p) => (d.chance(0.5) ? p : 7 - p))
      const [a, b, c] = d.shuffle(faces)
      if (d.chance(0.5)) {
        // A few dice side by side: their bottoms are 7 each, less their tops
        const tops = Array.from({ length: L + 2 }, () => d.int(1, 6))
        return { text: text('buzz.q.diceTops'), show: [tops.map(num)], answer: typed(7 * tops.length - tops.reduce((s, x) => s + x, 0)) }
      }
      if (L === 0) return { text: text('buzz.q.diceBottom', { a }), answer: typed(7 - a) }
      if (L === 1) return { text: text('buzz.q.diceTwo', { a, b }), answer: typed(14 - a - b) }
      return { text: text('buzz.q.diceThree', { a, b, c }), answer: typed(21 - a - b - c) }
    },
  },
]
