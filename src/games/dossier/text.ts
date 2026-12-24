import { useT } from '../../i18n'
import type { Cargo, Cell, Column, FactColumn, File, Job, Question } from './logic'

/* The words for a file's cells and the questions about it */

const sentence = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s)
const two = (n: number) => String(n).padStart(2, '0')

/** A cell in words, as it reads inside a sentence */
function useWord() {
  const t = useT()
  return (column: Column, v: Cell) => {
    if (column === 'arrived') return `${two(Math.floor(Number(v) / 60))}:${two(Number(v) % 60)}`
    if (column === 'job') return t(`dossier.job.${v as Job}`)
    if (column === 'cargo') return t(`dossier.cargo.${v as Cargo}`)
    return String(v)
  }
}

/** A cell as it stands on its own: on the page, or as a choice */
export function useCellText() {
  const word = useWord()
  return (column: Column, v: Cell) => sentence(word(column, v))
}

/** A question in words */
export function useQuestionText() {
  const t = useT()
  const word = useWord()
  return (file: File, { ask }: Question) => {
    if (ask.kind === 'edge') return t(`dossier.edge.${ask.by}.${ask.end}`)
    const v = word(ask.by, ask.value)
    // Asking for the entry itself, or for one of its facts
    if (ask.want === file.columns[0]) return t(`dossier.which.${ask.by as FactColumn}`, { v })
    return t(`dossier.what.${ask.want as FactColumn}`, { s: t(`dossier.one.${ask.by}`, { v }) })
  }
}
