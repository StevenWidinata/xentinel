import type { Depth } from '../../store/settings'
import { rng } from '../iceberg-sum/logic'

/*
  Target Tide: a handful of numbers and one target. Players merge two numbers at a time
  with + − × ÷ into a new number, until they land on the target or as close as they can.

  Every tile along the way is a whole number of at least 1: taking away needs the bigger
  number first and dividing has to come out whole. Each number is used once.

  Pure and seeded like the other games, so every phone in a room deals the same numbers
  and target. A target is made by playing the numbers out at random and keeping a value
  that lands in the depth's range, so it can always be reached exactly, and the way it
  was reached is kept to show at the reveal.
*/

export type Op = 'add' | 'sub' | 'mul' | 'div'
/** Operation order, and the letter each one has in a saved or shared set */
export const OPS: readonly Op[] = ['add', 'sub', 'mul', 'div']
const LETTER: Record<Op, string> = { add: 'a', sub: 's', mul: 'm', div: 'd' }
export const SIGN: Record<Op, string> = { add: '+', sub: '−', mul: '×', div: '÷' }

export const COUNT_CHOICES = [4, 6, 8, 10] as const
export type Count = (typeof COUNT_CHOICES)[number]
export const DEFAULT_COUNT: Count = 6

/** The big numbers a deal can hold, each at most once; the rest are 1 to 10, each at most twice */
export const BIG = [25, 50, 75, 100] as const
export const BIG_CHOICES = [0, 1, 2, 3, 4] as const
export type Big = (typeof BIG_CHOICES)[number]
export const DEFAULT_BIG: Big = 1

/** Seconds on the clock each round */
export const TIME_CHOICES = [30, 45, 60, 90] as const
export type Time = (typeof TIME_CHOICES)[number]
export const DEFAULT_TIME: Time = 60


export const ROUND_CHOICES = [3, 5, 8] as const
export const DEFAULT_ROUNDS = 5

/** Where the target lands, by depth, inclusive */
export const TARGET: Record<Depth, [number, number]> = {
  shallow: [10, 99],
  mid: [100, 499],
  deep: [100, 999],
}

/* ---------- Options ---------- */

export interface TideOptions {
  count: Count
  big: Big
  time: Time
  ops: Op[]
  /** Only a calculation that uses every number counts */
  all: boolean
}

export const DEFAULT_OPTIONS: TideOptions = { count: DEFAULT_COUNT, big: DEFAULT_BIG, time: DEFAULT_TIME, ops: [...OPS], all: false }

/** "asmd" for all four; in the fixed order, so equal sets read the same */
export const opsKey = (ops: readonly Op[]) =>
  OPS.filter((o) => ops.includes(o))
    .map((o) => LETTER[o])
    .join('')

export function readOps(raw: string | null | undefined): Op[] {
  if (!raw || !/^[asmd]{1,4}$/.test(raw)) return [...OPS]
  return OPS.filter((o) => raw.includes(LETTER[o]))
}

/** The most big numbers a deal of this size can hold: always at least two small ones */
export const mostBig = (count: Count): Big => Math.min(4, count - 2) as Big

/** Test deals behind canPlay, and how many of them have to find a target */
const PROBE_DEALS = 40
const PROBE_NEED = 12
const PROBE_SEED = 0x7a7de
const probed = new Map<string, boolean>()

/**
 * Whether these choices can deal a target in the depth's range, found by trying the
 * same fixed test deals on every phone. Some sets can't: without × small deals never
 * add up to the bigger targets, with only − and ÷ nothing grows, and using every number
 * with only + and × piles a big deal past the small targets. A set passes when at least
 * 12 of 40 deals find a target, so a real round, with 60 deals to try, all but never misses.
 */
export function canPlay(depth: Depth, o: Pick<TideOptions, 'count' | 'big' | 'ops' | 'all'>): boolean {
  if (o.ops.length === 0 || o.big > mostBig(o.count)) return false
  const key = `${depth}${o.count}${o.big}${opsKey(o.ops)}${o.all ? 1 : 0}`
  let ok = probed.get(key)
  if (ok === undefined) {
    let hits = 0
    for (let i = 0; i < PROBE_DEALS && hits < PROBE_NEED; i++) if (tryRound(depth, (PROBE_SEED + Math.imul(i, 0x9e3779b9)) >>> 0, o)) hits++
    ok = hits >= PROBE_NEED
    probed.set(key, ok)
  }
  return ok
}

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readTideOptions(raw: Partial<Record<string, string | null>> | undefined): TideOptions {
  const pick = <T extends number>(choices: readonly T[], v: string | null | undefined, d: T): T => {
    const n = Number(v)
    return (choices as readonly number[]).includes(n) && v !== '' && v != null ? (n as T) : d
  }
  const count = pick(COUNT_CHOICES, raw?.n, DEFAULT_COUNT)
  return {
    count,
    big: Math.min(pick(BIG_CHOICES, raw?.big, DEFAULT_BIG), mostBig(count)) as Big,
    time: pick(TIME_CHOICES, raw?.time, DEFAULT_TIME),
    ops: readOps(raw?.ops),
    all: raw?.all === '1',
  }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeTideOptions = (o: TideOptions): Record<string, string> => ({
  n: String(o.count),
  big: String(o.big),
  time: String(o.time),
  ops: opsKey(o.ops),
  all: o.all ? '1' : '0',
})

/**
 * Choices that can't deal a round at this depth are moved to the nearest that can:
 * first more big numbers, then + switched on, then "use every number" off.
 * Only a set the setup screen already greys out ever gets here.
 */
export function playable(depth: Depth, o: TideOptions): TideOptions {
  if (canPlay(depth, o)) return o
  for (let big = o.big; big <= mostBig(o.count); big++) {
    const next = { ...o, big: big as Big }
    if (canPlay(depth, next)) return next
  }
  const withAdd = { ...o, ops: OPS.filter((op) => op === 'add' || o.ops.includes(op)) }
  if (canPlay(depth, withAdd)) return withAdd
  if (canPlay(depth, { ...withAdd, all: false })) return { ...withAdd, all: false }
  return { ...DEFAULT_OPTIONS, time: o.time }
}

/* ---------- Tiles and steps ---------- */

export interface Tile {
  id: number
  value: number
}

/** One merge: tile a, then the sign, then tile b. The new tile takes the next id */
export interface Step {
  a: number
  op: Op
  b: number
}

/** What a merge makes, or null when it breaks the rules: whole, at least 1 */
export function combine(a: number, op: Op, b: number): number | null {
  switch (op) {
    case 'add':
      return a + b
    case 'sub':
      return a > b ? a - b : null
    case 'mul':
      return a * b
    case 'div':
      return b > 0 && a % b === 0 ? a / b : null
  }
}

export const startTiles = (numbers: readonly number[]): Tile[] => numbers.map((value, id) => ({ id, value }))

/** The tiles after one more merge, or null if it can't be made */
export function applyStep(tiles: readonly Tile[], step: Step, ops: readonly Op[], nextId: number): Tile[] | null {
  if (step.a === step.b || !ops.includes(step.op)) return null
  const a = tiles.find((t) => t.id === step.a)
  const b = tiles.find((t) => t.id === step.b)
  if (!a || !b) return null
  const value = combine(a.value, step.op, b.value)
  if (value === null) return null
  return [...tiles.filter((t) => t !== a && t !== b), { id: nextId, value }]
}

/**
 * Plays a list of merges from the start. Returns every tile left and every tile made,
 * or null if any merge breaks the rules: how a room checks a player's working
 */
export function replay(numbers: readonly number[], steps: readonly Step[], ops: readonly Op[]) {
  let tiles = startTiles(numbers)
  const made: Tile[] = []
  for (let i = 0; i < steps.length; i++) {
    const next = applyStep(tiles, steps[i], ops, numbers.length + i)
    if (!next) return null
    tiles = next
    made.push(next[next.length - 1])
  }
  return { tiles, made }
}

/* ---------- Dealing a round ---------- */

export interface Round {
  numbers: number[]
  target: number
  /** One way to the target, only the merges that lead to it, with ids as if played from the start */
  solution: Step[]
}

/** The fewest merges a target has to take, so none is a glance away */
export const LEAST_MERGES: Record<Depth, number> = { shallow: 2, mid: 3, deep: 3 }

/** Every value these numbers can make in fewer than `merges` merges (2 or 3) */
export function quickValues(numbers: readonly number[], ops: readonly Op[], merges: number): Set<number> {
  const out = new Set(numbers)
  const both = (a: number, b: number, use: (v: number) => void) => {
    for (const op of ops)
      for (const v of [combine(a, op, b), combine(b, op, a)]) if (v !== null) use(v)
  }
  for (let i = 0; i < numbers.length; i++)
    for (let j = i + 1; j < numbers.length; j++)
      both(numbers[i], numbers[j], (v) => {
        out.add(v)
        if (merges > 2) numbers.forEach((c, k) => k !== i && k !== j && both(v, c, (w) => out.add(w)))
      })
  return out
}

/** How many deals are tried before a seed gives up; the tests make sure it never comes to that */
const DEALS = 60
/** How many times each deal is played out at random, looking for targets */
const WALKS = 40

/**
 * Deals the numbers and a target from a seed. Each try deals fresh numbers and plays them
 * out at random many times, gathering every tile along the way that lands in range
 * (with "use every number", only the last tile of a play that used them all). A target
 * the numbers reach in fewer merges than the depth asks is never used, unless no deal
 * offers a longer one, which only a few narrow sets of choices come to.
 */
export function makeRound(depth: Depth, seed: number, options: TideOptions = DEFAULT_OPTIONS): Round {
  const o = playable(depth, options)
  const round = findRound(depth, seed, o)
  if (round) return round
  // Out of luck on every attempt, which the tests make sure never happens: the sum of the deal
  const next = rng(seed)
  const numbers = deal(next, o.count, o.big)
  const solution: Step[] = []
  for (let i = 1; i < numbers.length; i++) solution.push({ a: i === 1 ? 0 : numbers.length + i - 2, op: 'add', b: i })
  return { numbers, target: numbers.reduce((a, b) => a + b, 0), solution }
}

/** The round a seed deals, or null if every try came up empty */
export function findRound(depth: Depth, seed: number, o: TideOptions): Round | null {
  let easy: Round | null = null
  for (let attempt = 0; attempt < DEALS; attempt++) {
    const at = (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0
    const round = tryRound(depth, at, o, LEAST_MERGES[depth])
    if (round) return round
    easy ??= tryRound(depth, at, o)
  }
  return easy
}

function deal(next: () => number, count: number, big: number): number[] {
  const bigs = [...BIG]
  const out: number[] = []
  for (let i = 0; i < big; i++) out.push(bigs.splice(Math.floor(next() * bigs.length), 1)[0])
  const seen = new Map<number, number>()
  while (out.length < count) {
    const n = 1 + Math.floor(next() * 10)
    if ((seen.get(n) ?? 0) >= 2) continue
    seen.set(n, (seen.get(n) ?? 0) + 1)
    out.push(n)
  }
  // Big numbers first, then the small ones from low to high
  return [...out.slice(0, big).sort((a, b) => b - a), ...out.slice(big).sort((a, b) => a - b)]
}

interface Found {
  target: number
  solution: Step[]
  merges: number
}

function tryRound(depth: Depth, seed: number, o: Pick<TideOptions, 'count' | 'big' | 'ops' | 'all'>, least = 0): Round | null {
  const next = rng(seed)
  const numbers = deal(next, o.count, o.big)
  const [lo, hi] = TARGET[depth]
  const dealt = new Set(numbers)
  const found: Found[] = []

  const want = Math.min(3, o.count - 1)
  // A merge that leaves a tile as it was (×1, ÷1) is only played when nothing else is open
  const plain = (op: Op, b: number) => (op === 'mul' || op === 'div') && b === 1
  for (let w = 0; w < WALKS && found.filter((f) => f.merges >= want).length < 12; w++) {
    let tiles = startTiles(numbers)
    const steps: Step[] = []
    while (tiles.length > 1) {
      // A few blind picks first, which nearly always land on an open merge
      let step: Step | null = null
      for (let tries = 0; tries < 8 && !step; tries++) {
        const i = Math.floor(next() * tiles.length)
        const j = (i + 1 + Math.floor(next() * (tiles.length - 1))) % tiles.length
        const op = o.ops[Math.floor(next() * o.ops.length)]
        if (combine(tiles[i].value, op, tiles[j].value) !== null && !plain(op, tiles[j].value)) step = { a: tiles[i].id, op, b: tiles[j].id }
      }
      if (!step) {
        // Then every merge open right now, both ways round
        const open: Step[] = []
        const idle: Step[] = []
        for (const a of tiles)
          for (const b of tiles) {
            if (a === b) continue
            for (const op of o.ops) {
              if (combine(a.value, op, b.value) === null) continue
              ;(plain(op, b.value) ? idle : open).push({ a: a.id, op, b: b.id })
            }
          }
        const pool = open.length ? open : idle
        if (pool.length === 0) break
        step = pool[Math.floor(next() * pool.length)]
      }
      tiles = applyStep(tiles, step, o.ops, numbers.length + steps.length)!
      steps.push(step)
      const made = tiles[tiles.length - 1]
      const last = tiles.length === 1
      if ((!o.all || last) && made.value >= lo && made.value <= hi && !dealt.has(made.value)) {
        const solution = o.all ? [...steps] : trim(numbers.length, steps, made.id)
        found.push({ target: made.value, solution, merges: solution.length })
      }
    }
  }
  // With every number in play the shortcuts don't count, so there is nothing to rule out
  if (least && !o.all) {
    const quick = quickValues(numbers, o.ops, least)
    for (let i = found.length - 1; i >= 0; i--) if (quick.has(found[i].target)) found.splice(i, 1)
  }
  if (found.length === 0) return null
  // Prefer targets that take a few merges, so the round asks for more than one sum
  const best = found.filter((f) => f.merges >= want)
  const from = best.length ? best : found
  const pick = from[Math.floor(next() * from.length)]
  return { numbers, target: pick.target, solution: pick.solution }
}

/** Keeps only the merges a tile was built from, renumbered as if they were the only ones played */
export function trim(count: number, steps: readonly Step[], id: number): Step[] {
  const need = new Set<number>([id])
  for (let i = steps.length - 1; i >= 0; i--) {
    if (!need.has(count + i)) continue
    need.add(steps[i].a)
    need.add(steps[i].b)
  }
  const kept: Step[] = []
  const renumber = new Map<number, number>()
  const idOf = (x: number) => (x < count ? x : renumber.get(x)!)
  steps.forEach((s, i) => {
    if (!need.has(count + i)) return
    kept.push({ a: idOf(s.a), op: s.op, b: idOf(s.b) })
    renumber.set(count + i, count + kept.length - 1)
  })
  return kept
}

/* ---------- Scoring ---------- */

/** Points by distance from the target: exact 10, within 5 gets 7, within 10 gets 5 */
export function pointsFor(value: number | null, target: number): number {
  if (value === null) return 0
  const off = Math.abs(value - target)
  if (off === 0) return 10
  if (off <= 5) return 7
  if (off <= 10) return 5
  return 0
}

/** The most an exact hit in a room can add for speed */
export const ROOM_BONUS = 3

/**
 * Points in a room: the same by distance, and an exact hit adds up to 3 more the
 * sooner it lands, so the quickest exact answer scores a little more than a slow one
 */
export function roomPoints(value: number | null, target: number, msTaken: number, roundMs: number): number {
  const base = pointsFor(value, target)
  if (base !== 10) return base
  const share = Math.max(0, Math.min(1, 1 - msTaken / roundMs))
  return base + Math.round(ROOM_BONUS * share)
}

/**
 * What a finished build is worth: the value of the tile picked as the answer. Nothing
 * when it can't be checked, when the tile is a dealt number rather than one made from
 * a merge (a dealt 100 against a target of 104 would score with no working at all), or
 * when "use every number" is on and tiles are left over
 */
export function answerValue(numbers: readonly number[], steps: readonly Step[], answer: number, o: Pick<TideOptions, 'ops' | 'all'>): number | null {
  const played = replay(numbers, steps, o.ops)
  if (!played || answer < numbers.length) return null
  if (o.all && played.tiles.length !== 1) return null
  return played.tiles.find((t) => t.id === answer)?.value ?? null
}

/** A merge as a line, like "75 − 3 = 72", from the tiles as they stood */
export function describe(numbers: readonly number[], steps: readonly Step[]): string[] {
  const values = new Map<number, number>(numbers.map((n, i) => [i, n]))
  return steps.map((s, i) => {
    const a = values.get(s.a)!
    const b = values.get(s.b)!
    const v = combine(a, s.op, b)!
    values.set(numbers.length + i, v)
    return `${a} ${SIGN[s.op]} ${b} = ${v}`
  })
}

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}
