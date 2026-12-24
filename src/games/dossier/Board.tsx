import { useEffect, useRef, type ReactNode } from 'react'
import { Anchor, Check, Package, Phone, X } from 'lucide-react'
import { useT } from '../../i18n'
import { AnswerClock } from '../iceberg-sum/Board'
import { QUESTION_MS, type File, type FileKind, type Question } from './logic'
import { useCellText, useQuestionText } from './text'
import './Dossier.css'

/*
  The Dossier board: a harbour folder. Open, it holds one sheet of paper with the whole
  file as a table. Closed, a slip on its cover asks the questions, four choices each, by
  tap or keys 1 to 4. At the reveal the sheet is back, with the cells the questions were
  after marked right or missed.
*/

const ICON: Record<FileKind, typeof Anchor> = { log: Anchor, phones: Phone, manifest: Package }

/** The folder, its tab naming the file, around whatever lies on it */
export function Folder({ kind, children }: { kind: FileKind; children: ReactNode }) {
  const t = useT()
  const Icon = ICON[kind]
  return (
    <div className="ds-folder" data-kind={kind}>
      <p className="ds-tab">
        <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
        {t(`dossier.file.${kind}`)}
      </p>
      <div className="ds-cover">{children}</div>
    </div>
  )
}

/** A line on the closed folder, for a pause */
export function Closed({ children }: { children: ReactNode }) {
  return <p className="ds-closed">{children}</p>
}

/** Whether each cell a question was after was got right; a cell asked for twice is missed if either answer was */
function marksOf(file: File, questions: Question[], answers: (number | null)[]) {
  const marks = new Map<string, boolean>()
  questions.forEach((q, i) => {
    const col = file.columns.indexOf(q.ask.want)
    const row = file.rows.findIndex((cells) => cells[col] === q.choices[q.answer])
    const id = `${row}:${col}`
    marks.set(id, answers[i] === q.answer && marks.get(id) !== false)
  })
  return marks
}

/** The whole file on its sheet; with answers, the cells asked for are marked */
export function Sheet({ file, questions, answers }: { file: File; questions?: Question[]; answers?: (number | null)[] }) {
  const t = useT()
  const say = useCellText()
  const marks = questions && answers ? marksOf(file, questions, answers) : null
  return (
    <div className="ds-paper">
      <table className="ds-table">
        <caption className="visually-hidden">{t(`dossier.file.${file.kind}`)}</caption>
        <thead>
          <tr>
            {file.columns.map((c) => (
              <th key={c} scope="col">
                {t(`dossier.column.${c}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {file.rows.map((cells, r) => (
            <tr key={r}>
              {cells.map((v, c) => {
                const mark = marks?.get(`${r}:${c}`)
                const body = (
                  <span className="ds-cell" data-mark={mark === undefined ? undefined : mark ? 'right' : 'missed'}>
                    {say(file.columns[c], v)}
                    {mark !== undefined && (
                      <>
                        {mark ? <Check size={16} strokeWidth={2} aria-hidden="true" /> : <X size={16} strokeWidth={2} aria-hidden="true" />}
                        <span className="visually-hidden">, {t(mark ? 'dossier.markRight' : 'dossier.markMissed')}</span>
                      </>
                    )}
                  </span>
                )
                return c === 0 ? (
                  <th key={c} scope="row" translate="no">
                    {body}
                  </th>
                ) : (
                  <td key={c} translate="no">
                    {body}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A second tap of a double tap must not answer the question that just came up */
const SETTLE_MS = 250

interface SlipProps {
  file: File
  q: Question
  k: number
  n: number
  left: number
  /** Without it the choices are only shown: already answered, or someone watching */
  onAnswer?: (choice: number) => void
  /** The choice this phone sent */
  picked?: number | null
  after?: ReactNode
}

/** One question on the closed folder. Mount it with key={k}, so each one arrives fresh */
export function Slip({ file, q, k, n, left, onAnswer, picked, after }: SlipProps) {
  const t = useT()
  const ask = useQuestionText()
  const say = useCellText()
  const heading = useRef<HTMLParagraphElement>(null)
  const cameAt = useRef(Infinity)

  const pick = (i: number) => {
    if (performance.now() - cameAt.current > SETTLE_MS) onAnswer?.(i)
  }
  const pickRef = useRef(pick)
  useEffect(() => {
    pickRef.current = pick
  })

  // The question takes the focus, so it is read out and Tab goes on to its choices
  useEffect(() => {
    cameAt.current = performance.now()
    heading.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key)) return
      e.preventDefault()
      pickRef.current(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="ds-paper ds-slip">
      <div className="ds-slip-head">
        <p className="ds-slip-n">{t('dossier.questionOf', { k: k + 1, n })}</p>
        <AnswerClock left={left} total={QUESTION_MS} />
      </div>
      <p ref={heading} className="ds-q" id={`ds-q-${k}`} tabIndex={-1}>
        {ask(file, q)}
      </p>
      <div className="ds-choices" role="group" aria-labelledby={`ds-q-${k}`}>
        {q.choices.map((c, i) => (
          <button key={i} type="button" className="ds-choice" data-picked={picked === i || undefined} aria-disabled={!onAnswer || undefined} aria-pressed={picked === undefined ? undefined : picked === i} onClick={() => pick(i)}>
            <span className="ds-key" aria-hidden="true">
              {i + 1}
            </span>
            <span className="ds-choice-text" translate="no">
              {say(q.ask.want, c)}
            </span>
          </button>
        ))}
      </div>
      {after}
    </div>
  )
}

/** Every question with the player's answer and the right one */
export function AnswerList({ file, questions, answers }: { file: File; questions: Question[]; answers: (number | null)[] }) {
  const t = useT()
  const ask = useQuestionText()
  const say = useCellText()
  return (
    <ol className="ds-answers" aria-label={t('dossier.answersLabel')}>
      {questions.map((q, i) => {
        const mine = answers[i]
        const right = mine === q.answer
        const a = say(q.ask.want, q.choices[q.answer])
        return (
          <li key={i} className="ds-answer" data-right={right || undefined}>
            {right ? <Check size={18} strokeWidth={2} aria-hidden="true" /> : <X size={18} strokeWidth={2} aria-hidden="true" />}
            <span className="ds-answer-q">{ask(file, q)}</span>
            <span className="ds-answer-a">
              {right ? t('dossier.answerRight', { a }) : mine === null ? t('dossier.answerNone', { a }) : t('dossier.answerWrong', { yours: say(q.ask.want, q.choices[mine]), a })}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export interface RankRow {
  id: string
  name: string
  right: number
  points: number
  ms: number | null
}

/** The room's ranking for a file: points, then the quicker */
export function Ranking({ rows, questions, me }: { rows: RankRow[]; questions: number; me: string }) {
  const t = useT()
  return (
    <div>
      <p className="ds-ranking-title">{t('dossier.ranking')}</p>
      <ol className="ds-ranking">
        {rows.map((r, i) => (
          <li key={r.id} className="ds-rank" data-me={r.id === me || undefined}>
            <span className="ds-rank-n" aria-hidden="true">
              {r.ms === null ? '' : i + 1}
            </span>
            <span className="ds-rank-name">{r.id === me ? t('dossier.youName', { name: r.name }) : r.name}</span>
            <span className="ds-rank-how">{r.ms === null ? t('dossier.rankNone') : t('dossier.rankHow', { k: r.right, n: questions, s: (r.ms / 1000).toFixed(1) })}</span>
            <span className="ds-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
