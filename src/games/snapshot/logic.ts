import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Snapshot: everyone in a room studies the same busy harbour, then it is gone and questions
  about it go round the table. Each question offers four choices. A right answer passes
  the next question on; a miss, or a turn that runs out, costs a life and passes the same
  question to the next player with the wrong choice crossed out. Two lives each. Each time
  someone is knocked out, everyone still standing scores a point, so the last players
  standing share the most points and the win.

  The harbour is dealt from a seed, so every phone draws the same scene and asks the same
  questions. Rooms only.
*/

/* ---------- The harbour ---------- */

export const COLOURS = ['red', 'yellow', 'green', 'blue', 'orange', 'white'] as const
export type Colour = (typeof COLOURS)[number]

/** Things that may or may not be about the harbour, for "which of these was there" */
export const THINGS = ['anchor', 'lifebuoy', 'seal', 'barrel', 'kayak', 'net', 'bicycle', 'umbrella'] as const
export type Thing = (typeof THINGS)[number]

export interface Boat {
  hull: Colour
  flag: Colour
  number: number
}

export interface Scene {
  /** Left to right; no two share a hull colour or a number */
  boats: Boat[]
  penguins: number
  crates: number
  gulls: number
  /** Left to right */
  buoys: Colour[]
  /** The flags strung over the harbour office, left to right */
  bunting: Colour[]
  lighthouse: Colour
  /** The hour on the harbour clock, 1 to 12 */
  clock: number
  /** The odd things lying about, never more than one of each */
  things: Thing[]
  /** For the drawing's own small variations, so every phone draws them alike */
  seed: number
}

/* ---------- Depth ---------- */

interface Level {
  boats: number
  penguins: [number, number]
  crates: [number, number]
  gulls: [number, number]
  buoys: [number, number]
  bunting: [number, number]
  things: number
  /** The highest boat number */
  numbers: number
  /** How long everyone studies the scene */
  studyMs: number
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { boats: 2, penguins: [2, 5], crates: [1, 4], gulls: [1, 3], buoys: [2, 3], bunting: [3, 4], things: 2, numbers: 20, studyMs: 20000 },
  mid: { boats: 3, penguins: [3, 7], crates: [2, 6], gulls: [2, 5], buoys: [3, 4], bunting: [4, 5], things: 3, numbers: 60, studyMs: 15000 },
  deep: { boats: 4, penguins: [4, 9], crates: [3, 8], gulls: [2, 6], buoys: [3, 5], bunting: [5, 6], things: 3, numbers: 99, studyMs: 12000 },
}

/** Seconds a player has for a turn; running out counts as a miss */
export const TURN_MS = 15000
export const LIVES = 2
/** Questions asked about each scene before the next one comes up */
export const QUESTIONS_PER_SCENE = 6

/** Scenes in a match, at most: the match ends sooner once the last players are standing */
export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/** Deals a harbour from a seed: the same seed and depth give the same scene on every phone */
export function makeScene(depth: Depth, seed: number): Scene {
  const d = dice(seed)
  const L = LEVELS[depth]
  const between = ([lo, hi]: [number, number]) => d.int(lo, hi)
  const hulls = d.shuffle(COLOURS).slice(0, L.boats)
  const numbers = d.distinct(L.boats, 1, L.numbers)
  const boats = hulls.map((hull, i) => ({ hull, number: numbers[i], flag: d.pick(COLOURS.filter((c) => c !== hull)) }))
  const buoys = Array.from({ length: between(L.buoys) }, () => d.pick(COLOURS.filter((c) => c !== 'white')))
  const bunting = Array.from({ length: between(L.bunting) }, () => d.pick(COLOURS))
  return {
    boats,
    penguins: between(L.penguins),
    crates: between(L.crates),
    gulls: between(L.gulls),
    buoys,
    bunting,
    lighthouse: d.pick(COLOURS.filter((c) => c !== 'white')),
    clock: d.int(1, 12),
    things: d.shuffle(THINGS).slice(0, L.things),
    seed,
  }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Questions ---------- */

/** A choice, as the question offers it: a number, a colour, an hour or a thing */
export type Choice = { t: 'n'; v: number } | { t: 'c'; v: Colour } | { t: 'h'; v: number } | { t: 'thing'; v: Thing }

export type Ask =
  /** How many penguins, crates or gulls, or flags on the bunting */
  | { kind: 'count'; what: 'penguins' | 'crates' | 'gulls' | 'bunting' }
  /** How many buoys of a colour */
  | { kind: 'buoys'; colour: Colour }
  /** The number on the boat with this hull */
  | { kind: 'boatNumber'; hull: Colour }
  /** The hull of the boat with this number */
  | { kind: 'boatHull'; number: number }
  /** The flag on the boat with this number */
  | { kind: 'boatFlag'; number: number }
  /** The hull of the boat furthest left or right */
  | { kind: 'end'; side: 'left' | 'right' }
  | { kind: 'clock' }
  | { kind: 'lighthouse' }
  /** Which of four things was lying about */
  | { kind: 'there' }

export interface Question {
  ask: Ask
  choices: Choice[]
  /** The right choice's index */
  answer: number
}

export const ASK_KINDS: Ask['kind'][] = ['count', 'buoys', 'boatNumber', 'boatHull', 'boatFlag', 'end', 'clock', 'lighthouse', 'there']

/** Three numbers near the answer and the answer, shuffled; never below 0 */
function nearby(d: Dice, answer: number, lo = 0): number[] {
  const near = d.shuffle([-3, -2, -1, 1, 2, 3].map((k) => answer + k).filter((n) => n >= lo)).slice(0, 3)
  return d.shuffle([answer, ...near])
}

/** The answer and three other colours, shuffled; others from the scene first, so a choice is never a give-away */
function colours(d: Dice, answer: Colour, seen: Colour[], pool: readonly Colour[] = COLOURS): Colour[] {
  const others = [...new Set([...d.shuffle(seen), ...d.shuffle(pool)])].filter((c) => c !== answer).slice(0, 3)
  return d.shuffle([answer, ...others])
}

function question(ask: Ask, choices: Choice[], right: Choice): Question {
  const answer = choices.findIndex((c) => c.t === right.t && c.v === right.v)
  return { ask, choices, answer }
}

/** One question of a kind about the scene, or null when the scene cannot ask it fairly */
function make(d: Dice, kind: Ask['kind'], s: Scene): Question | null {
  const num = (v: number): Choice => ({ t: 'n', v })
  const col = (v: Colour): Choice => ({ t: 'c', v })
  if (kind === 'count') {
    const what = d.pick(['penguins', 'crates', 'gulls', 'bunting'] as const)
    const n = what === 'bunting' ? s.bunting.length : s[what]
    return question({ kind, what }, nearby(d, n, 1).map(num), num(n))
  }
  if (kind === 'buoys') {
    const colour = d.pick(s.buoys)
    const n = s.buoys.filter((b) => b === colour).length
    return question({ kind, colour }, nearby(d, n, 0).map(num), num(n))
  }
  const boat = d.pick(s.boats)
  if (kind === 'boatNumber') {
    // The other boats' numbers come first, so the choices test which boat carried which
    const others = s.boats.filter((b) => b !== boat).map((b) => b.number)
    const fill = nearby(d, boat.number, 1).filter((n) => n !== boat.number && !others.includes(n))
    return question({ kind, hull: boat.hull }, d.shuffle([boat.number, ...[...others, ...fill].slice(0, 3)]).map(num), num(boat.number))
  }
  const hulls = s.boats.map((b) => b.hull)
  if (kind === 'boatHull') return question({ kind, number: boat.number }, colours(d, boat.hull, hulls).map(col), col(boat.hull))
  if (kind === 'boatFlag') return question({ kind, number: boat.number }, colours(d, boat.flag, [boat.hull, ...s.boats.map((b) => b.flag)]).map(col), col(boat.flag))
  if (kind === 'end') {
    if (s.boats.length < 2) return null
    const side = d.pick(['left', 'right'] as const)
    const b = side === 'left' ? s.boats[0] : s.boats[s.boats.length - 1]
    return question({ kind, side }, colours(d, b.hull, hulls).map(col), col(b.hull))
  }
  if (kind === 'clock') {
    const near = d.shuffle([-3, -2, -1, 1, 2, 3, 6].map((k) => ((s.clock - 1 + k + 12) % 12) + 1)).slice(0, 3)
    return question({ kind }, d.shuffle([s.clock, ...near]).map((v) => ({ t: 'h', v })), { t: 'h', v: s.clock })
  }
  if (kind === 'lighthouse') return question({ kind }, colours(d, s.lighthouse, [], COLOURS.filter((c) => c !== 'white')).map(col), col(s.lighthouse))
  // there: one thing that was lying about, three that were not
  const absent = d.shuffle(THINGS.filter((x) => !s.things.includes(x))).slice(0, 3)
  const present = d.pick(s.things)
  return question({ kind }, d.shuffle([present, ...absent]).map((v) => ({ t: 'thing', v })), { t: 'thing', v: present })
}

/**
 * The questions for a scene, the same on every phone: kinds rotate so a scene asks about
 * many parts of the harbour, and no question is asked twice
 */
export function makeQuestions(scene: Scene, seed: number, n: number = QUESTIONS_PER_SCENE): Question[] {
  const d = dice(seed ^ 0x5eed)
  const out: Question[] = []
  let kinds: Ask['kind'][] = []
  for (let tries = 0; out.length < n && tries < 200; tries++) {
    if (!kinds.length) kinds = d.shuffle(ASK_KINDS)
    const q = make(d, kinds.pop()!, scene)
    if (q && !out.some((o) => JSON.stringify(o.ask) === JSON.stringify(q.ask))) out.push(q)
  }
  return out
}

/* ---------- Turns and lives ---------- */

export interface Play {
  /** Everyone in the match, in seat order */
  order: string[]
  lives: Record<string, number>
  /** Whose turn it is */
  turn: string
  /** The question being asked, by its index in the scene */
  q: number
  /** Choices crossed out on this question by earlier misses */
  crossed: number[]
}

export const startPlay = (order: string[]): Play => ({ order, lives: Object.fromEntries(order.map((id) => [id, LIVES])), turn: order[0], q: 0, crossed: [] })

export const standing = (p: Pick<Play, 'order' | 'lives'>) => p.order.filter((id) => (p.lives[id] ?? 0) > 0)

/** The next player still standing after this one, round the table */
export function nextAfter(p: Pick<Play, 'order' | 'lives'>, id: string): string {
  const at = p.order.indexOf(id)
  for (let k = 1; k <= p.order.length; k++) {
    const next = p.order[(at + k) % p.order.length]
    if ((p.lives[next] ?? 0) > 0) return next
  }
  return id
}

/** How many may still be standing when the match ends: two, or one when only two began */
export const finalists = (players: number) => (players > 2 ? 2 : 1)

export const isOver = (p: Pick<Play, 'order' | 'lives'>) => standing(p).length <= finalists(p.order.length)

export type Outcome =
  | { kind: 'right' }
  /** A miss that passes the question on */
  | { kind: 'miss'; out: boolean }
  /** A miss after which only the right choice was left: the answer is shown and the next question comes */
  | { kind: 'revealed'; out: boolean }

export interface Step {
  play: Play
  outcome: Outcome
  /** Who was knocked out by this turn, if anyone */
  out: string | null
}

/**
 * The player whose turn it is answers, or lets the clock run out (null). A right answer
 * moves on to the next question and the next player. A miss costs a life, crosses the
 * choice out, and passes the same question on; once only the right choice is left, the
 * answer is shown and the next question goes to the next player
 */
export function answer(p: Play, q: Question, choice: number | null): Step {
  if (choice === q.answer) return { play: { ...p, q: p.q + 1, crossed: [], turn: nextAfter(p, p.turn) }, outcome: { kind: 'right' }, out: null }
  const lives = { ...p.lives, [p.turn]: Math.max(0, (p.lives[p.turn] ?? 0) - 1) }
  const out = lives[p.turn] === 0 ? p.turn : null
  const crossed = choice === null || p.crossed.includes(choice) ? p.crossed : [...p.crossed, choice]
  const next = nextAfter({ order: p.order, lives }, p.turn)
  if (crossed.length >= q.choices.length - 1)
    return { play: { ...p, lives, q: p.q + 1, crossed: [], turn: next }, outcome: { kind: 'revealed', out: !!out }, out }
  return { play: { ...p, lives, crossed, turn: next }, outcome: { kind: 'miss', out: !!out }, out }
}

/** A player who leaves the match is out; if it was their turn, it passes on with the question as it stood */
export function drop(p: Play, id: string): Play {
  if (!(id in p.lives) || p.lives[id] === 0) return p
  const lives = { ...p.lives, [id]: 0 }
  return { ...p, lives, turn: p.turn === id ? nextAfter({ order: p.order, lives }, id) : p.turn }
}

/** Points for a knockout: everyone still standing outlasted one more player */
export function knockoutPoints(scores: Record<string, number>, p: Pick<Play, 'order' | 'lives'>): Record<string, number> {
  const next = { ...scores }
  for (const id of standing(p)) next[id] = (next[id] ?? 0) + 1
  return next
}

/** Whether a choice index from a room could be real for this question */
export const validChoice = (q: Question, choice: number | null) => choice === null || (Number.isInteger(choice) && choice >= 0 && choice < q.choices.length)
