import { useT } from '../../i18n'
import type { Gem, Question, Round } from './logic'

/* The words for gems, questions and answers, shared by the solo board and the room */

/** A gem's name: "red diamond" */
export function useGemName() {
  const t = useT()
  return (g: Pick<Gem, 'colour' | 'cut'>) => t('glint.gemName', { colour: t(`glint.colour.${g.colour}`), cut: t(`glint.cut.${g.cut}`) })
}

/** A question, in words */
export function useQuestionText() {
  const t = useT()
  const gemName = useGemName()
  return (round: Round, q: Question) => {
    if (q.kind === 'sum') return t(q.line === 'row' ? 'glint.qSumRow' : 'glint.qSumCol', { i: q.index + 1 })
    if (q.kind === 'at') return t('glint.qAt', { r: Math.floor(q.cell / round.size) + 1, c: (q.cell % round.size) + 1 })
    if (q.kind === 'where') return t('glint.qWhere', { gem: gemName(round.gems[q.gem]) })
    if (q.kind === 'most') return t(q.which === 'big' ? 'glint.qBig' : 'glint.qSmall')
    return t('glint.qCount', { n: q.over })
  }
}

/** An answer, in words, for the reveal */
export function useAnswerText() {
  const t = useT()
  const gemName = useGemName()
  return (round: Round, q: Question, a: number | null) => {
    if (a === null) return t('glint.noAnswer')
    if (q.kind === 'where') return t('glint.square', { r: Math.floor(a / round.size) + 1, c: (a % round.size) + 1 })
    if (q.kind === 'most') return gemName(round.gems[a])
    return String(a)
  }
}
