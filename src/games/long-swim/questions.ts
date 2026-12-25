import type { Depth } from '../../store/settings'
import { MAKERS } from '../buzz-rush/logic'
import { dice, num, type Body, type Dice, type Token } from '../buzz-rush/tools'
import { questionAt as pictureAt, type Kind as PictureKind, type Question as Picture } from '../floe-gambit/questions'
import { follows, oddWord } from './words'

/*
  The Long Swim's questions: quick ones, always answered by picking. Everyone in a match
  gets the same questions in the same order, each at their own pace, so question i is
  worked out from the seed alone.

  Most come from Buzz Rush's makers; the picture ones are Floe Gambit's.
*/

export const KINDS = ['sums', 'patterns', 'spatial', 'logic'] as const
export type Kind = (typeof KINDS)[number]

/** Where the race ends if nobody runs out of time first */
export const QUESTIONS = 500

export type Question = { kind: Kind; maker: string; answer: number } & ({ form: 'tokens'; body: Body; choices: Token[] } | { form: 'picture'; picture: Picture })

type Dealt = { form: 'tokens'; body: Body; choices: Token[]; answer: number } | { form: 'picture'; picture: Picture; answer: number }
interface Source {
  id: string
  depths?: readonly Depth[]
  make: (d: Dice, depth: Depth) => Dealt
}

/* ---------- Four numbers to pick from ---------- */

/** What the wrong numbers are apart by, so none gives itself away: legs come in twos, clock hands in fives */
function stepOf(maker: string, body: Body, value: number): number {
  const unit = body.text.vars?.unit
  if (maker === 'round' && typeof unit === 'object') return Number(unit.word.split('.')[1])
  if (maker === 'legs') return 2
  if ((maker === 'minutes' || maker === 'change' || maker === 'angle') && value % 5 === 0) return 5
  return 1
}

/** The answer among three others close by, in order of size. Its place is drawn first, so no place is likelier */
export function near(d: Dice, value: number, step = 1, most = Infinity): { list: number[]; answer: number } {
  const size = Math.abs(value) / step
  const gaps = (size < 12 ? [1, 2, 3, 4] : size < 100 ? [1, 2, 3, 5, 10] : [1, 2, 9, 10, 11, 20, 100]).map((g) => g * step)
  // Nothing below 1 unless the answer is
  const least = Math.min(1, value)
  const below = gaps.map((g) => value - g).filter((n) => n >= least)
  const above = gaps.map((g) => value + g).filter((n) => n <= most)
  const place = Math.min(Math.max(d.int(0, 3), 3 - above.length), below.length)
  const list = [...d.shuffle(below).slice(0, place), value, ...d.shuffle(above).slice(0, 3 - place)].sort((a, b) => a - b)
  return { list, answer: list.indexOf(value) }
}

function pickable(d: Dice, maker: string, body: Body): Dealt {
  if (body.answer.type === 'choice') return { form: 'tokens', body, choices: body.answer.choices, answer: body.answer.index }
  const { value } = body.answer
  const { list, answer } = near(d, value, stepOf(maker, body, value), maker === 'angle' ? 180 : Infinity)
  return { form: 'tokens', body, choices: list.map(num), answer }
}

/* ---------- Who deals what ---------- */

const fromBuzz = (...ids: string[]): Source[] =>
  ids.map((id) => {
    const m = MAKERS.find((x) => x.id === id && x.kind !== 'memory')!
    return { id, depths: m.depths, make: (d, depth) => pickable(d, id, m.make(d, depth)) }
  })

/** Floe Gambit's take longer to see through, so they are dealt a depth easier */
const picture = (id: string, kind: PictureKind): Source => ({
  id,
  make: (d, depth) => {
    const q = pictureAt(depth === 'deep' ? 'mid' : 'shallow', d.int(0, 0x7fffffff), 0, [kind])
    return { form: 'picture', picture: q, answer: q.answer }
  },
})

const worded = (id: string, make: (d: Dice, depth: Depth) => Body): Source => ({ id, make: (d, depth) => pickable(d, id, make(d, depth)) })

export const SOURCES: Record<Kind, Source[]> = {
  sums: fromBuzz('add', 'sub', 'mul', 'div', 'gap', 'order', 'power', 'percent', 'fraction', 'change', 'minutes', 'legs', 'average', 'remainder', 'round', 'chain', 'compare'),
  patterns: fromBuzz('next', 'letters', 'oddNumber', 'cycle', 'square', 'machine'),
  spatial: [...fromBuzz('turn', 'mirror', 'oddTurn', 'sameShape', 'symmetry', 'overlay', 'net', 'facing', 'compass', 'path', 'clock', 'dice'), picture('cube', 'cube'), picture('blocks', 'blocks'), picture('piece', 'gap')],
  logic: [...fromBuzz('rank', 'age', 'days', 'symbolSum', 'letterValue', 'handshakes'), worded('follows', follows), worded('oddWord', oddWord)],
}

/** The seed for draw n of a stream, far from its neighbours */
const mix = (seed: number, n: number, salt: number) => (seed ^ Math.imul(n + 1, salt)) >>> 0

/** Question i. Each kind comes round once before any repeats, and so does each sort within a kind */
export function questionAt(depth: Depth, seed: number, i: number, kinds: readonly Kind[]): Question {
  const block = Math.floor(i / kinds.length)
  const kind = dice(mix(seed, block, 0x27d4eb2f)).shuffle(kinds)[i % kinds.length]
  const fits = SOURCES[kind].filter((s) => !s.depths || s.depths.includes(depth))
  const salt = 0x165667b1 + KINDS.indexOf(kind) * 2
  const deck = (n: number) => dice(mix(seed, n, salt)).shuffle(fits)
  const [turn, at] = [Math.floor(block / fits.length), block % fits.length]
  let list = deck(turn)
  // The last of one deck must not come again as the first of the next
  if (turn && list[0] === lastOf(turn - 1)) list = [...list.slice(1), list[0]]
  const source = list[at]
  return { kind, maker: source.id, ...source.make(dice(mix(seed, i, 0x9e3779b1)), depth) }

  function lastOf(n: number): Source {
    const l = deck(n)
    return n && l[0] === lastOf(n - 1) ? l[0] : l[l.length - 1]
  }
}

export const choiceCount = (q: Question) => (q.form === 'tokens' ? q.choices.length : q.picture.choices.length)
