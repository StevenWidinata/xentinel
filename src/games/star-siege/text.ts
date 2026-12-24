import { useT } from '../../i18n'
import { WEIGHTS, type Balance, type Choice, type Fact, type Puzzle, type Said, type SeatClue, type Tile } from './puzzles'

/* The words for the puzzles: their questions, clues and choices */

export const sentence = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s)

export function useSiegeText() {
  const t = useT()
  const fact = (f: Fact) => t(`siege.fact.${f.thing}.${f.on ? 'on' : 'off'}`)
  const tile = (x: Tile) => t('siege.tile', { n: x.count, shape: t(`siege.shape.${x.shape}`), fill: t(`siege.fill.f${x.fill as 0 | 1 | 2}`) })
  const pan = (p: Balance['left']) =>
    WEIGHTS.filter((w) => p[w])
      .map((w) => `${p[w]} × ${t(`siege.weight.${w}`)}`)
      .join(' + ')
  return {
    fact,
    tile,
    /** The question itself */
    ask: (p: Puzzle) => (p.kind === 'seats' ? t('siege.ask.seats', { n: p.seat + 1 }) : p.kind === 'scales' ? t('siege.ask.scales', { item: t(`siege.one.${p.item}`) }) : t(`siege.ask.${p.kind}`)),
    /** What the player must know to read the puzzle */
    hint: (p: Puzzle) => {
      if (p.kind === 'suspects') return t(`siege.hint.truths${p.truths as 1 | 2 | 3}`)
      if (p.kind === 'lock') return t('siege.hint.lock', { k: p.guesses[0].code.length, top: p.top })
      return t(`siege.hint.${p.kind}`)
    },
    clue: (c: SeatClue) => {
      if (c.c === 'not') return t('siege.clue.not', { a: c.a, n: c.seat + 1 })
      if (c.c === 'end' || c.c === 'inner') return t(`siege.clue.${c.c}`, { a: c.a })
      return t(`siege.clue.${c.c}`, { a: c.a, b: c.b })
    },
    said: (who: string, s: Said) => {
      if (s.s === 'either') return t('siege.said.either', { x: s.x, y: s.y })
      if (s.s === 'wasNot' && s.x === who) return t('siege.said.wasNotMe')
      return t(`siege.said.${s.s}`, { x: s.x })
    },
    balance: (b: Balance) => t('siege.balance', { left: pan(b.left), right: pan(b.right) }),
    choice: (c: Choice) => (c.t === 'fact' ? sentence(fact(c.v)) : c.t === 'tile' ? tile(c.v) : c.t === 'code' ? c.v.join(' ') : String(c.v)),
  }
}
