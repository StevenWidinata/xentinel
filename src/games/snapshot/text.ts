import { useT } from '../../i18n'
import type { Choice, Colour, Question, Scene } from './logic'

/* The words for choices, questions and the harbour itself */

const sentence = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s)

/** A choice in words: a number, a colour, an hour or a thing */
export function useChoiceText() {
  const t = useT()
  return (c: Choice) => {
    if (c.t === 'n') return String(c.v)
    if (c.t === 'c') return sentence(t(`snap.colour.${c.v}`))
    if (c.t === 'h') return t('snap.oclock', { h: c.v })
    return sentence(t(`snap.thing.${c.v}`))
  }
}

/** A question in words */
export function useQuestionText() {
  const t = useT()
  return (q: Question) => {
    const a = q.ask
    if (a.kind === 'count') return t(`snap.q.count.${a.what}`)
    if (a.kind === 'buoys') return t('snap.q.buoys', { colour: t(`snap.colour.${a.colour}`) })
    if (a.kind === 'boatNumber') return t('snap.q.boatNumber', { colour: t(`snap.colour.${a.hull}`) })
    if (a.kind === 'boatHull') return t('snap.q.boatHull', { n: a.number })
    if (a.kind === 'boatFlag') return t('snap.q.boatFlag', { n: a.number })
    if (a.kind === 'end') return t(a.side === 'left' ? 'snap.q.endLeft' : 'snap.q.endRight')
    return t(`snap.q.${a.kind}`)
  }
}

/** The whole harbour in words, for the picture's label */
export function useSceneText() {
  const t = useT()
  const colour = (c: Colour) => t(`snap.colour.${c}`)
  return (s: Scene) =>
    t('snap.scene', {
      boats: s.boats.map((b) => t('snap.boat', { hull: colour(b.hull), n: b.number, flag: colour(b.flag) })).join('; '),
      penguins: s.penguins,
      crates: s.crates,
      gulls: s.gulls,
      buoys: s.buoys.map(colour).join(', '),
      bunting: s.bunting.map(colour).join(', '),
      lighthouse: colour(s.lighthouse),
      clock: t('snap.oclock', { h: s.clock }),
      things: s.things.map((x) => t(`snap.thing.${x}`)).join(', '),
    })
}
