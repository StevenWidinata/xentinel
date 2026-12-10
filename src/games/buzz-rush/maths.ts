import { by, clockTime, fourOf, level, num, sign, text, txt, typed, word, type Dice, type Maker, type Token } from './tools'

/*
  Quick maths. Every answer is a whole number the player types, apart from "which is
  largest", where they pick one of the four shown. Depth sets the size of the numbers
  and how many steps there are.
*/

const calc = (expression: string, value: number) => ({ text: text('buzz.q.calc'), show: [[txt(expression)]], answer: typed(value) })

/** One whole number per range */
const roll = (d: Dice, ranges: [number, number][]) => ranges.map(([lo, hi]) => d.int(lo, hi))

const ANIMALS: [string, number][] = [
  ['spiders', 8],
  ['dogs', 4],
  ['birds', 2],
  ['ants', 6],
  ['cats', 4],
  ['ducks', 2],
  ['beetles', 6],
  ['horses', 4],
  ['hens', 2],
  ['snails', 0],
]

export const MATHS: Maker[] = [
  {
    id: 'add',
    kind: 'maths',
    make(d, depth) {
      const [a, b] = roll(d, by(depth, [[11, 49], [3, 9]], [[23, 89], [12, 68]], [[120, 780], [45, 399]]))
      return calc(`${a} ${sign.add} ${b}`, a + b)
    },
  },
  {
    id: 'sub',
    kind: 'maths',
    make(d, depth) {
      const [a, b] = roll(d, by(depth, [[20, 60], [3, 9]], [[50, 150], [15, 49]], [[300, 999], [120, 290]]))
      return calc(`${a} ${sign.sub} ${b}`, a - b)
    },
  },
  {
    id: 'mul',
    kind: 'maths',
    make(d, depth) {
      const [a, b] = roll(d, by(depth, [[2, 5], [2, 10]], [[3, 12], [6, 12]], [[12, 39], [3, 9]]))
      return calc(`${a} ${sign.mul} ${b}`, a * b)
    },
  },
  {
    id: 'div',
    kind: 'maths',
    make(d, depth) {
      const [by_, q] = roll(d, by(depth, [[2, 5], [2, 10]], [[3, 12], [3, 12]], [[4, 9], [12, 40]]))
      return calc(`${by_ * q} ${sign.div} ${by_}`, q)
    },
  },
  {
    // A sum with a gap where one of its numbers should be
    id: 'gap',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const op = d.pick(L === 0 ? (['add', 'sub'] as const) : L === 1 ? (['add', 'sub', 'mul'] as const) : (['mul', 'div', 'sub'] as const))
      let parts: (number | string)[]
      let value: number
      if (op === 'add' || op === 'sub') {
        const [a, b] = roll(d, by(depth, [[5, 30], [2, 9]], [[15, 80], [11, 60]], [[120, 600], [45, 300]]))
        parts = op === 'add' ? [a, sign.add, b, '=', a + b] : [a + b, sign.sub, b, '=', a]
        value = op === 'add' ? d.pick([a, b]) : d.pick([a + b, b])
      } else {
        const [a, b] = roll(d, by(depth, [[2, 5], [2, 9]], [[3, 9], [3, 12]], [[6, 15], [6, 25]]))
        parts = op === 'mul' ? [a, sign.mul, b, '=', a * b] : [a * b, sign.div, a, '=', b]
        value = op === 'mul' ? d.pick([a, b]) : d.pick([a * b, a])
      }
      // Blank the first spot holding the hidden number, never the result
      const at = parts.findIndex((p, i) => i < 3 && p === value)
      return {
        text: text('buzz.q.gap'),
        show: [parts.map((p, i): Token => (i === at ? { t: 'gap' } : typeof p === 'number' ? num(p) : txt(p)))],
        answer: typed(value),
      }
    },
  },
  {
    // Times before plus or minus, and brackets first
    id: 'order',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      if (L === 0) {
        const [a, b, c] = roll(d, [[2, 12], [2, 12], [2, 12]])
        return calc(`${a} ${sign.add} ${b} ${sign.add} ${c}`, a + b + c)
      }
      const [b, c] = roll(d, L === 1 ? [[2, 9], [2, 9]] : [[3, 12], [3, 12]])
      // Bigger than b, so a bracket that takes b away stays above zero
      const a = b + d.int(L === 1 ? 1 : 4, L === 1 ? 15 : 50)
      const form = d.int(0, L === 1 ? 1 : 3)
      if (form === 0) return calc(`${a} ${sign.add} ${b} ${sign.mul} ${c}`, a + b * c)
      if (form === 1) return calc(`${b} ${sign.mul} ${c} ${sign.sub} ${Math.min(a, b * c - 1)}`, b * c - Math.min(a, b * c - 1))
      if (form === 2) return calc(`(${a} ${sign.sub} ${b}) ${sign.mul} ${c}`, (a - b) * c)
      return calc(`${a} ${sign.sub} ${b * c} ${sign.div} ${c}`, a - b)
    },
  },
  {
    id: 'power',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      if (L === 0) {
        const n = d.int(2, 12)
        return calc(`${n}²`, n * n)
      }
      if (L === 1) {
        const form = d.pick(['square', 'square', 'cube', 'root'] as const)
        const n = form === 'square' ? d.int(11, 20) : form === 'cube' ? d.int(2, 6) : d.int(4, 12)
        return form === 'square' ? calc(`${n}²`, n * n) : form === 'cube' ? calc(`${n}³`, n ** 3) : calc(`√${n * n}`, n)
      }
      const form = d.pick(['square', 'root', 'cube', 'two'] as const)
      if (form === 'cube') {
        const n = d.int(4, 10)
        return calc(`${n}³`, n ** 3)
      }
      if (form === 'two') {
        const n = d.int(5, 12)
        return calc(`2${sup(n)}`, 2 ** n)
      }
      const n = d.int(11, 25)
      return form === 'root' ? calc(`√${n * n}`, n) : calc(`${n}²`, n * n)
    },
  },
  {
    id: 'percent',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      let line: Token[]
      let value: number
      if (L === 0) {
        if (d.chance(0.5)) {
          const n = d.int(3, 40) * 2
          line = [word('half'), word('of'), num(n)]
          value = n / 2
        } else {
          const n = d.int(6, 45)
          line = [word('double'), num(n)]
          value = n * 2
        }
      } else {
        const p = L === 1 ? d.pick([10, 25, 50]) : d.pick([5, 15, 20, 30, 40, 75])
        // A whole of the right size: 20 per 5%, 4 per 25%, and so on
        const step = 100 / gcd(p, 100)
        const n = step * d.int(L === 1 ? 2 : 3, L === 1 ? 20 : 40)
        line = [txt(`${p}%`), word('of'), num(n)]
        value = (p * n) / 100
      }
      return { text: text('buzz.q.calc'), show: [line], answer: typed(value) }
    },
  },
  {
    id: 'fraction',
    kind: 'maths',
    make(d, depth) {
      const [top, bottom] = d.pick(
        by(
          depth,
          [
            [1, 2],
            [1, 3],
            [1, 4],
            [1, 5],
            [1, 10],
          ],
          [
            [2, 3],
            [3, 4],
            [2, 5],
            [3, 5],
            [1, 6],
          ],
          [
            [5, 8],
            [3, 8],
            [7, 12],
            [5, 6],
            [4, 9],
            [7, 10],
          ],
        ),
      )
      const n = bottom * d.int(by(depth, 2, 3, 4), by(depth, 12, 15, 20))
      return { text: text('buzz.q.calc'), show: [[{ t: 'frac', n: top, d: bottom }, word('of'), num(n)]], answer: typed((top * n) / bottom) }
    },
  },
  {
    id: 'change',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const paid = L === 0 ? d.pick([10, 20]) : L === 1 ? d.pick([50, 100]) : d.pick([500, 1000])
      const price = L === 0 ? d.int(1, paid - 1) : L === 1 ? d.int(11, paid - 1) : d.int(21, paid / 5 - 1) * 5
      return { text: text('buzz.q.change', { price, paid }), answer: typed(paid - price) }
    },
  },
  {
    id: 'minutes',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const h = d.int(1, 11)
      // Start on a five-minute mark; easy stays inside the hour
      const from = h * 60 + 5 * d.int(L === 0 ? 0 : 6, L === 0 ? 6 : 11)
      const span = L === 0 ? 5 * d.int(2, 11 - (from % 60) / 5) : L === 1 ? 5 * d.int(4, 11) : 5 * d.int(14, 40)
      const to = from + span
      return { text: text('buzz.q.minutes', { a: clockTime(from), b: clockTime(to) }), answer: typed(span) }
    },
  },
  {
    id: 'legs',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const kinds = L === 2 ? 3 : 2
      // Different leg counts, and only hard has the trick of snails
      const pool = ANIMALS.filter(([, legs]) => L === 2 || legs > 0)
      let picked: [string, number][]
      do picked = d.shuffle(pool).slice(0, kinds)
      while (new Set(picked.map(([, l]) => l)).size < kinds)
      const counts = picked.map(() => d.int(2, [4, 9, 12][L]))
      return {
        text: text('buzz.q.legs'),
        show: picked.map(([name], i) => [num(counts[i]), word(`animal.${name}`)]),
        answer: typed(picked.reduce((s, [, legs], i) => s + legs * counts[i], 0)),
      }
    },
  },
  {
    id: 'average',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const count = L + 2
      const hi = [20, 50, 99][L]
      for (;;) {
        const ns = d.distinct(count, 1, hi)
        const sum = ns.reduce((a, b) => a + b, 0)
        if (sum % count === 0) return { text: text('buzz.q.average'), show: [ns.map(num)], answer: typed(sum / count) }
      }
    },
  },
  {
    id: 'remainder',
    kind: 'maths',
    depths: ['mid', 'deep'],
    make(d, depth) {
      const by_ = d.int(3, depth === 'mid' ? 9 : 12)
      const q = d.int(depth === 'mid' ? 3 : 8, depth === 'mid' ? 12 : 30)
      const r = d.int(1, by_ - 1)
      return { text: text('buzz.q.remainder'), show: [[txt(`${by_ * q + r} ${sign.div} ${by_}`)]], answer: typed(r) }
    },
  },
  {
    id: 'round',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const unit = L === 0 ? 10 : d.pick(L === 1 ? [10, 100] : [100, 1000])
      let n: number
      // Never exactly halfway, so nobody has to know which way halves go, and never already round
      do n = L === 0 ? d.int(11, 99) : L === 1 ? d.int(101, 999) : d.int(1001, 9999)
      while (n % unit === unit / 2 || n % unit === 0)
      return { text: text('buzz.q.round', { n, unit: { word: `unit.${unit}` } }), answer: typed(Math.round(n / unit) * unit) }
    },
  },
  {
    // Follow the steps from a starting number
    id: 'chain',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const steps = L + 2
      let value = d.int(2, [9, 15, 20][L])
      const line: Token[] = [num(value)]
      for (let i = 0; i < steps; i++) {
        const options: string[] = []
        for (const k of [2, 3, 5]) if (value % k === 0 && value / k > 1) options.push(`${sign.div}${k}`)
        if (value <= [20, 40, 60][L]) options.push(`${sign.mul}${d.int(2, L === 0 ? 2 : 4)}`)
        options.push(`${sign.add}${d.int(2, 9 + L * 6)}`)
        if (value > 12) options.push(`${sign.sub}${d.int(2, Math.min(9 + L * 6, value - 2))}`)
        const step = d.pick(options)
        const n = Number(step.slice(1))
        value = step[0] === sign.div ? value / n : step[0] === sign.mul ? value * n : step[0] === sign.add ? value + n : value - n
        line.push(txt(step))
      }
      return { text: text('buzz.q.chain'), show: [line], answer: typed(value) }
    },
  },
  {
    // Pick the largest or smallest of four values written different ways
    id: 'compare',
    kind: 'maths',
    make(d, depth) {
      const L = level(depth)
      const largest = d.chance(0.5)
      let values: { tk: Token; v: number }[]
      if (L === 0) {
        // Two digits, the same two digits swapped, and close neighbours
        for (;;) {
          const [a, b] = d.distinct(2, 1, 9)
          const vs = [...new Set([a * 10 + b, b * 10 + a, a * 10 + a, b * 10 + b, a * 10 + b + d.pick([-1, 1, 10, -10])])].filter((v) => v > 9 && v < 100)
          if (vs.length >= 4) {
            values = d.shuffle(vs).slice(0, 4).map((v) => ({ tk: num(v), v }))
            break
          }
        }
      } else {
        const fracs: [number, number][] = L === 1 ? [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5], [4, 5], [5, 6], [1, 6]] : [[5, 8], [3, 8], [7, 12], [5, 6], [4, 9], [7, 10], [2, 3], [3, 4], [3, 5], [5, 9]]
        for (;;) {
          const pool: { tk: Token; v: number }[] = []
          for (const [n, dd] of d.shuffle(fracs).slice(0, L === 1 ? 4 : 2)) pool.push({ tk: { t: 'frac', n, d: dd }, v: n / dd })
          if (L === 2) {
            const p = d.int(30, 90)
            pool.push({ tk: txt(`${p}%`), v: p / 100 })
            const dec = d.int(3, 9) / 10
            pool.push({ tk: num(dec), v: dec })
          }
          const sorted = [...pool].sort((a, b) => a.v - b.v)
          const gapOk = sorted.every((s, i) => i === 0 || s.v - sorted[i - 1].v >= 0.015)
          if (gapOk) {
            values = pool
            break
          }
        }
      }
      const best = values.reduce((a, b) => ((largest ? b.v > a.v : b.v < a.v) ? b : a))
      return {
        text: text(largest ? 'buzz.q.largest' : 'buzz.q.smallest'),
        answer: fourOf(
          d,
          best.tk,
          values.filter((x) => x !== best).map((x) => x.tk),
        ),
      }
    },
  },
]

/** A power written up high, as in 2¹⁰ */
const sup = (n: number) => [...String(n)].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]).join('')

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
