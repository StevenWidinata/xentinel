import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Glint Grid: gems, each its own colour and cut and carrying a number from 1 to 9, show on
  a grid, then vanish. The player puts every gem back in its square and sets its number.
  Then come quick questions about where the gems really were: a row's sum, the number at
  a spot, where a gem sat, which gem carried the most or least, how many carried more than
  some number. Only after the questions is the real layout shown.

  A gem in its right square scores 2, its right number 1 more (the number counts even if
  the square is wrong: it is a memory of that gem), and each question right scores 2.

  Pure and seeded like the other games, so every phone in a room deals the same grid.
*/

/** The colours a gem comes in; each also has a name, and the cut always differs too, so colour is never the only cue */
export const COLOURS = ['red', 'gold', 'green', 'blue', 'violet', 'white'] as const
export type Colour = (typeof COLOURS)[number]
export const CUTS = ['round', 'square', 'diamond', 'triangle', 'hexagon'] as const
export type Cut = (typeof CUTS)[number]

export interface Gem {
  colour: Colour
  cut: Cut
  number: number
  /** Where it sits, as row * size + column */
  cell: number
}

/* ---------- Depth ---------- */

interface Level {
  size: number
  gems: number
  lookMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { size: 5, gems: 4, lookMs: 10000 },
  mid: { size: 6, gems: 5, lookMs: 12000 },
  deep: { size: 7, gems: 7, lookMs: 14000 },
}
export const MAX_SIZE = 7
export const MAX_GEMS = 7

/* ---------- Scoring ---------- */

export const SQUARE_POINTS = 2
export const NUMBER_POINTS = 1
export const QUESTION_POINTS = 2
/** In a room a question answered right and fast earns up to this much more */
export const SPEED_BONUS = 1
/** Seconds to answer each question */
export const QUESTION_MS = 15000

/* ---------- Options ---------- */

/** Seconds to put the gems back */
export const TIME_CHOICES = [45, 60, 90] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 60

/** Questions after each placing */
export const QUESTION_CHOICES = [3, 5] as const
export type Questions = (typeof QUESTION_CHOICES)[number]
export const DEFAULT_QUESTIONS: Questions = 3

export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 3

export interface GlintOptions {
  time: Time
  questions: Questions
}

export const DEFAULT_OPTIONS: GlintOptions = { time: DEFAULT_TIME, questions: DEFAULT_QUESTIONS }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readGlintOptions(raw: Partial<Record<string, string | null>> | undefined): GlintOptions {
  const time = Number(raw?.time)
  const questions = Number(raw?.questions)
  return {
    time: raw?.time && (TIME_CHOICES as readonly number[]).includes(time) ? (time as Time) : DEFAULT_TIME,
    questions: raw?.questions && (QUESTION_CHOICES as readonly number[]).includes(questions) ? (questions as Questions) : DEFAULT_QUESTIONS,
  }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeGlintOptions = (o: GlintOptions): Record<string, string> => ({ time: String(o.time), questions: String(o.questions) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Questions ---------- */

export type Question =
  /** Add up the numbers on the gems in one row or column */
  | { kind: 'sum'; line: 'row' | 'col'; index: number; answer: number }
  /** The number on the gem that sat in this square */
  | { kind: 'at'; cell: number; answer: number }
  /** Tap the square where this gem sat */
  | { kind: 'where'; gem: number; answer: number }
  /** Which of these gems carried the biggest (or smallest) number: pick one */
  | { kind: 'most'; which: 'big' | 'small'; choices: number[]; answer: number }
  /** How many gems carried a number above this one */
  | { kind: 'count'; over: number; answer: number }

export type QuestionKind = Question['kind']
export const QUESTION_KINDS: QuestionKind[] = ['sum', 'at', 'where', 'most', 'count']

/** How a question is answered: a typed number, a tapped square, or a picked gem */
export const answerType = (q: Question): 'number' | 'cell' | 'gem' => (q.kind === 'where' ? 'cell' : q.kind === 'most' ? 'gem' : 'number')

/* ---------- Dealing ---------- */

export interface Round {
  size: number
  gems: Gem[]
  lookMs: number
  questions: Question[]
}

const lineOf = (size: number, line: 'row' | 'col', index: number) => (c: number) => (line === 'row' ? Math.floor(c / size) : c % size) === index

/** One question of a kind, or null when this layout cannot ask it fairly */
function ask(d: Dice, kind: QuestionKind, size: number, gems: Gem[]): Question | null {
  if (kind === 'sum') {
    // A line with two gems or more, so the sum is more than a single number
    const lines = (['row', 'col'] as const).flatMap((line) =>
      Array.from({ length: size }, (_, index) => ({ line, index, on: gems.filter((g) => lineOf(size, line, index)(g.cell)) })).filter((l) => l.on.length >= 2),
    )
    if (!lines.length) return null
    const l = d.pick(lines)
    return { kind: 'sum', line: l.line, index: l.index, answer: l.on.reduce((a, g) => a + g.number, 0) }
  }
  if (kind === 'at') {
    const g = d.pick(gems)
    return { kind: 'at', cell: g.cell, answer: g.number }
  }
  if (kind === 'where') {
    const i = d.int(0, gems.length - 1)
    return { kind: 'where', gem: i, answer: gems[i].cell }
  }
  if (kind === 'most') {
    // Four gems to choose from, the one asked for alone at its end
    const which = d.pick(['big', 'small'] as const)
    const choices = d.shuffle(gems.map((_, i) => i)).slice(0, 4)
    const nums = choices.map((i) => gems[i].number)
    const target = which === 'big' ? Math.max(...nums) : Math.min(...nums)
    if (nums.filter((n) => n === target).length !== 1) return null
    return { kind: 'most', which, choices, answer: choices[nums.indexOf(target)] }
  }
  // More than some number, where the count is neither none nor all
  const over = d.int(3, 7)
  const answer = gems.filter((g) => g.number > over).length
  if (answer === 0 || answer === gems.length) return null
  return { kind: 'count', over, answer }
}

/** Deals a round from a seed: the same seed, depth and question count give the same round on every phone */
export function makeRound(depth: Depth, seed: number, questions: number = DEFAULT_QUESTIONS): Round {
  const d = dice(seed)
  const { size, gems: n, lookMs } = LEVELS[depth]
  // Every gem a pairing of colour and cut that no other gem has. Colours go round all six
  // before one comes back, and a colour that comes back always comes in another cut
  const colours = d.shuffle(COLOURS)
  const cuts = d.shuffle(CUTS)
  const picked = Array.from({ length: n }, (_, i) => ({ colour: colours[i % COLOURS.length], cut: cuts[(i + Math.floor(i / COLOURS.length)) % CUTS.length] }))
  const cells = d.shuffle(Array.from({ length: size * size }, (_, i) => i)).slice(0, n)
  const gems: Gem[] = picked.map((l, i) => ({ ...l, number: d.int(1, 9), cell: cells[i] }))

  // Questions of different kinds while kinds last, each one the layout can ask fairly
  const asked: Question[] = []
  let kinds: QuestionKind[] = []
  for (let tries = 0; asked.length < questions && tries < 200; tries++) {
    if (!kinds.length) kinds = d.shuffle(QUESTION_KINDS)
    // A few goes at each kind before moving on, so a small layout still mixes kinds
    const kind = kinds.pop()!
    let q: Question | null = null
    for (let go = 0; !q && go < 4; go++) q = ask(d, kind, size, gems)
    if (q && !asked.some((a) => JSON.stringify(a) === JSON.stringify(q))) asked.push(q)
  }
  return { size, gems, lookMs, questions: asked }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Checking ---------- */

/** Where the player put each gem, and the number they gave it; null for not done */
export interface Placed {
  cell: number | null
  number: number | null
}

export const emptyPlacement = (round: Round): Placed[] => round.gems.map(() => ({ cell: null, number: null }))

/** The next gem still missing its square or its number, after this one; null when all are done */
export function nextOpen(placed: Placed[], from: number): number | null {
  for (let k = 1; k <= placed.length; k++) {
    const i = (from + k) % placed.length
    if (placed[i].cell === null || placed[i].number === null) return i
  }
  return null
}

export interface PlaceCheck {
  /** Per gem: right square, right number */
  gems: { square: boolean; number: boolean }[]
  squares: number
  numbers: number
  points: number
}

/** Marks a placement: 2 for each gem in its square, 1 more for each right number */
export function checkPlacement(round: Round, placed: readonly Placed[]): PlaceCheck {
  const gems = round.gems.map((g, i) => ({ square: placed[i]?.cell === g.cell, number: placed[i]?.number === g.number }))
  const squares = gems.filter((g) => g.square).length
  const numbers = gems.filter((g) => g.number).length
  return { gems, squares, numbers, points: squares * SQUARE_POINTS + numbers * NUMBER_POINTS }
}

/** Whether an answer is right; null is no answer */
export const isRight = (q: Question, answer: number | null) => answer === q.answer

/** The most a round can score */
export const best = (round: Round) => round.gems.length * (SQUARE_POINTS + NUMBER_POINTS) + round.questions.length * QUESTION_POINTS

/** In a room a right answer also earns up to 1 more, the sooner it came */
export function questionPoints(right: boolean, ms: number, limitMs: number = QUESTION_MS) {
  if (!right) return 0
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return QUESTION_POINTS + Math.round(SPEED_BONUS * share)
}

/** Whether a placement from a room could be real: one entry per gem, squares on the grid and not shared, numbers 1 to 9 */
export function validPlacement(round: Round, placed: readonly Placed[]): boolean {
  if (placed.length !== round.gems.length) return false
  const cells = placed.map((p) => p.cell).filter((c): c is number => c !== null)
  if (new Set(cells).size !== cells.length) return false
  return placed.every(
    (p) =>
      (p.cell === null || (Number.isInteger(p.cell) && p.cell >= 0 && p.cell < round.size * round.size)) &&
      (p.number === null || (Number.isInteger(p.number) && p.number >= 1 && p.number <= 9)),
  )
}

/** Whether an answer from a room fits its question: a square on the grid, one of the gems offered, or a sensible count */
export function validAnswer(round: Round, q: Question, answer: number | null): boolean {
  if (answer === null) return true
  if (!Number.isInteger(answer)) return false
  const t = answerType(q)
  if (t === 'cell') return answer >= 0 && answer < round.size * round.size
  if (t === 'gem') return q.kind === 'most' && q.choices.includes(answer)
  return answer >= 0 && answer <= 999
}
