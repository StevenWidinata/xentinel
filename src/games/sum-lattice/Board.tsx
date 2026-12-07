import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { Eraser, RotateCcw } from 'lucide-react'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { CELLS, DIGITS, SIZE, checkGrid, colOf, rowOf, startGrid, type LineState, type Puzzle } from './logic'
import { firstOpen, open, type Fill } from './fill'
import './SumLattice.css'

/*
  The Sum Lattice board: the digits still to place float on the hazy sky at the
  waterline, and the lattice is a sheet of ice blocks frozen into the water below,
  each row's total on its right and each column's under it. A total catches the low
  sun once its line hits it, and turns red as soon as the line is past it or full and off.
*/

/* ---------- The sea ---------- */

interface SeaProps {
  puzzle: Puzzle
  /** The grid being filled in, live; or null to show a still grid */
  fill: Fill | null
  /** The grid to show when nobody is filling one in */
  grid?: readonly number[]
  /** Everything but the sky goes under while the game is paused */
  hidden?: boolean
}

export function LatticeSea({ puzzle, fill, grid: still, hidden }: SeaProps) {
  const t = useT()
  const live = !!fill
  const grid = fill?.grid ?? still ?? startGrid(puzzle)
  const check = useMemo(() => fill?.check ?? checkGrid(puzzle, grid), [fill, puzzle, grid])
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selectable = live && fill.selected !== null && open(puzzle, fill.selected)

  // Digits, clearing and moving from the keyboard: 1 to 9, Backspace, Delete or 0, and the arrows
  useEffect(() => {
    if (!fill) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return
      const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault()
        fill.put(Number(e.key))
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault()
        fill.clear()
      } else if (arrows[e.key]) {
        e.preventDefault()
        fill.move(...arrows[e.key])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Keyboard focus follows the selection while it is on the grid
  const selected = fill?.selected ?? null
  useEffect(() => {
    if (selected === null) return
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.closest('.lat-grid') && focused !== cellRefs.current[selected]) cellRefs.current[selected]?.focus({ preventScroll: true })
  }, [selected])

  const stateWord = (s: LineState) => (s === 'ok' ? t('lattice.lineOk') : s === 'over' ? t('lattice.lineOver') : s === 'off' ? t('lattice.lineOff') : '')

  return (
    <div className="lat-sea" data-live={live || undefined}>
      <div className="lat-sky">
        <div className="lat-tray" role="group" aria-label={t('lattice.digits')}>
          {DIGITS.map((d) => {
            const used = grid.includes(d)
            const fixed = Object.values(puzzle.givens).includes(d)
            return (
              <span key={d} className="lat-tray-slot">
                <button
                  type="button"
                  className="lat-digit"
                  data-used={used || undefined}
                  aria-label={used ? t('lattice.digitUsed', { d }) : String(d)}
                  aria-disabled={!selectable || fixed || undefined}
                  tabIndex={live ? 0 : -1}
                  onClick={() => selectable && !fixed && fill?.put(d)}
                >
                  <span translate="no">{d}</span>
                </button>
              </span>
            )
          })}
        </div>
      </div>
      <div className="lat-sun" aria-hidden="true" />
      <div className="lat-water">
        {hidden ? (
          <p className="lat-hidden">{t('lattice.hidden')}</p>
        ) : (
          <div className="lat-grid" role="group" aria-label={t('lattice.grid')}>
            {Array.from({ length: CELLS }, (_, cell) => {
              const r = rowOf(cell)
              const c = colOf(cell)
              const d = grid[cell]
              const given = !open(puzzle, cell)
              const label = given ? t('lattice.cellGiven', { r: r + 1, c: c + 1, d }) : d ? t('lattice.cellFilled', { r: r + 1, c: c + 1, d }) : t('lattice.cellEmpty', { r: r + 1, c: c + 1 })
              return (
                <button
                  key={cell}
                  ref={(el) => {
                    cellRefs.current[cell] = el
                  }}
                  type="button"
                  className="lat-cell"
                  style={{ gridRow: r + 1, gridColumn: c + 1 } as CSSProperties}
                  data-given={given || undefined}
                  data-filled={(d > 0 && !given) || undefined}
                  data-repeat={check.repeats.includes(cell) || undefined}
                  aria-pressed={live && !given ? selected === cell : undefined}
                  aria-disabled={!live || given || undefined}
                  aria-label={label}
                  tabIndex={live && !given ? (selected === cell || (selected === null && cell === firstOpen(puzzle)) ? 0 : -1) : -1}
                  onClick={() => live && !given && fill.select(cell)}
                >
                  <span translate="no">{d || ''}</span>
                </button>
              )
            })}
            {puzzle.rows.map((total, r) => (
              <span
                key={`r${r}`}
                className="lat-total"
                data-side="row"
                data-state={check.rows[r]}
                style={{ gridRow: r + 1, gridColumn: SIZE + 1 } as CSSProperties}
              >
                <span translate="no" aria-hidden="true">
                  {total}
                </span>
                <span className="visually-hidden">
                  {t('lattice.rowTotal', { r: r + 1, total })}
                  {stateWord(check.rows[r]) && `, ${stateWord(check.rows[r])}`}
                </span>
              </span>
            ))}
            {puzzle.cols.map((total, c) => (
              <span
                key={`c${c}`}
                className="lat-total"
                data-side="col"
                data-state={check.cols[c]}
                style={{ gridRow: SIZE + 1, gridColumn: c + 1 } as CSSProperties}
              >
                <span translate="no" aria-hidden="true">
                  {total}
                </span>
                <span className="visually-hidden">
                  {t('lattice.colTotal', { c: c + 1, total })}
                  {stateWord(check.cols[c]) && `, ${stateWord(check.cols[c])}`}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- Filling in: clear, start over and the keys ---------- */

export function FillBar({ fill, children }: { fill: Fill; children?: ReactNode }) {
  const t = useT()
  const { selected, grid, check } = fill
  const left = grid.filter((d) => d === 0).length
  const status = check.full ? t('lattice.fullOff') : selected === null ? t('lattice.pickSquare') : t('lattice.pickDigit', { n: left })

  return (
    <div className="lat-fill">
      <p className="lat-status" role="status">
        {status}
      </p>
      <div className="lat-tools">
        <button type="button" className="btn btn-quiet lat-tool" onClick={fill.clear} disabled={selected === null || grid[selected] === 0}>
          <Eraser aria-hidden="true" />
          {t('lattice.clear')}
        </button>
        <button type="button" className="btn btn-quiet lat-tool" onClick={fill.reset} disabled={fill.placed === 0}>
          <RotateCcw aria-hidden="true" />
          {t('lattice.reset')}
        </button>
        {children}
      </div>
      <p className="lat-keys">
        <Keycap>1</Keycap>–<Keycap>9</Keycap> {t('lattice.keyPlace')} <Keycap>←</Keycap>
        <Keycap>→</Keycap> {t('lattice.keyMove')} <Keycap>⌫</Keycap> {t('lattice.keyClear')}
      </p>
    </div>
  )
}

/* ---------- A small grid, for the way it could have gone ---------- */

export function SmallGrid({ title, grid, givens, tone }: { title: string; grid: readonly number[]; givens: Record<number, number>; tone?: 'way' }) {
  const t = useT()
  return (
    <div className="lat-small" data-tone={tone}>
      <p className="lat-small-title">{title}</p>
      <div className="lat-small-grid" role="img" aria-label={t('lattice.gridIs', { rows: [0, 1, 2].map((r) => grid.slice(r * SIZE, r * SIZE + SIZE).join(' ')).join(', ') })}>
        {grid.map((d, i) => (
          <span key={i} data-given={givens[i] !== undefined || undefined} translate="no">
            {d || ''}
          </span>
        ))}
      </div>
    </div>
  )
}

/* ---------- A room's reveal: everyone who solved it, fastest first ---------- */

export interface RankRow {
  id: string
  name: string
  solved: boolean
  points: number
  ms: number | null
}

export function Ranking({ rows, me }: { rows: RankRow[]; me: string }) {
  const t = useT()
  return (
    <div className="lat-ranking">
      <p className="lat-small-title">{t('lattice.ranking')}</p>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} className="lat-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined} style={{ '--i': i } as CSSProperties}>
            <span className="lat-rank-n" aria-hidden="true">
              {r.solved ? i + 1 : ''}
            </span>
            <span className="lat-rank-name">{r.id === me ? t('lattice.youName', { name: r.name }) : r.name}</span>
            <span className="lat-rank-time">
              {r.solved ? t(i === 0 ? 'lattice.rankFirst' : 'lattice.rankTime', { s: ((r.ms ?? 0) / 1000).toFixed(1) }) : t('lattice.rankNot')}
            </span>
            <span className="lat-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
