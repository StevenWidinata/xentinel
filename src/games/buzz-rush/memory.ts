import type { Depth } from '../../store/settings'
import { SYMBOLS, type Symbol as Glyph } from '../fold-lines/logic'
import {
  COLOURS,
  DIRS,
  by,
  flashMs,
  fourOf,
  grid,
  level,
  nudge,
  num,
  patternKey,
  sym,
  tokenKey,
  text,
  txt,
  typed,
  word,
  type Dice,
  type Dir,
  type Maker,
  type Token,
} from './tools'

/*
  Memory flash. Something is up for a few seconds, then hides, and only then does the
  question appear: nobody can look back. Depth sets how many items there are and how
  long they stay.
*/

const flash = (depth: Depth, lines: Token[][], items = lines.flat().length) => ({ lines, ms: flashMs(depth, items) })

const glyphs = (d: Dice, n: number) => d.shuffle(SYMBOLS).slice(0, n)
const ordinalWord = (n: number) => ({ word: `ord.${n}` })

export const MEMORY: Maker[] = [
  {
    id: 'digitAt',
    kind: 'memory',
    make(d, depth) {
      const count = by(depth, 4, 5, 7)
      const digits = Array.from({ length: count }, () => d.int(0, 9))
      const at = d.int(1, count)
      return { text: text('buzz.q.digitAt', { n: ordinalWord(at) }), flash: flash(depth, [digits.map(num)]), answer: typed(digits[at - 1]) }
    },
  },
  {
    id: 'flashSum',
    kind: 'memory',
    make(d, depth) {
      const count = by(depth, 3, 4, 5)
      const [lo, hi] = by(depth, [1, 9], [2, 15], [5, 25])
      const ns = Array.from({ length: count }, () => d.int(lo, hi))
      return { text: text('buzz.q.flashSum'), flash: flash(depth, [ns.map(num)], count * 2), answer: typed(ns.reduce((a, b) => a + b, 0)) }
    },
  },
  {
    id: 'extreme',
    kind: 'memory',
    make(d, depth) {
      const ns = d.distinct(by(depth, 4, 5, 6), 10, 99)
      const largest = d.chance(0.5)
      return {
        text: text(largest ? 'buzz.q.flashLargest' : 'buzz.q.flashSmallest'),
        flash: flash(depth, [ns.map(num)]),
        answer: typed(largest ? Math.max(...ns) : Math.min(...ns)),
      }
    },
  },
  {
    id: 'reverse',
    kind: 'memory',
    make(d, depth) {
      const count = by(depth, 3, 4, 5)
      let digits: number[]
      // The last digit leads once reversed, so it is never 0; and never all one digit
      do digits = Array.from({ length: count }, (_, i) => d.int(i === count - 1 ? 1 : 0, 9))
      while (new Set(digits).size === 1)
      return { text: text('buzz.q.reverse'), flash: flash(depth, [digits.map(num)]), answer: typed(Number([...digits].reverse().join(''))) }
    },
  },
  {
    id: 'missing',
    kind: 'memory',
    make(d, depth) {
      const seen = glyphs(d, by(depth, 4, 5, 6))
      const gone = d.pick(seen)
      const left = d.shuffle(seen.filter((s) => s !== gone))
      const never = d.shuffle(SYMBOLS.filter((s) => !seen.includes(s)))
      return {
        text: text('buzz.q.missing'),
        flash: flash(depth, [seen.map((s) => sym(s))]),
        show: [left.map((s) => sym(s))],
        answer: fourOf(d, sym(gone), [...never, ...left].map((s) => sym(s))),
      }
    },
  },
  {
    id: 'after',
    kind: 'memory',
    make(d, depth) {
      const seq = glyphs(d, by(depth, 4, 5, 6))
      const i = d.int(0, seq.length - 2)
      const others = [...d.shuffle(seq.filter((_, j) => j !== i && j !== i + 1)), ...d.shuffle(SYMBOLS.filter((s) => !seq.includes(s)))]
      return {
        text: text('buzz.q.after'),
        flash: flash(depth, [seq.map((s) => sym(s))]),
        show: [[sym(seq[i])]],
        answer: fourOf(d, sym(seq[i + 1]), others.map((s) => sym(s))),
      }
    },
  },
  {
    id: 'count',
    kind: 'memory',
    make(d, depth) {
      const kinds = glyphs(d, by(depth, 2, 3, 3))
      const row = Array.from({ length: by(depth, 6, 8, 10) }, () => d.pick(kinds))
      const target = d.pick(row)
      return {
        text: text('buzz.q.howMany'),
        flash: flash(depth, [row.map((s) => sym(s))], row.length / 2),
        show: [[sym(target)]],
        answer: typed(row.filter((s) => s === target).length),
      }
    },
  },
  {
    id: 'colour',
    kind: 'memory',
    make(d, depth) {
      const count = by(depth, 3, 4, 5)
      const shapes = glyphs(d, count)
      const colours = d.shuffle(COLOURS).slice(0, count)
      const i = d.int(0, count - 1)
      const others = [...colours.filter((_, j) => j !== i), ...COLOURS.filter((c) => !colours.includes(c))]
      return {
        text: text('buzz.q.colour'),
        flash: flash(depth, [shapes.map((s, j) => sym(s, colours[j]))]),
        show: [[sym(shapes[i])]],
        answer: fourOf(d, word(`colour.${colours[i]}`), d.shuffle(others).map((c) => word(`colour.${c}`))),
      }
    },
  },
  {
    id: 'grid',
    kind: 'memory',
    make(d, depth) {
      const n = by(depth, 3, 4, 4)
      const on = d.distinct(by(depth, 3, 5, 7), 0, n * n - 1)
      const others: Token[] = []
      const keys = new Set([patternKey(on)])
      while (others.length < 3) {
        // Hard moves one square; easier ones move two, so the change is easier to see
        let p = nudge(d, n, on)
        if (depth !== 'deep') p = nudge(d, n, p)
        if (keys.has(patternKey(p))) continue
        keys.add(patternKey(p))
        others.push(grid(n, p))
      }
      return { text: text('buzz.q.whichGrid'), flash: { lines: [[grid(n, on)]], ms: by(depth, 3500, 3000, 2500) }, answer: fourOf(d, grid(n, on), others) }
    },
  },
  {
    id: 'pair',
    kind: 'memory',
    make(d, depth) {
      const count = by(depth, 3, 4, 5)
      const shapes = glyphs(d, count)
      const ns = d.distinct(count, 1, by(depth, 9, 20, 50))
      const i = d.int(0, count - 1)
      return {
        text: text('buzz.q.pair'),
        flash: flash(depth, shapes.map((s, j) => [sym(s), txt('='), num(ns[j])]), count * 2),
        show: [[sym(shapes[i])]],
        answer: typed(ns[i]),
      }
    },
  },
  {
    id: 'sequence',
    kind: 'memory',
    make(d, depth) {
      const seq = glyphs(d, by(depth, 3, 4, 5))
      const row = (s: Glyph[]): Token => ({ t: 'row', items: s.map((g) => sym(g)) })
      const others: Token[] = []
      const keys = new Set([tokenKey(row(seq))])
      const add = (s: Glyph[]) => {
        const k = tokenKey(row(s))
        if (keys.has(k)) return
        keys.add(k)
        others.push(row(s))
      }
      for (let guard = 0; others.length < 3 && guard < 100; guard++) {
        // Swap a neighbouring pair, or any two on hard
        const s = [...seq]
        const a = d.int(0, s.length - 2)
        const b = depth === 'deep' ? d.int(a + 1, s.length - 1) : a + 1
        ;[s[a], s[b]] = [s[b], s[a]]
        add(s)
      }
      // Backwards, or everything moved along one, if the swaps ran short
      add([...seq].reverse())
      add([...seq.slice(1), seq[0]])
      return { text: text('buzz.q.order'), flash: flash(depth, [seq.map((s) => sym(s))]), answer: fourOf(d, row(seq), others) }
    },
  },
  {
    id: 'evens',
    kind: 'memory',
    make(d, depth) {
      const ns = Array.from({ length: by(depth, 5, 6, 8) }, () => d.int(1, by(depth, 20, 50, 99)))
      const evens = ns.filter((n) => n % 2 === 0).length
      if (evens === 0) ns[d.int(0, ns.length - 1)] = 2 * d.int(1, 9)
      return { text: text('buzz.q.evens'), flash: flash(depth, [ns.map(num)]), answer: typed(ns.filter((n) => n % 2 === 0).length) }
    },
  },
  {
    id: 'place',
    kind: 'memory',
    make(d, depth) {
      const seq = glyphs(d, by(depth, 4, 5, 6))
      const i = d.int(0, seq.length - 1)
      return { text: text('buzz.q.place'), flash: flash(depth, [seq.map((s) => sym(s))]), show: [[sym(seq[i])]], answer: typed(i + 1) }
    },
  },
  {
    id: 'arrows',
    kind: 'memory',
    make(d, depth) {
      const dirs: readonly Dir[] = level(depth) === 2 ? DIRS : ['n', 'e', 's', 'w']
      const row = Array.from({ length: by(depth, 4, 5, 6) }, () => d.pick(dirs))
      const at = d.int(1, row.length)
      const others = d.shuffle(dirs.filter((x) => x !== row[at - 1]))
      return {
        text: text('buzz.q.arrowAt', { n: ordinalWord(at) }),
        flash: flash(depth, [row.map((v): Token => ({ t: 'arrow', v }))]),
        answer: fourOf(d, { t: 'arrow', v: row[at - 1] }, others.map((v): Token => ({ t: 'arrow', v }))),
      }
    },
  },
]
