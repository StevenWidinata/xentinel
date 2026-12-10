import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'
import type { Cell, Symbol } from '../fold-lines/logic'

/* What a Buzz Rush question is made of, and the small helpers every question maker shares */

export type Kind = 'maths' | 'memory' | 'logic' | 'spatial'

export const COLOURS = ['red', 'yellow', 'green', 'blue', 'orange', 'white'] as const
export type Colour = (typeof COLOURS)[number]

/** Compass points, clockwise from north */
export const DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type Dir = (typeof DIRS)[number]

/** A word the board looks up in the player's language, under buzz.word */
export type WordKey = string

/** A line of words the board looks up, with its blanks filled in; a blank can itself be a word to look up */
export interface Text {
  key: string
  vars?: Record<string, string | number | { word: WordKey }>
}

/**
 * One thing on screen: a number, a bit of literal text, a symbol, a word, an arrow, a
 * small grid of squares, a clock face, a cube net, a short row of other tokens shown as
 * one choice, or the gap the question asks about
 */
export type Token =
  | { t: 'num'; v: number }
  | { t: 'frac'; n: number; d: number }
  | { t: 'txt'; v: string }
  | { t: 'sym'; v: Symbol; c?: Colour }
  | { t: 'word'; v: WordKey }
  | { t: 'say'; v: Text }
  | { t: 'arrow'; v: Dir; n?: number }
  | { t: 'grid'; n: number; on: number[]; dot?: number }
  | { t: 'clock'; h: number; m: number; mirror?: boolean }
  | { t: 'net'; cells: Cell[]; symbols: Symbol[] }
  | { t: 'row'; items: Token[] }
  | { t: 'gap' }

export type Line = Token[]

export type Answer = { type: 'number'; value: number } | { type: 'choice'; choices: Token[]; index: number }

/** A question before the dealer adds its kind and maker */
export interface Body {
  text: Text
  /** Up with the question the whole time */
  show?: Line[]
  /** Memory questions: shown first, then hidden before the question appears */
  flash?: { lines: Line[]; ms: number }
  answer: Answer
}

export interface Question extends Body {
  kind: Kind
  /** Which maker dealt it, so a match can keep from asking the same sort twice running */
  maker: string
}

export interface Maker {
  id: string
  kind: Kind
  /** Depths it deals at; every depth when left out */
  depths?: readonly Depth[]
  make: (d: Dice, depth: Depth) => Body
}

/* ---------- Dice ---------- */

export interface Dice {
  next: () => number
  /** A whole number from lo to hi, both included */
  int: (lo: number, hi: number) => number
  pick: <T>(list: readonly T[]) => T
  shuffle: <T>(list: readonly T[]) => T[]
  chance: (p: number) => boolean
  /** n different whole numbers from lo to hi */
  distinct: (n: number, lo: number, hi: number) => number[]
}

export function dice(seed: number): Dice {
  const next = rng(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]
  const shuffle = <T,>(list: readonly T[]): T[] => {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  const distinct = (n: number, lo: number, hi: number) => {
    if (hi - lo + 1 < n) throw new Error(`can't pick ${n} from ${lo}..${hi}`)
    const seen = new Set<number>()
    while (seen.size < n) seen.add(int(lo, hi))
    return [...seen]
  }
  return { next, int, pick, shuffle, chance: (p) => next() < p, distinct }
}

/* ---------- Depth ---------- */

export const level = (depth: Depth) => (depth === 'shallow' ? 0 : depth === 'mid' ? 1 : 2)
/** The value for a depth: easy, medium or hard */
export const by = <T,>(depth: Depth, easy: T, medium: T, hard: T): T => [easy, medium, hard][level(depth)]

/* ---------- Building questions ---------- */

export const num = (v: number): Token => ({ t: 'num', v })
export const txt = (v: string): Token => ({ t: 'txt', v })
export const word = (v: WordKey): Token => ({ t: 'word', v })
export const sym = (v: Symbol, c?: Colour): Token => (c ? { t: 'sym', v, c } : { t: 'sym', v })
export const gap: Token = { t: 'gap' }
export const say = (key: string, vars?: Text['vars']): Token => ({ t: 'say', v: { key, vars } })
export const text = (key: string, vars?: Text['vars']): Text => (vars ? { key, vars } : { key })

export const typed = (value: number): Answer => ({ type: 'number', value })

/** Real minus, times and divide signs for an expression */
export const sign = { add: '+', sub: '−', mul: '×', div: '÷' } as const

/** A token as a short string, so two that look the same compare equal, however deeply nested */
export const tokenKey = (tk: Token): string => canonical(tk)

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return JSON.stringify(v)
}

/**
 * Four choices: the answer and the first three of the others that differ from it and
 * from each other, in a shuffled order. Makers hand over enough others; this throws if not
 */
export function fourOf(d: Dice, answer: Token, others: readonly Token[]): Answer {
  const seen = new Set([tokenKey(answer)])
  const wrong: Token[] = []
  for (const o of others) {
    const k = tokenKey(o)
    if (seen.has(k)) continue
    seen.add(k)
    wrong.push(o)
    if (wrong.length === 3) break
  }
  if (wrong.length < 3) throw new Error('not enough different choices')
  const choices = d.shuffle([answer, ...wrong])
  return { type: 'choice', choices, index: choices.indexOf(answer) }
}

/** How long a memory question's items stay up: longer for more of them, quicker the deeper */
export const flashMs = (depth: Depth, items: number) => Math.max(2500, 800 + items * by(depth, 1000, 800, 650))

/** Minutes after midnight as a clock reads it, "9:05"; hours run 1 to 12 */
export function clockTime(minutes: number) {
  const m = ((minutes % 720) + 720) % 720
  const h = Math.floor(m / 60)
  return `${h === 0 ? 12 : h}:${String(m % 60).padStart(2, '0')}`
}

/* ---------- Grids of squares ---------- */

/** Cells of an n by n grid count along each row from the top left */
export type Pattern = number[]

const sortCells = (cells: Iterable<number>) => [...cells].sort((a, b) => a - b)
export const patternKey = (p: Pattern) => sortCells(p).join(',')

/** A quarter turn clockwise */
export const turn = (n: number, p: Pattern): Pattern =>
  sortCells(
    p.map((c) => {
      // (x, y) lands at (n - 1 - y, x)
      const [x, y] = [c % n, Math.floor(c / n)]
      return x * n + (n - 1 - y)
    }),
  )

/** Flipped left to right */
export const flipLR = (n: number, p: Pattern): Pattern => sortCells(p.map((c) => Math.floor(c / n) * n + (n - 1 - (c % n))))
/** Flipped top to bottom */
export const flipTB = (n: number, p: Pattern): Pattern => sortCells(p.map((c) => (n - 1 - Math.floor(c / n)) * n + (c % n)))

export const turns = (n: number, p: Pattern, k: number): Pattern => {
  let out = sortCells(p)
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) out = turn(n, out)
  return out
}

/** The eight ways a pattern can be turned or flipped, starting with itself */
export function images(n: number, p: Pattern): Pattern[] {
  const out: Pattern[] = []
  for (const q of [p, flipLR(n, p)]) for (let k = 0; k < 4; k++) out.push(turns(n, q, k))
  return out
}

/** A pattern with no mirror line and no turn that maps it onto itself: all eight images differ */
export const lopsided = (n: number, p: Pattern) => new Set(images(n, p).map(patternKey)).size === 8

/** Whether a pattern reads the same flipped left to right or top to bottom */
export const hasMirrorLine = (n: number, p: Pattern) =>
  patternKey(flipLR(n, p)) === patternKey(p) || patternKey(flipTB(n, p)) === patternKey(p)

/** k joined squares grown at random in an n by n grid */
export function blob(d: Dice, n: number, k: number): Pattern {
  const on = new Set([d.int(0, n * n - 1)])
  while (on.size < k) {
    const c = d.pick([...on])
    const [x, y] = [c % n, Math.floor(c / n)]
    const [dx, dy] = d.pick([
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
    const [nx, ny] = [x + dx, y + dy]
    if (nx >= 0 && ny >= 0 && nx < n && ny < n) on.add(ny * n + nx)
  }
  return sortCells(on)
}

/** A joined shape with no symmetry at all, so its turns and mirror images all differ */
export function lopsidedBlob(d: Dice, n: number, k: number): Pattern {
  for (;;) {
    const p = blob(d, n, k)
    if (lopsided(n, p)) return p
  }
}

export const grid = (n: number, on: Pattern, dot?: number): Token => (dot === undefined ? { t: 'grid', n, on: sortCells(on) } : { t: 'grid', n, on: sortCells(on), dot })

/** The pattern with one lit square moved to an unlit one */
export function nudge(d: Dice, n: number, p: Pattern): Pattern {
  const off = Array.from({ length: n * n }, (_, i) => i).filter((c) => !p.includes(c))
  const drop = d.pick(p)
  return sortCells([...p.filter((c) => c !== drop), d.pick(off)])
}
