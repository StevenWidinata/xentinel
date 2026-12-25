import { z } from 'zod'
import { clientId, type RoomState } from '../../rooms/protocol'
import { newSeed } from '../iceberg-sum/logic'
import { MOST_CHECKPOINTS, keeps, legMs, newSwim, ranked, readSwimOptions, type Swim } from './logic'
import { tap } from './match'
import { QUESTIONS, type Question } from './questions'

/*
  The Long Swim in a room: up to 30 phones on the same questions, each at its own pace.

  Every phone keeps its own swim and sends its picks in batches; the host marks them,
  keeps the counts and calls the checkpoints. A batch says which question it starts at,
  and the board says how far the host has counted, so a batch that got lost is simply
  sent again, to whoever hosts by then. How often phones send depends on how many there
  are: the connection carries only so many messages a second, and each reaches everyone.
*/

const count = z.number().int().min(0).max(QUESTIONS)
const ms = z.number().int().min(0).max(1e8)

export const boardSchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  /** Time swum as the host sent this, in ms */
  clock: ms,
  /** Checkpoints passed */
  passed: z.number().int().min(0).max(MOST_CHECKPOINTS),
  /** Everyone who started, in lane order; `out` is the checkpoint they left at, 0 while in the water */
  swimmers: z
    .array(z.object({ id: clientId, name: z.string().max(40), i: count, right: count, at: ms, out: z.number().int().min(0).max(MOST_CHECKPOINTS) }))
    .max(60),
})
export type Board = z.infer<typeof boardSchema>
export type Swimmer = Board['swimmers'][number]

/** Picks from question `from` on, as digits; `at` is when the last right one came */
export const reportSchema = z.object({ seed: z.number().int(), from: count, picks: z.string().regex(/^[0-3]{1,500}$/), at: ms })
export type Report = z.infer<typeof reportSchema>

export const firstBoard = (): Board => ({ seed: newSeed(), clock: 0, passed: 0, swimmers: [] })

export const readBoard = (s: RoomState | null): Board | null => {
  const r = boardSchema.safeParse(s?.board)
  return r.success ? r.data : null
}

/* ---------- How often to talk ---------- */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** A message counts once for everyone it reaches, so what a room costs grows with its square */
export const pace = (swimming: number, here: number) => ({
  /** Between one phone's batches */
  send: clamp((swimming * here * 1000) / 30, 2000, 30000),
  /** Between the host's updates */
  publish: clamp(here * 100, 500, 3000),
  /** The last batches before a checkpoint are spread over this long */
  spread: swimming * here * 10,
  /** The host waits this long past a checkpoint before counting */
  grace: 2500 + swimming * here * 10,
})

/* ---------- Host rules ---------- */

export const inWater = (b: Board) => b.swimmers.filter((x) => !x.out)
export const planOf = (b: Board) => keeps(Math.max(1, b.swimmers.length))
/** One left, or no checkpoints left */
export const isDone = (b: Board) => b.passed > 0 && (inWater(b).length <= 1 || b.passed >= planOf(b).length)

const live = (s: RoomState, seed: number) => {
  const b = readBoard(s)
  return b && b.seed === seed && s.phase === 'playing' && !isDone(b) ? b : null
}

/** Everyone the room gave a score as it started gets a lane */
export function begin(s: RoomState, seed: number, nameOf: (id: string) => string): RoomState {
  const b = live(s, seed)
  if (!b || b.swimmers.length) return s
  return { ...s, board: { ...b, swimmers: Object.keys(s.scores).map((id) => ({ id, name: nameOf(id), i: 0, right: 0, at: 0, out: 0 })) } }
}

/** Marks the picks the host has not counted yet; anything already counted, or with a hole before it, is left alone */
export function takeReports(s: RoomState, seed: number, reports: ReadonlyMap<string, Report>, answerAt: (i: number) => number, clock: number): RoomState {
  const b = live(s, seed)
  if (!b) return s
  const scores = { ...s.scores }
  const swimmers = b.swimmers.map((x) => {
    const r = reports.get(x.id)
    if (!r || x.out || r.seed !== seed || r.from > x.i) return x
    const fresh = r.picks.slice(x.i - r.from, QUESTIONS - r.from)
    if (!fresh) return x
    const got = [...fresh].filter((c, k) => Number(c) === answerAt(x.i + k)).length
    const right = x.right + got
    if (x.id in scores) scores[x.id] = right
    return { ...x, i: x.i + fresh.length, right, at: got ? clamp(r.at, x.at, clock) : x.at }
  })
  return { ...s, scores, board: { ...b, clock: Math.max(b.clock, Math.round(clock)), swimmers } }
}

/** The next checkpoint, once everyone's last batch has had time to land. Whoever is not here for it leaves first */
export function checkpoint(s: RoomState, seed: number, clock: number, present: readonly string[], grace: number): RoomState {
  const b = live(s, seed)
  const k = b ? b.passed + 1 : 0
  if (!b?.swimmers.length || clock < k * legMs(readSwimOptions(s.options)) + grace) return s
  const field = ranked(inWater(b))
  const here = field.filter((x) => present.includes(x.id))
  const order = [...here, ...field.filter((x) => !present.includes(x.id))]
  // Someone always leaves, however many dropped out before, and someone always stays
  const stay = Math.max(1, Math.min(planOf(b)[k - 1], field.length - 1, here.length || 1))
  const gone = new Set(order.slice(stay).map((x) => x.id))
  return { ...s, board: { ...b, clock: Math.max(b.clock, Math.round(clock)), passed: k, swimmers: b.swimmers.map((x) => (gone.has(x.id) ? { ...x, out: k } : x)) } }
}

export const finish = (s: RoomState, seed: number): RoomState => (readBoard(s)?.seed === seed && s.phase === 'playing' ? { ...s, phase: 'results' } : s)

/** First place first: those in the water, then whoever lasted longer */
export const standings = (list: readonly Swimmer[]) => {
  const byCount = ranked(list)
  const last = (x: Swimmer) => x.out || MOST_CHECKPOINTS + 1
  return byCount.map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => last(b) - last(a) || i - j).map(([x]) => x)
}

/** A big field doesn't fit on a phone: the top, whoever is around you, and the bottom, who are about to leave */
export function lanesFor(list: readonly Swimmer[], me: string, most = 8): Swimmer[] {
  if (list.length <= most) return [...list]
  const order = standings(list.filter((x) => !x.out || x.id === me))
  const at = order.findIndex((x) => x.id === me)
  const wanted = [0, at, order.length - 1, at - 1, at + 1, 1, order.length - 2, 2, 3, 4, 5, 6, 7].filter((i) => i >= 0 && i < order.length)
  const picked = [...new Set(wanted)].slice(0, most).sort((a, b) => a - b)
  return picked.map((i) => order[i])
}

/* ---------- This phone's own swim ---------- */

export interface Mine {
  seed: number
  me: Swim
  since: number
  picked: { choice: number; right: boolean } | null
  /** The question the first of `picks` answered */
  base: number
  /** Every pick, with whether it was right and when */
  picks: { c: number; right: boolean; at: number }[]
}

/** Picks up from what the host has counted: at the start, and after a reload with nothing saved */
export const mineFrom = (seed: number, x: Swimmer): Mine => ({ seed, me: { ...newSwim(), i: x.i, right: x.right, at: x.at }, since: 0, picked: null, base: x.i, picks: [] })

/** What was saved before a reload, if it is this swim's and the host has not counted past it */
export function readMine(raw: string | null, seed: number, x: Swimmer): Mine {
  try {
    const m = JSON.parse(raw ?? 'null') as Mine | null
    if (m && m.seed === seed && Array.isArray(m.picks) && m.base <= x.i && m.me.i === m.base + m.picks.length && m.me.i >= x.i) return m
  } catch {
    // Unreadable: the host's count stands
  }
  return mineFrom(seed, x)
}

export function pick(m: Mine, q: Question | null, choice: number, now: number): Mine {
  const next = tap(m, q, choice, now)
  return next === m ? m : { ...next, picks: [...m.picks, { c: choice, right: next.picked!.right, at: Math.round(now) }] }
}

/** The picks the host has yet to count, up to the checkpoint that comes next: later ones wait until it is settled */
export function reportOf(m: Mine, x: Swimmer, boundary: number): Report | null {
  const mine = m.picks.slice(Math.max(0, x.i - m.base)).filter((p) => p.at < boundary)
  if (!mine.length) return null
  return { seed: m.seed, from: x.i, picks: mine.map((p) => p.c).join(''), at: mine.findLast((p) => p.right)?.at ?? x.at }
}
