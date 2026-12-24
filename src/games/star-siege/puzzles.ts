import type { Depth } from '../../store/settings'
import { by, dice, type Dice } from '../buzz-rush/tools'

/*
  The puzzles of Star Siege: six sorts that take half a minute or more, each dealt from a
  seed, with four choices. A maker keeps dealing until what it shows leaves exactly one
  answer; it never relies on the choices to rule the others out.

  Puzzles are plain data, never words, so every phone draws them in its own language.
*/

/** Six names, no two starting alike */
export const PEOPLE = ['Bo', 'Cleo', 'Finn', 'Juno', 'Milo', 'Otto'] as const
export type Person = (typeof PEOPLE)[number]

/* ---------- Seats: who sits where on the bench ---------- */

export type SeatClue =
  /** a sits somewhere to the left of b */
  | { c: 'left'; a: Person; b: Person }
  | { c: 'next'; a: Person; b: Person }
  | { c: 'apart'; a: Person; b: Person }
  | { c: 'end'; a: Person }
  | { c: 'inner'; a: Person }
  /** a is not in this seat, counted from 0 */
  | { c: 'not'; a: Person; seat: number }

export function seatHolds(clue: SeatClue, row: readonly Person[]): boolean {
  const at = row.indexOf(clue.a)
  const isEnd = at === 0 || at === row.length - 1
  switch (clue.c) {
    case 'left':
      return at < row.indexOf(clue.b)
    case 'next':
      return Math.abs(at - row.indexOf(clue.b)) === 1
    case 'apart':
      return Math.abs(at - row.indexOf(clue.b)) !== 1
    case 'end':
      return isEnd
    case 'inner':
      return !isEnd
    case 'not':
      return at !== clue.seat
  }
}

export function orders<T>(list: readonly T[]): T[][] {
  if (list.length < 2) return [[...list]]
  return list.flatMap((x, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [x, ...rest]))
}

/** Clues picked one by one, each ruling something out, until one possibility is left; then any that turned out idle are dropped */
function narrow<C, S>(clues: readonly C[], all: readonly S[], holds: (c: C, s: S) => boolean): C[] | null {
  const left = (cs: readonly C[]) => all.filter((s) => cs.every((c) => holds(c, s)))
  let open = [...all]
  let kept: C[] = []
  for (const c of clues) {
    const next = open.filter((s) => holds(c, s))
    if (next.length === open.length) continue
    kept.push(c)
    open = next
    if (open.length === 1) break
  }
  if (open.length !== 1) return null
  for (const c of [...kept]) {
    const without = kept.filter((x) => x !== c)
    if (left(without).length === 1) kept = without
  }
  return kept
}

/** The one row that fits every clue, for the reveal */
export const seated = (people: readonly Person[], clues: readonly SeatClue[]) => orders(people).find((row) => clues.every((c) => seatHolds(c, row))) ?? []

/* ---------- Suspects: who took the fish ---------- */

export type Said = { s: 'was'; x: Person } | { s: 'wasNot'; x: Person } | { s: 'either'; x: Person; y: Person }

export const saidTrue = (said: Said, culprit: Person) => (said.s === 'was' ? said.x === culprit : said.s === 'wasNot' ? said.x !== culprit : said.x === culprit || said.y === culprit)

/* ---------- Scales: how many of one weigh the same as another ---------- */

export const WEIGHTS = ['pebble', 'shell', 'fish', 'anchor'] as const
export type Weight = (typeof WEIGHTS)[number]

/** Two pans that balance, each as how many of every item lie on it */
export interface Balance {
  left: Partial<Record<Weight, number>>
  right: Partial<Record<Weight, number>>
}

export function det(m: number[][]): number {
  if (m.length === 1) return m[0][0]
  return m[0].reduce((sum, v, c) => sum + (c % 2 ? -v : v) * det(m.slice(1).map((r) => r.filter((_, j) => j !== c))), 0)
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a))

/** Every balance these weights allow with a handful of items: a plus is on the left pan, a minus on the right */
function balances(w: readonly number[], pieces: number): number[][] {
  let rows: number[][] = [[]]
  for (let i = 0; i < w.length; i++) {
    // Up to six pebbles, which come first, and three of anything else
    const most = i === 0 ? 6 : 3
    rows = rows.flatMap((r) => Array.from({ length: 2 * most + 1 }, (_, k) => [...r, k - most]))
  }
  return rows.filter((r) => {
    const size = r.reduce((a, k) => a + Math.abs(k), 0)
    return size > 0 && size <= pieces && r.reduce((a, k, i) => a + k * w[i], 0) === 0 && r.reduce(gcd, 0) === 1
  })
}

/* ---------- Lock: which code opens it ---------- */

export interface Guess {
  code: number[]
  /** Digits right and in their place */
  placed: number
  /** Digits right but in the wrong place */
  moved: number
}

export function rate(code: readonly number[], secret: readonly number[]) {
  const placed = code.filter((n, i) => secret[i] === n).length
  return { placed, moved: code.filter((n) => secret.includes(n)).length - placed }
}

/** Every code of so many different digits from 1 up to top */
export function codes(length: number, top: number): number[][] {
  let out: number[][] = [[]]
  for (let i = 0; i < length; i++) out = out.flatMap((c) => Array.from({ length: top }, (_, k) => k + 1).filter((n) => !c.includes(n)).map((n) => [...c, n]))
  return out
}

/* ---------- Must: what follows from the rules ---------- */

export const THINGS = ['lamp', 'gate', 'bell', 'flag', 'fire', 'boat'] as const
export type Thing = (typeof THINGS)[number]
/** One thing in one of its two states: the lamp lit or dark, the gate open or shut */
export interface Fact {
  thing: Thing
  on: boolean
}
export interface Rule {
  if: Fact
  then: Fact
}
const not = (f: Fact): Fact => ({ ...f, on: !f.on })

/* ---------- Tiles: the missing piece of a 3 by 3 grid ---------- */

export const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star'] as const
export type Shape = (typeof SHAPES)[number]
export interface Tile {
  shape: Shape
  /** 1 to 3 */
  count: number
  /** 0 an outline, 1 half filled, 2 solid */
  fill: number
}

/** The four ways a feature can run through the grid: the same along each row, along each column, or each value once in every row and column, slanting either way */
export const RUNS = ['row', 'col', 'down', 'up'] as const
export type Run = (typeof RUNS)[number]
export const lane = (run: Run, r: number, c: number) => (run === 'row' ? r : run === 'col' ? c : run === 'down' ? (c - r + 3) % 3 : (r + c) % 3)

/* ---------- Puzzles ---------- */

export type Choice = { t: 'person'; v: Person } | { t: 'n'; v: number } | { t: 'code'; v: number[] } | { t: 'fact'; v: Fact } | { t: 'tile'; v: Tile }

export type Body =
  | { kind: 'seats'; people: Person[]; clues: SeatClue[]; seat: number }
  /** Exactly this many of the four told the truth */
  | { kind: 'suspects'; said: { who: Person; said: Said }[]; truths: number }
  /** How many pebbles weigh the same as one of these; the weights, in pebbles, are for the reveal */
  | { kind: 'scales'; balances: Balance[]; item: Weight; weights: Partial<Record<Weight, number>> }
  /** The code uses digits 1 to top, each at most once: the board has to say so, or more than one code fits */
  | { kind: 'lock'; top: number; guesses: Guess[] }
  /** What follows from the fact, step by step, is for the reveal */
  | { kind: 'must'; fact: Fact; rules: Rule[]; chain: Fact[] }
  /** Row by row; the ninth is missing */
  | { kind: 'tiles'; tiles: Tile[] }

export type PuzzleKind = Body['kind']
export const PUZZLE_KINDS: readonly PuzzleKind[] = ['seats', 'suspects', 'scales', 'lock', 'must', 'tiles']

export type Puzzle = Body & {
  choices: Choice[]
  /** The right choice's index */
  answer: number
}

/** Puts the right choice among the wrong ones; numbers stay in order, everything else is shuffled */
function offer(d: Dice, body: Body, right: Choice, wrong: Choice[]): Puzzle {
  const choices = right.t === 'n' ? [right, ...wrong].sort((a, b) => Number(a.v) - Number(b.v)) : d.shuffle([right, ...wrong])
  return { ...body, choices, answer: choices.indexOf(right) }
}

/** Deals one puzzle, or null when this deal came out unfair or dull */
type Maker = (d: Dice, depth: Depth) => Puzzle | null

const seats: Maker = (d, depth) => {
  const n = by(depth, 4, 5, 5)
  const people = d.shuffle(PEOPLE).slice(0, n)
  const row = d.shuffle(people)
  const pairs = people.flatMap((a) => people.filter((b) => b !== a).map((b) => [a, b] as const))
  const all: SeatClue[] = [
    ...pairs.map(([a, b]): SeatClue => ({ c: 'left', a, b })),
    ...pairs.filter(([a, b]) => a < b).flatMap(([a, b]): SeatClue[] => [{ c: 'next', a, b }, { c: 'apart', a, b }]),
    ...people.flatMap((a): SeatClue[] => [{ c: 'end', a }, { c: 'inner', a }]),
    ...people.flatMap((a) => row.map((_, seat): SeatClue => ({ c: 'not', a, seat }))),
  ]
  const clues = narrow(d.shuffle(all.filter((c) => seatHolds(c, row))), orders(people), seatHolds)
  if (!clues || clues.length > by(depth, 4, 5, 6) || clues.length < by(depth, 3, 4, 5)) return null
  // More than one kind of clue, or it is only a list to sort
  if (new Set(clues.map((c) => c.c)).size < 2) return null
  const seat = d.int(0, n - 1)
  const others = d.shuffle(people.filter((x) => x !== row[seat])).slice(0, 3)
  return offer(d, { kind: 'seats', people, clues: d.shuffle(clues), seat }, { t: 'person', v: row[seat] }, others.map((v) => ({ t: 'person', v })))
}

const suspects: Maker = (d, depth) => {
  const four = d.shuffle(PEOPLE).slice(0, 4)
  const truths = by(depth, 1, d.pick([1, 3]), 2)
  const said = four.map((who): { who: Person; said: Said } => {
    const rest = d.shuffle(four.filter((x) => x !== who))
    const roll = d.next()
    if (roll < 0.35) return { who, said: { s: 'was', x: rest[0] } }
    if (roll < 0.75) return { who, said: { s: 'wasNot', x: d.pick(four) } }
    return { who, said: { s: 'either', x: rest[0], y: rest[1] } }
  })
  // No two say the same thing, in whatever order they name people
  const same = new Set(said.map(({ said: x }) => (x.s === 'either' ? ['either', ...[x.x, x.y].sort()].join() : `${x.s},${x.x}`)))
  if (same.size < 4 || new Set(said.map((x) => x.said.s)).size < 2) return null
  const fits = four.filter((c) => said.filter((x) => saidTrue(x.said, c)).length === truths)
  if (fits.length !== 1) return null
  const right: Choice = { t: 'person', v: fits[0] }
  return offer(d, { kind: 'suspects', said, truths }, right, four.filter((x) => x !== fits[0]).map((v) => ({ t: 'person', v })))
}

const scales: Maker = (d, depth) => {
  const n = by(depth, 3, 3, 4)
  // A pebble weighs 1; the item asked about comes last
  const w = [1, ...d.distinct(n - 1, 2, by(depth, 6, 7, 7))]
  const target = n - 1
  // Never a scale that simply shows the answer
  const all = d.shuffle(balances(w, by(depth, 7, 6, 6)).filter((r) => r[target] >= 0 && !(r[target] !== 0 && r.every((k, i) => k === 0 || i === 0 || i === target))))
  // Shallow starts from one plain fact: something against pebbles alone
  const plain = depth === 'shallow' ? all.filter((r) => r[target] === 0) : []
  if (depth === 'shallow' && !plain.length) return null
  const rows = plain.slice(0, 1)
  for (const r of all) {
    if (rows.length === n - 1) break
    if (!rows.some((x) => x.every((k, i) => k === r[i]) || x.every((k, i) => k === -r[i]))) rows.push(r)
  }
  // The scales settle every weight only if none of them follows from the others
  if (rows.length < n - 1 || det([...rows, w]) === 0) return null
  const pan = (r: number[], side: 1 | -1) => Object.fromEntries(r.map((k, i) => [WEIGHTS[i], k * side] as const).filter(([, k]) => k > 0))
  const shown = d.shuffle(rows).map((r): Balance => ({ left: pan(r, 1), right: pan(r, -1) }))
  const v = w[target]
  const low = d.int(Math.max(1, v - 3), v)
  const numbers = [0, 1, 2, 3].map((k) => low + k)
  return offer(d, { kind: 'scales', balances: shown, item: WEIGHTS[target], weights: Object.fromEntries(w.map((v, i) => [WEIGHTS[i], v])) }, { t: 'n', v }, numbers.filter((x) => x !== v).map((x) => ({ t: 'n', v: x })))
}

const lock: Maker = (d, depth) => {
  const top = by(depth, 6, 8, 6)
  const all = codes(by(depth, 3, 3, 4), top)
  const secret = d.pick(all)
  const tries = d.shuffle(all.filter((c) => c !== secret)).slice(0, 24).map((code): Guess => ({ code, ...rate(code, secret) }))
  // A try with every digit right would leave only the order to find
  const fair = tries.filter((g) => g.placed + g.moved < secret.length)
  const holds = (g: Guess, s: number[]) => {
    const r = rate(g.code, s)
    return r.placed === g.placed && r.moved === g.moved
  }
  const guesses = narrow(fair, all, holds)
  if (!guesses || guesses.length > by(depth, 4, 4, 5)) return null
  // The wrong codes are the ones that fit all but a try or two
  const near = d
    .shuffle(all.filter((c) => c !== secret))
    .map((c) => ({ c, fits: guesses.filter((g) => holds(g, c)).length }))
    .sort((a, b) => b.fits - a.fits)
    .slice(0, 3)
  return offer(d, { kind: 'lock', top, guesses }, { t: 'code', v: secret }, near.map(({ c }) => ({ t: 'code', v: c })))
}

const must: Maker = (d, depth) => {
  const steps = by(depth, 2, 3, 3)
  const traps = by(depth, 1, 1, 2)
  const facts = d.shuffle(THINGS).slice(0, steps + 1 + traps).map((thing): Fact => ({ thing, on: d.chance(0.5) }))
  const chain = facts.slice(0, steps + 1)
  const loose = facts.slice(steps + 1)
  // Past shallow a rule may be told backwards: "if B is not so, neither is A"
  const tell = (a: Fact, b: Fact): Rule => (depth !== 'shallow' && d.chance(0.5) ? { if: not(b), then: not(a) } : { if: a, then: b })
  // A loose thing leads into the chain, so nothing is ever known about it: reading its rule the wrong way round is the trap
  const into = d.shuffle(chain.slice(1))
  const rules = d.shuffle([...chain.slice(1).map((b, i) => tell(chain[i], b)), ...loose.map((m, i) => tell(m, into[i]))])
  const wrong = [not(d.pick(chain.slice(1, -1))), ...(traps === 1 ? [loose[0], not(loose[0])] : loose.map((m) => (d.chance(0.7) ? m : not(m))))]
  return offer(d, { kind: 'must', fact: chain[0], rules, chain }, { t: 'fact', v: chain[steps] }, wrong.map((v) => ({ t: 'fact', v })))
}

const tiles: Maker = (d, depth) => {
  const values = { shape: d.shuffle(SHAPES).slice(0, 3), count: d.shuffle([1, 2, 3]), fill: d.shuffle([0, 1, 2]) }
  const features = d.shuffle(['shape', 'count', 'fill'] as const)
  // Shallow holds one feature still
  const moving = features.slice(0, by(depth, 2, 3, 3))
  const runs = Object.fromEntries(moving.map((f) => [f, d.pick(RUNS)])) as Partial<Record<keyof Tile, Run>>
  const slants = moving.filter((f) => runs[f] === 'down' || runs[f] === 'up').length
  if (slants < by(depth, 1, 1, 2) || new Set(moving.map((f) => runs[f])).size < 2) return null
  const pick = (f: keyof Tile, r: number, c: number) => values[f][runs[f] ? lane(runs[f], r, c) : 0]
  const grid = Array.from({ length: 9 }, (_, i): Tile => {
    const [r, c] = [Math.floor(i / 3), i % 3]
    return { shape: pick('shape', r, c) as Shape, count: pick('count', r, c) as number, fill: pick('fill', r, c) as number }
  })
  const right = grid[8]
  // Two features, right or wrong each: every value shows twice among the choices, so none stands out
  const [f, g] = moving
  const other = (k: keyof Tile) => d.pick((values[k] as readonly (Shape | number)[]).filter((v) => v !== right[k]))
  const [a, b] = [{ [f]: other(f) }, { [g]: other(g) }]
  const wrong = [{ ...right, ...a }, { ...right, ...b }, { ...right, ...a, ...b }]
  return offer(d, { kind: 'tiles', tiles: grid.slice(0, 8) }, { t: 'tile', v: right }, wrong.map((v) => ({ t: 'tile', v })))
}

const MAKERS: Record<PuzzleKind, Maker> = { seats, suspects, scales, lock, must, tiles }

/** Deals a puzzle of a kind: the same seed and depth give the same one on every phone */
export function makePuzzle(depth: Depth, kind: PuzzleKind, seed: number): Puzzle {
  const d = dice(seed)
  for (let i = 0; i < 5000; i++) {
    const p = MAKERS[kind](d, depth)
    if (p) return p
  }
  throw new Error(`no fair ${kind} puzzle for ${depth} ${seed}`)
}
