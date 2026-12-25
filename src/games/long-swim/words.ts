import { by, fourOf, level, say, text, word, type Body, type Dice, type Token } from '../buzz-rush/tools'
import type { Depth } from '../../store/settings'

/* The two kinds of word question The Long Swim adds: the odd word out, and what follows from the clues */

/** Things of a kind. No word fits two groups; the words themselves are in the language files, under buzz.word.thing */
export const GROUPS = {
  fruit: ['apple', 'banana', 'grape', 'mango', 'orange', 'pear'],
  vegetable: ['carrot', 'spinach', 'onion', 'cabbage', 'potato', 'radish'],
  bird: ['eagle', 'owl', 'parrot', 'swan', 'sparrow', 'pigeon'],
  insect: ['ant', 'bee', 'butterfly', 'mosquito', 'cricket', 'beetle'],
  strings: ['guitar', 'violin', 'harp', 'cello', 'ukulele', 'banjo'],
  wind: ['flute', 'trumpet', 'saxophone', 'clarinet', 'trombone', 'oboe'],
  tool: ['hammer', 'saw', 'screwdriver', 'drill', 'pliers', 'chisel'],
  kitchen: ['spoon', 'fork', 'plate', 'bowl', 'pan', 'kettle'],
  land: ['bus', 'car', 'train', 'truck', 'bicycle', 'motorbike'],
  water: ['canoe', 'ferry', 'yacht', 'submarine', 'raft', 'tanker'],
} as const
export type Group = keyof typeof GROUPS
/** Groups close enough to need a second look */
const CLOSE: readonly [Group, Group][] = [
  ['fruit', 'vegetable'],
  ['bird', 'insect'],
  ['strings', 'wind'],
  ['tool', 'kitchen'],
  ['land', 'water'],
]

const thing = (v: string) => word(`thing.${v}`)

export function oddWord(d: Dice, depth: Depth): Body {
  const pair = d.shuffle(d.pick(CLOSE))
  let odd = pair[1]
  if (level(depth) === 0) odd = d.pick((Object.keys(GROUPS) as Group[]).filter((g) => !pair.includes(g)))
  const same = d.shuffle(GROUPS[pair[0]]).slice(0, 3)
  return { text: text('buzz.q.oddWord'), answer: fourOf(d, thing(d.pick(GROUPS[odd])), same.map(thing)) }
}

/* ---------- What follows ---------- */

/** Things a penguin may do; the words are under buzz.word.does and buzz.word.doesNot */
export const HABITS = ['scarf', 'dives', 'sings', 'map', 'fish', 'early'] as const
type Habit = (typeof HABITS)[number]
/** Everyone who does `a` does `b`, or nobody who does `a` does `b` */
export interface Rule {
  a: number
  b: number
  not: boolean
}
export interface Clues {
  rules: Rule[]
  /** What the one penguin asked about does, or does not */
  fact: { a: number; not: boolean }
  ask: number
}
export type Verdict = 'yes' | 'no' | 'unsure'

/** Tries every penguin there could be: the answer is sure only if it is the same for all that fit the clues */
export function verdict({ rules, fact, ask }: Clues, habits: number): Verdict | 'impossible' {
  const seen = new Set<boolean>()
  for (let m = 0; m < 1 << habits; m++) {
    const does = (h: number) => !!((m >> h) & 1)
    if (does(fact.a) === fact.not) continue
    if (rules.some((r) => does(r.a) && does(r.b) === r.not)) continue
    seen.add(does(ask))
  }
  if (!seen.size) return 'impossible'
  return seen.size === 2 ? 'unsure' : seen.has(true) ? 'yes' : 'no'
}

/** Clues where the answer wanted is the right one. When it is sure, no clue is spare */
export function clues(d: Dice, depth: Depth, want: Verdict): Clues {
  const count = by(depth, 1, 2, 3)
  const habits = count + 1
  for (;;) {
    const order = d.shuffle(Array.from({ length: habits }, (_, i) => i))
    // A chain through every habit, each link pointing either way
    const rules = order.slice(1).map((b, i): Rule => (d.chance(0.7) ? { a: order[i], b, not: d.chance(0.35) } : { a: b, b: order[i], not: d.chance(0.35) }))
    const c: Clues = { rules, fact: { a: order[0], not: d.chance(0.4) }, ask: order[habits - 1] }
    if (verdict(c, habits) !== want) continue
    if (want !== 'unsure' && rules.some((_, i) => verdict({ ...c, rules: rules.filter((__, j) => j !== i) }, habits) !== 'unsure')) continue
    return { ...c, rules: d.shuffle(rules) }
  }
}

export const VERDICTS: readonly Verdict[] = ['yes', 'no', 'unsure']
const NAMES = ['Ari', 'Bea', 'Cal', 'Dina', 'Eko', 'Fay', 'Gus', 'Hana']

export function follows(d: Dice, depth: Depth): Body {
  const want = d.pick(VERDICTS)
  const c = clues(d, depth, want)
  const habits: Habit[] = d.shuffle(HABITS).slice(0, c.rules.length + 1)
  const does = (h: number, not = false) => ({ word: `${not ? 'doesNot' : 'does'}.${habits[h]}` })
  const name = d.pick(NAMES)
  const lines: Token[] = c.rules.map((r) => say(r.not ? 'buzz.fact.none' : 'buzz.fact.every', { a: does(r.a), b: does(r.b) }))
  return {
    text: text('buzz.q.follows', { name, b: does(c.ask) }),
    show: [...lines, say('buzz.fact.one', { name, a: does(c.fact.a, c.fact.not) })].map((l) => [l]),
    // Always in the same order, so the eye learns where each is
    answer: { type: 'choice', choices: VERDICTS.map((v) => word(`verdict.${v}`)), index: VERDICTS.indexOf(want) },
  }
}

