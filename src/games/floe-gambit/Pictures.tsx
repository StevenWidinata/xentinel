import { useT } from '../../i18n'
import type { Pattern } from '../buzz-rush/tools'
import { CubeView, NetView } from '../fold-lines/Board'
import { IsoBuild } from '../three-views/Board'
import type { Depth } from '../../store/settings'
import { AnswerClock } from '../iceberg-sum/Board'
import { MAX_QUESTIONS } from './logic'
import type { Question } from './questions'

/* What the questions show: shapes of squares, a sheet with a gap, cube nets, cubes and stacks */

const xy = (n: number, c: number) => [c % n, Math.floor(c / n)] as const

/** The filled squares row by row, so the shape can be pictured without seeing it */
function useRows() {
  const t = useT()
  return (n: number, cells: Pattern) =>
    [...new Set(cells.map((c) => Math.floor(c / n)))]
      .sort((a, b) => a - b)
      .map((r) => t('gambit.shapeRow', { r: r + 1, list: cells.filter((c) => Math.floor(c / n) === r).map((c) => (c % n) + 1).join(', ') }))
      .join('. ')
}

/** A shape alone, drawn only as large as it is so every square is the same size */
function ShapeView({ n, cells, label }: { n: number; cells: Pattern; label?: string }) {
  const at = cells.map((c) => xy(n, c))
  const w = Math.max(...at.map(([x]) => x)) + 1
  const h = Math.max(...at.map(([, y]) => y)) + 1
  return (
    <svg className="fg-shape" viewBox={`${(w - n) / 2 - 0.05} ${(h - n) / 2 - 0.05} ${n + 0.1} ${n + 0.1}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {at.map(([x, y]) => (
        <rect key={`${x}.${y}`} x={x} y={y} width="1" height="1" />
      ))}
    </svg>
  )
}

function SheetView({ n, hole, label }: { n: number; hole: Pattern; label: string }) {
  return (
    <svg className="fg-shape fg-sheet" viewBox={`-0.05 -0.05 ${n + 0.1} ${n + 0.1}`} role="img" aria-label={label}>
      {Array.from({ length: n * n }, (_, c) => {
        const [x, y] = xy(n, c)
        return <rect key={c} data-gap={hole.includes(c) || undefined} x={x} y={y} width="1" height="1" />
      })}
    </svg>
  )
}

/** The picture a question is about */
export function Prompt({ q }: { q: Question }) {
  const t = useT()
  const rows = useRows()
  if (q.kind === 'turn') return <ShapeView n={q.n} cells={q.shape} label={t('gambit.shape', { rows: rows(q.n, q.shape) })} />
  if (q.kind === 'gap') return <SheetView n={q.n} hole={q.hole} label={t('gambit.sheet', { n: q.n, rows: rows(q.n, q.hole) })} />
  if (q.kind === 'cube') return <NetView cells={q.cells} symbols={q.symbols} />
  const list = Array.from({ length: q.size }, (_, r) => q.heights.slice(r * q.size, (r + 1) * q.size).join(' ')).join(', ')
  return <IsoBuild size={q.size} maxH={q.maxH} heights={q.heights} label={t('gambit.stacks', { list })} />
}

interface ChoicesProps {
  q: Question
  enabled: boolean
  revealed: boolean
  picked: number | null
  onPick: (i: number) => void
}

/** The four answers, picked by tapping or with the keys 1 to 4 */
export function Choices({ q, enabled, revealed, picked, onPick }: ChoicesProps) {
  const t = useT()
  const rows = useRows()
  const items =
    q.kind === 'cube'
      ? q.choices.map((v) => ({ view: <CubeView view={v} size={84} />, says: t('gambit.cube', { top: t(`fold.symbol.${v.top}`), left: t(`fold.symbol.${v.left}`), right: t(`fold.symbol.${v.right}`) }) }))
      : q.kind === 'blocks'
        ? q.choices.map((n) => ({ view: <span className="fg-num">{n}</span>, says: String(n) }))
        : q.choices.map((c) => ({ view: <ShapeView n={q.n} cells={c} />, says: rows(q.n, c) }))
  return (
    <div className="fg-choices" data-kind={q.kind} role="group" aria-label={t('gambit.choices')}>
      {items.map(({ view, says }, i) => {
        const state = revealed && i === q.answer ? 'right' : i === picked && i !== q.answer ? 'wrong' : undefined
        const label = `${i + 1}: ${says}`
        return (
          <button
            key={i}
            type="button"
            className="fg-choice"
            data-key={i + 1}
            data-state={state}
            aria-disabled={!enabled || undefined}
            aria-label={state === 'right' ? t('fold.choiceRight', { c: label }) : state === 'wrong' ? t('fold.choiceWrong', { c: label }) : label}
            onClick={() => enabled && onPick(i)}
          >
            {view}
          </button>
        )
      })}
    </div>
  )
}

interface AskPanelProps extends ChoicesProps {
  depth: Depth
  /** The question's number, from 0 */
  i: number
  /** The clock that is running: to answer, or to move */
  clock: { left: number; total: number } | null
  status: string
}

/** The whole question: what it asks, its picture, the answers, and how the race stands */
export function AskPanel({ depth, i, clock, status, ...choices }: AskPanelProps) {
  const t = useT()
  const { q } = choices
  return (
    <>
      <div className="fg-head-row">
        <div>
          <p className="fg-count">{t('gambit.question', { n: i + 1, total: MAX_QUESTIONS })}</p>
          <h2 className="fg-title">{t(q.kind === 'gap' && depth !== 'shallow' ? 'gambit.ask.gapTurned' : `gambit.ask.${q.kind}`)}</h2>
        </div>
        {clock && <AnswerClock {...clock} />}
      </div>
      <div className="fg-prompt" data-kind={q.kind}>
        <Prompt q={q} />
      </div>
      <Choices {...choices} />
      <p className="fg-status" role="status">
        {status}
      </p>
    </>
  )
}
