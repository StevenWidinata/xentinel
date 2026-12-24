import type { Depth } from '../../store/settings'
import { dice, type Dice } from '../buzz-rush/tools'

/*
  Dossier: a file comes up whole, a harbour log, a phone book or a ship's manifest, and is
  gone when the study clock runs out. Questions about it follow one by one, each with four
  choices taken from the same file, so a wrong choice always looks familiar.

  Every right answer scores 5 and up to 3 more the sooner it comes, alone or in a room,
  where everyone answers the same question at once. A match is one to three files.

  Pure and seeded like the other games, so every phone in a room gets the same file and
  the same questions. No two entries share a value in any column, which is what keeps
  every question to a single right answer.
*/

/* ---------- The file ---------- */

export const FILE_KINDS = ['log', 'phones', 'manifest'] as const
export type FileKind = (typeof FILE_KINDS)[number]

/** Times are minutes after midnight; phone numbers are text, since they start with a 0; jobs and cargoes are ids the board translates */
export type Cell = string | number

export const COLUMNS = {
  /** Ships in port */
  log: ['ship', 'arrived', 'berth', 'from'],
  /** People at the harbour */
  phones: ['person', 'phone', 'job', 'hut'],
  /** What a ship carries */
  manifest: ['cargo', 'crates', 'hold', 'to'],
} as const satisfies Record<FileKind, readonly string[]>
export type Column = (typeof COLUMNS)[FileKind][number]
/** The columns that name an entry, and those that say something about it */
export type NameColumn = (typeof COLUMNS)[FileKind][0]
export type FactColumn = Exclude<Column, NameColumn>

/** Columns with a smallest and a biggest worth asking about: first and last in, fewest and most crates */
export const RANKED = ['arrived', 'crates'] as const satisfies readonly Column[]
export type RankedColumn = (typeof RANKED)[number]
const isRanked = (c: Column): c is RankedColumn => (RANKED as readonly Column[]).includes(c)

export interface File {
  kind: FileKind
  /** The first names the entry: a ship, a person or a cargo */
  columns: Column[]
  /** One cell per column */
  rows: Cell[][]
}

/* Names read the same in every language. No two in a list start with the same letter, so none are mixed up by a glance */
const SHIPS = ['Albatros', 'Borealis', 'Corvus', 'Delfina', 'Ember', 'Fulmar', 'Halcyon', 'Isolde', 'Kestrel', 'Marlin', 'Orca', 'Petrel']
const PEOPLE = ['Ayu', 'Bram', 'Citra', 'Dewi', 'Elias', 'Freya', 'Hugo', 'Ines', 'Kai', 'Lars', 'Nadia', 'Rina', 'Tomas', 'Yuki']
const PORTS = ['Arvik', 'Brenholm', 'Dunmar', 'Eskerby', 'Fjorda', 'Grimsund', 'Lunde', 'Norvika', 'Selwick', 'Tarnes']
export const JOBS = ['pilot', 'cook', 'diver', 'welder', 'doctor', 'sailor', 'fisher', 'baker'] as const
export type Job = (typeof JOBS)[number]
export const CARGOES = ['tea', 'rope', 'lamps', 'salt', 'boots', 'paint', 'honey', 'coal', 'books', 'nails'] as const
export type Cargo = (typeof CARGOES)[number]
const HOLDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

/* ---------- Depth ---------- */

interface Level {
  /** At least four, so a column always fills four choices */
  rows: number
  /** Columns besides the name */
  facts: 2 | 3
}

export const LEVELS: Record<Depth, Level> = {
  shallow: { rows: 4, facts: 2 },
  mid: { rows: 5, facts: 2 },
  deep: { rows: 6, facts: 3 },
}

export const QUESTIONS_PER_FILE = 6
/** The clock on each question */
export const QUESTION_MS = 15000

/* ---------- Options ---------- */

/** Seconds to study a file */
export const STUDY_CHOICES = [30, 45, 60] as const
export type Study = (typeof STUDY_CHOICES)[number]
export const DEFAULT_STUDY: Study = 45

/** Files in a match */
export const ROUND_CHOICES = [1, 2, 3] as const
export const DEFAULT_ROUNDS = 2

export interface DossierOptions {
  study: Study
}

export const DEFAULT_OPTIONS: DossierOptions = { study: DEFAULT_STUDY }

/** Reads choices from a URL or a room. Anything unreadable falls back to the defaults */
export function readDossierOptions(raw: Partial<Record<string, string | null>> | undefined): DossierOptions {
  const study = Number(raw?.study)
  return { study: raw?.study && (STUDY_CHOICES as readonly number[]).includes(study) ? (study as Study) : DEFAULT_STUDY }
}

/** The choices as short strings, keyed by their URL and room ids */
export const writeDossierOptions = (o: DossierOptions): Record<string, string> => ({ study: String(o.study) })

export function isRoundChoice(n: number): n is (typeof ROUND_CHOICES)[number] {
  return (ROUND_CHOICES as readonly number[]).includes(n)
}

/* ---------- Dealing a file ---------- */

/** n different values for a column */
function fill(d: Dice, column: Column, n: number): Cell[] {
  const some = (list: readonly string[]) => d.shuffle(list).slice(0, n)
  switch (column) {
    case 'ship':
      return some(SHIPS)
    case 'person':
      return some(PEOPLE)
    case 'cargo':
      return some(CARGOES)
    case 'job':
      return some(JOBS)
    case 'from':
    case 'to':
      return some(PORTS)
    case 'hold':
      return some(HOLDS)
    // Every five minutes from 5:00 to 21:55
    case 'arrived':
      return d.distinct(n, 60, 263).map((k) => k * 5)
    case 'phone':
      return d.distinct(n, 100, 999).map((k) => `0${k}`)
    case 'berth':
      return d.distinct(n, 1, 12)
    case 'hut':
      return d.distinct(n, 1, 30)
    case 'crates':
      return d.distinct(n, 2, 40)
  }
}

/** The kind of a match's next file: one that hasn't come up yet, while there is one */
export function nextKind(seed: number, used: readonly FileKind[] = []): FileKind {
  const fresh = FILE_KINDS.filter((k) => !used.includes(k))
  return dice(seed ^ 0xf11e).pick(fresh.length ? fresh : FILE_KINDS)
}

/** Deals a file: the same seed, depth and kind give the same file on every phone */
export function makeFile(depth: Depth, seed: number, kind: FileKind = nextKind(seed)): File {
  const d = dice(seed)
  const { rows, facts } = LEVELS[depth]
  const [name, ...rest] = COLUMNS[kind] as readonly Column[]
  const kept = d.shuffle(rest).slice(0, facts)
  const columns = [name, ...rest.filter((c) => kept.includes(c))]
  const filled = columns.map((c) => fill(d, c, rows))
  return { kind, columns, rows: Array.from({ length: rows }, (_, r) => filled.map((cells) => cells[r])) }
}

export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/* ---------- Questions ---------- */

export type Ask =
  /** The entry with this value in `by`: what does it have in `want`? */
  | { kind: 'match'; by: Column; value: Cell; want: Column }
  /** Which entry has the smallest or biggest value in `by`? */
  | { kind: 'edge'; by: RankedColumn; end: 'low' | 'high'; want: Column }

export interface Question {
  ask: Ask
  /** Four values from the `want` column */
  choices: Cell[]
  /** The right choice's index */
  answer: number
}

/** A question with the entry it is about, and the fact it gives away once answered */
interface Draft {
  ask: Ask
  row: number
  fact: string
}

/** Every question a file can ask, in groups by sort: a fact about a name, the name behind a fact, the first or last, and one fact from another */
function drafts(file: File): Draft[][] {
  const [name, ...facts] = file.columns
  const at = (c: Column) => file.columns.indexOf(c)
  const match = (by: Column, want: Column): Draft[] =>
    file.rows.map((cells, row) => ({ ask: { kind: 'match', by, value: cells[at(by)], want }, row, fact: `${row}:${[by, want].sort().join('-')}` }))
  const edge = (by: RankedColumn): Draft[] => {
    const order = file.rows.map((_, r) => r).sort((a, b) => Number(file.rows[a][at(by)]) - Number(file.rows[b][at(by)]))
    return (['low', 'high'] as const).map((end) => {
      const row = end === 'low' ? order[0] : order[order.length - 1]
      return { ask: { kind: 'edge', by, end, want: name }, row, fact: `${row}:${by}-${end}` }
    })
  }
  const pairs = facts.flatMap((a) => facts.filter((b) => b !== a).map((b) => [a, b] as const))
  return [
    facts.flatMap((c) => match(name, c)),
    facts.flatMap((c) => match(c, name)),
    facts.filter(isRanked).flatMap(edge),
    pairs.flatMap(([a, b]) => match(a, b)),
  ].filter((group) => group.length > 0)
}

/**
 * The questions about a file, the same on every phone. The sorts take turns, the entries
 * asked about least come first, and no fact is asked for twice, not even the other way round
 */
export function makeQuestions(file: File, seed: number, n: number = QUESTIONS_PER_FILE): Question[] {
  const d = dice(seed ^ 0xd055)
  const groups = drafts(file)
  const facts = new Set<string>()
  const asked = file.rows.map(() => 0)
  const out: Question[] = []
  let turn: Draft[][] = []
  while (out.length < n) {
    if (!turn.length) turn = d.shuffle(groups.filter((g) => g.some((x) => !facts.has(x.fact))))
    const group = turn.pop()
    if (!group) break
    const open = d.shuffle(group.filter((x) => !facts.has(x.fact)))
    if (!open.length) continue
    const pick = open.reduce((a, b) => (asked[b.row] < asked[a.row] ? b : a))
    facts.add(pick.fact)
    asked[pick.row]++
    const col = file.columns.indexOf(pick.ask.want)
    const right = file.rows[pick.row][col]
    const others = d.shuffle(file.rows.filter((_, r) => r !== pick.row).map((cells) => cells[col])).slice(0, 3)
    const choices = d.shuffle([right, ...others])
    out.push({ ask: pick.ask, choices, answer: choices.indexOf(right) })
  }
  return out
}

/* ---------- Scoring ---------- */

/** A right answer */
export const QUESTION_POINTS = 5
/** Up to this much more, the sooner it comes */
export const SPEED_BONUS = 3

/** Whether a choice is right; null is no answer */
export const isRight = (q: Question, choice: number | null) => choice === q.answer

/** Points for an answer that took ms of a limitMs clock */
export function questionPoints(right: boolean, ms: number, limitMs: number = QUESTION_MS) {
  if (!right) return 0
  const share = 1 - Math.min(1, Math.max(0, ms) / limitMs)
  return QUESTION_POINTS + Math.round(SPEED_BONUS * share)
}

/** Whether an answer from a room fits its question: one of its choices, or none */
export const validAnswer = (q: Question, choice: unknown): choice is number | null =>
  choice === null || (Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) < q.choices.length)
