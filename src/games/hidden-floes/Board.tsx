import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useT } from '../../i18n'
import { colOf, rowOf, type Cell, type Check, type Field } from './logic'
import './HiddenFloes.css'

/*
  The Hidden Floes board: a square of dark water ruled into a grid, 8, 10 or 12 a side. While the
  floes show, they sit on it as blocks of ice, and a thin bar drains for the time left to
  look. Then the water is empty and every cell is a switch to put ice back. At the reveal
  every cell is marked: exact ice, a near miss (with a ring, and the cell it stood for
  outlined), a wrong cell (crossed), or a floe cell left empty (a dashed outline).
  Marks never rest on colour alone.

  The grid takes one tab stop: arrow keys move through it, Space or Enter flips a cell.
*/

export type GridView =
  | { kind: 'look'; field: Field; left: number }
  /** Without onFlip the cells are locked: the rebuild went in and waits for the reveal */
  | { kind: 'rebuild'; filled: Cell[]; onFlip?: (c: Cell) => void }
  | { kind: 'reveal'; check: Check }

type Mark = 'ice' | 'exact' | 'near' | 'wrong' | 'missed' | 'stood' | null

function marksFor(view: GridView, size: number): Mark[] {
  const marks: Mark[] = Array(size * size).fill(null)
  if (view.kind === 'look') for (const c of view.field.cells) marks[c] = 'ice'
  else if (view.kind === 'rebuild') for (const c of view.filled) marks[c] = 'ice'
  else {
    const { exact, near, wrong, missed } = view.check
    for (const c of missed) marks[c] = 'missed'
    for (const [, m] of near) marks[m] = 'stood'
    for (const c of exact) marks[c] = 'exact'
    for (const [w] of near) marks[w] = 'near'
    for (const c of wrong) marks[c] = 'wrong'
  }
  return marks
}

interface GridProps {
  /** The grid's side, in cells */
  size: number
  view: GridView
  /** The water goes still and empty while the game is paused */
  hidden?: boolean
}

export function FloeGrid({ size, view, hidden }: GridProps) {
  const t = useT()
  const marks = marksFor(view, size)
  const live = view.kind === 'rebuild' && !!view.onFlip
  const [focus, setFocus] = useState<Cell>(0)
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([])

  const name = (c: Cell) => t('floes.cell', { r: rowOf(c, size) + 1, c: colOf(c, size) + 1 })
  const markLabel = (c: Cell, m: Mark) => {
    if (m === 'exact') return t('floes.markExact', { cell: name(c) })
    if (m === 'near') return t('floes.markNear', { cell: name(c) })
    if (m === 'wrong') return t('floes.markWrong', { cell: name(c) })
    if (m === 'missed' || m === 'stood') return t('floes.markMissed', { cell: name(c) })
    if (m === 'ice') return t('floes.markIce', { cell: name(c) })
    return name(c)
  }

  const move = (e: KeyboardEvent, c: Cell) => {
    let next = c
    const col = colOf(c, size)
    const row = rowOf(c, size)
    if (e.key === 'ArrowRight') next = col < size - 1 ? c + 1 : c
    else if (e.key === 'ArrowLeft') next = col > 0 ? c - 1 : c
    else if (e.key === 'ArrowDown') next = row < size - 1 ? c + size : c
    else if (e.key === 'ArrowUp') next = row > 0 ? c - size : c
    else if (e.key === 'Home') next = c - col
    else if (e.key === 'End') next = c - col + size - 1
    else return
    e.preventDefault()
    setFocus(next)
    cellRefs.current[next]?.focus()
  }

  let label = t('floes.gridLook')
  if (view.kind === 'rebuild') label = live ? t('floes.gridRebuild') : t('floes.gridLocked')
  else if (view.kind === 'reveal') label = t('floes.gridReveal')

  return (
    <div className="hf-sea" data-view={view.kind}>
      {view.kind === 'look' && (
        <div className="hf-look" aria-hidden="true">
          <span className="hf-look-bar" style={{ transform: `scaleX(${view.left})` }} />
        </div>
      )}
      {hidden ? (
        <p className="hf-hidden">{t('floes.hidden')}</p>
      ) : (
        <div className="hf-grid" role={live ? 'group' : 'img'} aria-label={live ? label : `${label}. ${summaryOf(view, t)}`} style={{ '--size': size } as CSSProperties}>
          {marks.map((m, c) =>
            live ? (
              <button
                key={c}
                ref={(el) => {
                  cellRefs.current[c] = el
                }}
                type="button"
                className="hf-cell"
                data-mark={m ?? undefined}
                aria-pressed={m === 'ice'}
                aria-label={name(c)}
                tabIndex={c === focus ? 0 : -1}
                onFocus={() => setFocus(c)}
                onKeyDown={(e) => move(e, c)}
                onClick={() => view.onFlip!(c)}
              />
            ) : (
              <span key={c} className="hf-cell" data-mark={m ?? undefined} aria-hidden="true" title={view.kind === 'reveal' && m ? markLabel(c, m) : undefined} />
            ),
          )}
        </div>
      )}
      {view.kind === 'reveal' && !hidden && <Legend />}
    </div>
  )
}

/** What a locked grid shows, in words, for screen readers */
function summaryOf(view: GridView, t: ReturnType<typeof useT>) {
  if (view.kind === 'look') return t('floes.summaryLook', { n: view.field.floes.length, k: view.field.cells.length })
  if (view.kind === 'rebuild') return t('floes.summaryFilled', { k: view.filled.length })
  const { exact, near, wrong, missed } = view.check
  return t('floes.summaryReveal', { e: exact.length, n: near.length, w: wrong.length, m: missed.length - near.length })
}

/** The key under a revealed grid */
function Legend() {
  const t = useT()
  const items: [Mark, string][] = [
    ['exact', t('floes.legendExact')],
    ['near', t('floes.legendNear')],
    ['wrong', t('floes.legendWrong')],
    ['missed', t('floes.legendMissed')],
  ]
  return (
    <ul className="hf-legend" aria-hidden="true">
      {items.map(([m, text]) => (
        <li key={m}>
          <span className="hf-cell" data-mark={m ?? undefined} />
          {text}
        </li>
      ))}
    </ul>
  )
}

/* ---------- A room's reveal: everyone's grid, most points first ---------- */

export interface RankRow {
  id: string
  name: string
  exact: number
  near: number
  perfect: boolean
  points: number
  ms: number | null
}

export function Ranking({ rows, me }: { rows: RankRow[]; me: string }) {
  const t = useT()
  return (
    <div className="hf-ranking">
      <p className="hf-ranking-title">{t('floes.ranking')}</p>
      <ol>
        {rows.map((r, i) => {
          const s = r.ms === null ? '' : (r.ms / 1000).toFixed(1)
          const how = r.ms === null ? t('floes.rankNone') : r.perfect ? t('floes.rankPerfect', { s }) : t('floes.rankSome', { e: r.exact, n: r.near, s })
          return (
            <li key={r.id} className="hf-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
              <span className="hf-rank-n" aria-hidden="true">
                {r.ms === null ? '' : i + 1}
              </span>
              <span className="hf-rank-name">{r.id === me ? t('floes.youName', { name: r.name }) : r.name}</span>
              <span className="hf-rank-how">{how}</span>
              <span className="hf-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
