import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  COLUMNS,
  DEFAULT_OPTIONS,
  FILE_KINDS,
  LEVELS,
  QUESTIONS_PER_FILE,
  QUESTION_MS,
  RANKED,
  isRight,
  isRoundChoice,
  makeFile,
  makeQuestions,
  nextKind,
  questionPoints,
  readDossierOptions,
  validAnswer,
  writeDossierOptions,
  type Cell,
  type File,
  type FileKind,
  type Question,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761 + 9) >>> 0)

/** Runs a check over every depth, kind and seed; it returns what is wrong, or nothing */
function sweep(check: (file: File, qs: Question[], depth: Depth) => string | false | undefined) {
  const wrong: string[] = []
  for (const depth of DEPTHS)
    for (const kind of FILE_KINDS)
      for (const seed of SEEDS) {
        const file = makeFile(depth, seed, kind)
        const bad = check(file, makeQuestions(file, seed), depth)
        if (bad) wrong.push(`${depth} ${kind} ${seed}: ${bad}`)
      }
  expect(wrong).toEqual([])
}

/** Every value that truly answers a question, read off the file on its own */
function truths(file: File, { ask }: Question): Cell[] {
  const by = file.columns.indexOf(ask.by)
  const want = file.columns.indexOf(ask.want)
  if (ask.kind === 'match') return file.rows.filter((r) => r[by] === ask.value).map((r) => r[want])
  const all = file.rows.map((r) => r[by] as number)
  const edge = ask.end === 'low' ? Math.min(...all) : Math.max(...all)
  return file.rows.filter((r) => r[by] === edge).map((r) => r[want])
}

describe('dealing a file', () => {
  it('is the same for the same seed on every phone, questions and all', () => {
    for (const depth of DEPTHS)
      for (const seed of SEEDS.slice(0, 40)) {
        const file = makeFile(depth, seed)
        expect(makeFile(depth, seed)).toEqual(file)
        expect(makeQuestions(makeFile(depth, seed), seed)).toEqual(makeQuestions(file, seed))
      }
  })

  it('has the rows and columns of its depth, the name first', () => {
    sweep((file, _, depth) => {
      const L = LEVELS[depth]
      if (file.rows.length !== L.rows) return 'rows'
      if (file.columns.length !== L.facts + 1 || file.columns[0] !== COLUMNS[file.kind][0]) return 'columns'
      return file.rows.some((r) => r.length !== file.columns.length || r.some((c) => c === undefined)) && 'a gap'
    })
  })

  it('never repeats a value within a column', () => {
    sweep((file) => file.columns.some((_, c) => new Set(file.rows.map((r) => r[c])).size !== file.rows.length) && 'repeat')
  })

  it('keeps times, numbers and phone numbers sensible', () => {
    sweep((file) =>
      file.rows
        .flatMap((r) => file.columns.map((c, i) => [c, r[i]] as const))
        .some(
          ([c, v]) =>
            (c === 'arrived' && !((v as number) >= 300 && (v as number) < 22 * 60 && (v as number) % 5 === 0)) ||
            (c === 'phone' && !/^0[1-9]\d\d$/.test(String(v))) ||
            (['berth', 'hut', 'crates'].includes(c) && !((v as number) >= 1 && (v as number) <= 40)),
        ) && 'out of range',
    )
  })

  it('shows every column of every kind over enough files', () => {
    for (const kind of FILE_KINDS) expect(new Set(SEEDS.flatMap((s) => makeFile('shallow', s, kind).columns))).toEqual(new Set(COLUMNS[kind]))
  })

  it('goes through all three kinds in a three-file match', () => {
    for (const seed of SEEDS) {
      const used: FileKind[] = []
      for (let i = 0; i < 3; i++) used.push(nextKind(seed + i, used))
      expect(new Set(used).size).toBe(3)
      expect(FILE_KINDS).toContain(nextKind(seed, used))
    }
  })
})

describe('questions', () => {
  it('come in full, with four different choices from the same column', () => {
    sweep((file, qs) => {
      if (qs.length !== QUESTIONS_PER_FILE) return `${qs.length} questions`
      return (
        qs.some((q) => {
          const column = file.rows.map((r) => r[file.columns.indexOf(q.ask.want)])
          return new Set(q.choices).size !== 4 || q.choices.some((c) => !column.includes(c))
        }) && 'choices'
      )
    })
  })

  it('have one right answer, and it is the one marked', () => {
    sweep((file, qs) => qs.some((q) => truths(file, q).length !== 1 || truths(file, q)[0] !== q.choices[q.answer]) && 'answer')
  })

  it('never ask for the same fact twice, not even the other way round', () => {
    sweep((file, qs) => {
      const facts = qs.map(({ ask, choices, answer }) =>
        ask.kind === 'edge'
          ? `${ask.by}-${ask.end}`
          : [`${ask.by}=${ask.value}`, `${ask.want}=${choices[answer]}`].sort().join(' '),
      )
      return new Set(facts).size !== qs.length && `${file.kind} repeats`
    })
  })

  it('ask about at least four of the entries', () => {
    sweep((file, qs) => {
      const rows = qs.map((q) => file.rows.findIndex((r) => r[file.columns.indexOf(q.ask.want)] === q.choices[q.answer]))
      return new Set(rows).size < 4 && `only ${new Set(rows).size}`
    })
  })

  it('only rank columns that have an order', () => {
    sweep((_, qs) => qs.some((q) => q.ask.kind === 'edge' && !RANKED.includes(q.ask.by)) && 'ranked')
  })

  it('put the right answer in every place about as often', () => {
    const places = [0, 0, 0, 0]
    for (const seed of SEEDS) for (const q of makeQuestions(makeFile('mid', seed), seed)) places[q.answer]++
    const share = places.map((n) => n / (SEEDS.length * QUESTIONS_PER_FILE))
    for (const s of share) expect(Math.abs(s - 0.25)).toBeLessThan(0.06)
  })
})

describe('scoring', () => {
  const q: Question = { ask: { kind: 'match', by: 'ship', value: 'Orca', want: 'berth' }, choices: [4, 7, 9, 2], answer: 2 }

  it('gives 5 for a right answer and up to 3 more for speed', () => {
    expect(questionPoints(true, 0)).toBe(8)
    expect(questionPoints(true, QUESTION_MS / 2)).toBe(7)
    expect(questionPoints(true, QUESTION_MS)).toBe(5)
    expect(questionPoints(true, QUESTION_MS * 3)).toBe(5)
    expect(questionPoints(true, -50)).toBe(8)
    expect(questionPoints(false, 0)).toBe(0)
  })

  it('counts no answer as wrong', () => {
    expect(isRight(q, 2)).toBe(true)
    expect(isRight(q, 0)).toBe(false)
    expect(isRight(q, null)).toBe(false)
  })

  it('takes only a real choice, or none, from a room', () => {
    for (const ok of [0, 3, null]) expect(validAnswer(q, ok)).toBe(true)
    for (const bad of [-1, 4, 1.5, '2', undefined, NaN, {}]) expect(validAnswer(q, bad)).toBe(false)
  })
})

describe('options', () => {
  it('survive a trip through a URL, and fall back when unreadable', () => {
    for (const study of [30, 45, 60] as const) expect(readDossierOptions(writeDossierOptions({ study }))).toEqual({ study })
    for (const raw of [undefined, {}, { study: null }, { study: '' }, { study: '31' }, { study: 'long' }]) expect(readDossierOptions(raw)).toEqual(DEFAULT_OPTIONS)
  })

  it('offer one to three files', () => {
    expect([0, 1, 2, 3, 4].filter(isRoundChoice)).toEqual([1, 2, 3])
  })
})
