import { SYMBOLS } from '../fold-lines/logic'
import { fourOf, gap, level, num, say, sym, text, txt, typed, word, type Dice, type Maker, type Token } from './tools'

/*
  Logic: what comes next, which one doesn't belong, who is tallest, what day it will be.
  Number answers are typed; letters, symbols, names and days are picked from four.
*/

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
/** Names that read the same in English and Indonesian */
const NAMES = ['Ari', 'Bea', 'Cal', 'Dina', 'Eko', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun']
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97]


/** A sequence rule: the first few terms, made from a start the rule picks */
type Rule = (d: Dice) => number[]

const terms = (count: number, first: number, next: (prev: number, i: number, all: number[]) => number) => {
  const out = [first]
  while (out.length < count) out.push(next(out[out.length - 1], out.length, out))
  return out
}

const RULES: Rule[][] = [
  // Easy: steady steps up or down, or doubling
  [
    (d) => {
      const k = d.int(2, 9)
      return terms(6, d.int(1, 20), (p) => p + k)
    },
    (d) => {
      const k = d.int(2, 9)
      return terms(6, k * 6 + d.int(1, 30), (p) => p - k)
    },
    (d) => terms(6, d.int(1, 5), (p) => p * 2),
    (d) => {
      const k = d.pick([5, 10, 25])
      return terms(6, k * d.int(1, 6), (p) => p + k)
    },
  ],
  // Medium: two steps taking turns, tripling, gaps that grow, squares, two sequences woven together
  [
    (d) => {
      const [up, down] = [d.int(4, 9), d.int(1, 3)]
      return terms(7, d.int(1, 15), (p, i) => (i % 2 ? p + up : p - down))
    },
    (d) => terms(6, d.int(1, 3), (p) => p * 3),
    (d) => {
      const g = d.int(1, 4)
      return terms(6, d.int(1, 10), (p, i) => p + g + i - 1)
    },
    (d) => {
      const s = d.int(1, 5)
      return terms(6, s * s, (_, i) => (s + i) ** 2)
    },
    (d) => {
      const [a, b, ka, kb] = [d.int(1, 9), d.int(20, 40), d.int(2, 5), -d.int(1, 4)]
      return terms(8, a, (_, i) => (i % 2 ? b + kb * ((i - 1) / 2) : a + ka * (i / 2)))
    },
  ],
  // Hard: each the sum of the two before, double and add one, squares plus one, primes, triangles, cubes, doubling gaps
  [
    (d) => terms(7, d.int(1, 5), (p, i, all) => (i === 1 ? d.int(1, 6) : p + all[i - 2])),
    (d) => terms(6, d.int(1, 4), (p) => p * 2 + 1),
    (d) => {
      const s = d.int(2, 6)
      const k = d.pick([1, -1, 2])
      return terms(6, s * s + k, (_, i) => (s + i) ** 2 + k)
    },
    (d) => {
      const at = d.int(0, 10)
      return PRIMES.slice(at, at + 6)
    },
    (d) => {
      const s = d.int(1, 5)
      return terms(6, (s * (s + 1)) / 2, (_, i) => ((s + i) * (s + i + 1)) / 2)
    },
    (d) => {
      const s = d.int(1, 3)
      return terms(5, s ** 3, (_, i) => (s + i) ** 3)
    },
    (d) => terms(6, d.int(1, 10), (p, i) => p + 2 ** (i - 1)),
    (d) => {
      const k = d.int(2, 3)
      return terms(6, d.int(2, 6), (p, i) => (i % 2 ? p * k : p - 1))
    },
  ],
]

type Attr = 'tall' | 'old' | 'fast'

export const LOGIC: Maker[] = [
  {
    id: 'next',
    kind: 'logic',
    make(d, depth) {
      const seq = d.pick(RULES[level(depth)])(d)
      const shown = seq.slice(0, -1)
      return { text: text('buzz.q.next'), show: [[...shown.map(num), gap]], answer: typed(seq[seq.length - 1]) }
    },
  },
  {
    id: 'letters',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      for (;;) {
        let steps: number[]
        if (L === 0) steps = Array(5).fill(d.int(1, 2))
        else if (L === 1) steps = d.pick([Array(5).fill(3), [1, 2, 1, 2, 1], [2, 1, 2, 1, 2]])
        else steps = d.chance(0.5) ? Array(5).fill(-d.int(2, 4)) : [1, 2, 3, 4, 5]
        const start = steps[0] < 0 ? d.int(18, 25) : d.int(0, 8)
        const idx = [start]
        for (const s of steps) idx.push(idx[idx.length - 1] + s)
        if (idx.some((i) => i < 0 || i > 25)) continue
        const answer = idx[5]
        const near = [answer - 1, answer + 1, answer + 2, answer - 2, answer + steps[4], answer - steps[4]].filter((i) => i >= 0 && i <= 25 && i !== answer)
        return {
          text: text('buzz.q.next'),
          show: [[...idx.slice(0, 5).map((i) => txt(LETTERS[i])), gap]],
          answer: fourOf(d, txt(LETTERS[answer]), d.shuffle(near).map((i) => txt(LETTERS[i]))),
        }
      }
    },
  },
  {
    id: 'oddNumber',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      let same: number[]
      let odd: number
      if (L === 0) {
        const even = d.chance(0.5)
        const pool = Array.from({ length: 89 }, (_, i) => i + 11).filter((n) => (n % 2 === 0) === even)
        same = d.shuffle(pool).slice(0, 3)
        odd = d.pick(Array.from({ length: 89 }, (_, i) => i + 11).filter((n) => (n % 2 === 0) !== even))
      } else if (L === 1) {
        // Three in the k times table, and one just off it
        const k = d.int(3, 9)
        same = d.distinct(3, 2, 12).map((m) => m * k)
        odd = k * d.int(3, 11) + d.pick([1, -1, 2])
      } else if (d.chance(0.5)) {
        same = d.shuffle(PRIMES.filter((p) => p > 10)).slice(0, 3)
        odd = d.pick([21, 27, 33, 39, 49, 51, 57, 63, 69, 77, 81, 87, 91, 93])
      } else {
        same = d.distinct(3, 4, 12).map((n) => n * n)
        odd = d.pick([8, 18, 24, 32, 50, 72, 98, 120, 125])
      }
      return { text: text('buzz.q.odd'), answer: fourOf(d, num(odd), same.map(num)) }
    },
  },
  {
    id: 'cycle',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      const g = d.shuffle(SYMBOLS)
      const units = [
        [
          [0, 1],
          [0, 1, 2],
          [0, 0, 1],
        ],
        [
          [0, 1, 2],
          [0, 0, 1, 1],
          [0, 1, 1],
          [0, 1, 2, 1],
        ],
        [
          [0, 1, 2, 3],
          [0, 0, 1, 2],
          [0, 1, 2, 2, 1],
          [0, 1, 0, 2, 3],
        ],
      ][L]
      const unit = d.pick(units).map((i) => g[i])
      const length = unit.length * 2 + d.int(1, unit.length)
      const row = Array.from({ length }, (_, i) => unit[i % unit.length])
      // Hard can hide one in the middle
      const hole = L === 2 && d.chance(0.5) ? d.int(unit.length, length - 2) : length - 1
      const answer = row[hole]
      const others = [...new Set([...unit, ...g.slice(unit.length)])].filter((s) => s !== answer)
      return {
        text: text(hole === length - 1 ? 'buzz.q.next' : 'buzz.q.gapSymbol'),
        show: [row.map((s, i) => (i === hole ? gap : sym(s)))],
        answer: fourOf(d, sym(answer), others.map((s) => sym(s))),
      }
    },
  },
  {
    // Symbols stand for numbers
    id: 'symbolSum',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      const [x, y, z] = d.shuffle(SYMBOLS)
      const eq = (parts: Token[], total: number): Token[] => [...parts, txt('='), num(total)]
      const plus = txt('+')
      if (L === 0) {
        const a = d.int(2, 12)
        const times = d.int(2, 3)
        const parts = Array.from({ length: times }, (_, i) => (i ? [plus, sym(x)] : [sym(x)])).flat()
        return { text: text('buzz.q.symbol'), show: [eq(parts, a * times), [sym(x), txt('='), gap]], answer: typed(a) }
      }
      if (L === 1) {
        const [a, b] = d.distinct(2, 2, 15)
        return {
          text: text('buzz.q.symbol'),
          show: [eq([sym(x), plus, sym(x)], 2 * a), eq([sym(x), plus, sym(y)], a + b), [sym(y), txt('='), gap]],
          answer: typed(b),
        }
      }
      const [a, b, c] = d.distinct(3, 1, 15)
      const ask = d.pick([
        [x, a],
        [y, b],
        [z, c],
      ] as const)
      return {
        text: text('buzz.q.symbol'),
        show: d.shuffle([eq([sym(x), plus, sym(y)], a + b), eq([sym(y), plus, sym(z)], b + c), eq([sym(x), plus, sym(z)], a + c)]).concat([[sym(ask[0]), txt('='), gap]]),
        answer: typed(ask[1]),
      }
    },
  },
  {
    // Who is tallest, oldest or fastest, from a handful of comparisons
    id: 'rank',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      const attr = d.pick<Attr>(['tall', 'old', 'fast'])
      const people = d.shuffle(NAMES).slice(0, L === 2 ? 5 : 4)
      // people[0] has the most of it
      const facts = people.slice(0, -1).map((p, i) => (d.chance(0.5) ? say(`buzz.fact.${attr}.more`, { a: p, b: people[i + 1] }) : say(`buzz.fact.${attr}.less`, { a: people[i + 1], b: p })))
      const ask = L === 2 ? d.pick(['most', 'least', 'secondMost', 'secondLeast'] as const) : d.pick(['most', 'least'] as const)
      const at = { most: 0, least: people.length - 1, secondMost: 1, secondLeast: people.length - 2 }[ask]
      return {
        text: text(`buzz.q.rank.${attr}.${ask}`),
        show: (L === 0 ? facts : d.shuffle(facts)).map((f) => [f]),
        answer: fourOf(d, txt(people[at]), d.shuffle(people.filter((_, i) => i !== at)).map(txt)),
      }
    },
  },
  {
    id: 'age',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      const [a, b] = d.shuffle(NAMES)
      if (L === 0) {
        const [gap_, young] = [d.int(2, 9), d.int(4, 15)]
        return { text: text('buzz.q.ageOlder', { a, b, x: gap_, y: young }), answer: typed(young + gap_) }
      }
      if (L === 1) {
        const [now, ahead, back] = [d.int(10, 40), d.int(2, 9), d.int(2, 9)]
        return { text: text('buzz.q.ageThen', { a, n: ahead, m: now + ahead, k: back }), answer: typed(now - back) }
      }
      const [k, young] = [d.int(2, 4), d.int(3, 15)]
      return { text: text('buzz.q.ageTimes', { a, b, k, s: young * (k + 1) }), answer: typed(young * k) }
    },
  },
  {
    id: 'days',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      const today = d.int(0, 6)
      const n = L === 0 ? d.int(2, 13) : L === 1 ? d.int(8, 30) : d.int(25, 150)
      const back = L > 0 && d.chance(0.5)
      const answer = (((today + (back ? -n : n)) % 7) + 7) % 7
      const near = [answer + 1, answer - 1, answer + 2, answer - 2, answer + 3].map((i) => ((i % 7) + 7) % 7)
      return {
        text: text(back ? 'buzz.q.daysAgo' : 'buzz.q.daysAhead', { day: { word: `day.${DAYS[today]}` }, n }),
        answer: fourOf(d, word(`day.${DAYS[answer]}`), near.map((i) => word(`day.${DAYS[i]}`))),
      }
    },
  },
  {
    // A square of numbers where every row follows the same rule
    id: 'square',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      let rows: number[][]
      if (L === 0) rows = [0, 1, 2].map(() => d.distinct(2, 1, 12)).map(([a, b]) => [a, b, a + b])
      else if (L === 1) {
        const total = d.int(12, 30)
        rows = [0, 1, 2].map(() => {
          const a = d.int(1, total - 2)
          const b = d.int(1, total - a - 1)
          return d.shuffle([a, b, total - a - b])
        })
      } else rows = [0, 1, 2].map(() => d.distinct(2, 2, 9)).map(([a, b]) => (d.chance(0.5) ? [a, b, a * b] : [a * b, a, b]))
      // Hard rows can multiply either way round: turn them all to match the first
      if (L === 2) {
        const forward = rows[0][2] === rows[0][0] * rows[0][1]
        rows = rows.map((r) => (forward ? (r[2] === r[0] * r[1] ? r : [r[1], r[2], r[0]]) : r[0] === r[1] * r[2] ? r : [r[2], r[0], r[1]]))
      }
      // Hide any one of the nine
      const row = d.int(0, 2)
      const col = d.int(0, 2)
      return {
        text: text('buzz.q.square'),
        show: rows.map((r, i) => r.map((v, j) => (i === row && j === col ? gap : num(v)))),
        answer: typed(rows[row][col]),
      }
    },
  },
  {
    id: 'handshakes',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      // Every pair once (handshakes, a league), or every pair both ways (cards)
      const story = d.pick(['handshakes', 'league', 'cards'] as const)
      const n = d.int([3, 5, 8][L], [6, 10, 20][L])
      return { text: text(`buzz.q.${story}`, { n }), answer: typed(story === 'cards' ? n * (n - 1) : (n * (n - 1)) / 2) }
    },
  },
  {
    // A machine that does the same thing to every number
    id: 'machine',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      let f: (x: number) => number
      if (L === 0) {
        const k = d.int(2, 9)
        f = d.chance(0.6) ? (x) => x + k : (x) => x * 2
      } else if (L === 1) {
        // Taking away less than twice m keeps every output above zero, as x starts at 2
        const m = d.int(2, 4)
        f = d.chance(0.5) ? ((k) => (x: number) => m * x + k)(d.int(1, 6)) : ((k) => (x: number) => m * x - k)(d.int(1, Math.min(6, 2 * m - 1)))
      } else {
        const k = d.int(1, 5)
        f = d.pick([(x: number) => x * x + k, (x: number) => x * x - x, (x: number) => 3 * x - k, (x: number) => x * (x + 1)])
      }
      const xs = d.distinct(4, L === 0 ? 1 : 2, L === 2 ? 9 : 12)
      const [ex, ask] = [xs.slice(0, 3).sort((a, b) => a - b), xs[3]]
      const arrow = txt('→')
      return {
        text: text('buzz.q.machine'),
        show: [...ex.map((x) => [num(x), arrow, num(f(x))]), [num(ask), arrow, gap]],
        answer: typed(f(ask)),
      }
    },
  },
  {
    // A is 1, B is 2 and so on
    id: 'letterValue',
    kind: 'logic',
    make(d, depth) {
      const L = level(depth)
      // Easy is one letter, or two from early in the alphabet
      const count = L === 0 ? d.int(1, 2) : L + 1
      const idx = Array.from({ length: count }, () => d.int(0, L === 0 && count === 2 ? 9 : 25))
      const letters = idx.map((i) => LETTERS[i]).join('')
      return {
        text: text(count === 1 ? 'buzz.q.letterValue' : 'buzz.q.lettersValue'),
        show: [[txt(letters)]],
        answer: typed(idx.reduce((s, i) => s + i + 1, 0)),
      }
    },
  },
]
