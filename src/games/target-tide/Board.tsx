import { useEffect, type CSSProperties } from 'react'
import { RotateCcw, Undo2 } from 'lucide-react'
import { useT } from '../../i18n'
import { OPS, SIGN, describe, type Op, type Step, type Tile } from './logic'
import type { Build } from './build'
import './TargetTide.css'

/*
  The Target Tide board: the target sits on the hazy sky at the waterline, and the
  numbers float below as pans of ice. Tapping a number, a sign and another number
  freezes the two into one new pan where the first one floated. Tiles that can't
  finish the sum picked so far dim, so a merge that breaks the rules can't be made.
*/

/* ---------- The sea ---------- */

interface SeaProps {
  target: number
  build: Build | null
  /** The tiles to show when nobody is building: the dealt numbers, or a finished build */
  tiles?: Tile[]
  how?: Map<number, string>
  /** Tiles can be tapped */
  live: boolean
  /** The tile an answer used, lit at the reveal */
  lit?: number | null
}

export function TideSea({ target, build, tiles: shownTiles, how: shownHow, live, lit }: SeaProps) {
  const t = useT()
  const tiles = build?.tiles ?? shownTiles ?? []
  const how = build?.how ?? shownHow
  return (
    <div className="tide-sea" role="group" aria-label={t('tide.sea', { target, nums: tiles.map((x) => x.value).join(', ') })}>
      <div className="tide-sky">
        <span className="tide-target-label">{t('tide.target')}</span>
        <span className="tide-target" translate="no">
          {target}
        </span>
      </div>
      <div className="tide-sun" aria-hidden="true" />
      <ul className="tide-water">
        {tiles.map((tile) => {
          const made = how?.get(tile.id)
          const picked = build?.picked === tile.id
          const dim = !!build && build.sign !== null && !picked && !build.canFinish(tile.id)
          const label = made ? t('tide.madeFrom', { n: tile.value, how: made }) : String(tile.value)
          return (
            <li key={tile.id} className="tide-cell">
              <button
                type="button"
                className="tide-floe"
                data-shape={tile.id % 3}
                data-made={made ? '' : undefined}
                data-new={build && tile.id === build.newest ? '' : undefined}
                data-lit={lit === tile.id || undefined}
                aria-pressed={live ? picked : undefined}
                aria-disabled={!live || dim || undefined}
                aria-label={label}
                tabIndex={live ? 0 : -1}
                onClick={() => live && !dim && build?.tap(tile.id)}
              >
                <span className="tide-floe-n" translate="no">
                  {tile.value}
                </span>
                {made && (
                  <span className="tide-floe-how" aria-hidden="true" translate="no">
                    {made}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/* ---------- Building: signs, undo, start over and the answer ---------- */

interface BuildBarProps {
  build: Build
  ops: readonly Op[]
  target: number
  all: boolean
  onAnswer: (tile: Tile) => void
}

export function BuildBar({ build, ops, target, all, onAnswer }: BuildBarProps) {
  const t = useT()
  const { picked, sign, answerTile, tiles } = build
  const pickedTile = tiles.find((x) => x.id === picked)
  const ready = all ? tiles.length === 1 : !!answerTile
  const answer = all ? (tiles.length === 1 ? tiles[0] : null) : answerTile
  const off = answer ? Math.abs(answer.value - target) : null

  // Signs and undo from the keyboard too: + - * x / and Backspace
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return
      const op: Op | null = e.key === '+' ? 'add' : e.key === '-' ? 'sub' : e.key === '*' || e.key === 'x' ? 'mul' : e.key === '/' ? 'div' : null
      if (op) {
        e.preventDefault()
        build.pickSign(op)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        build.undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const status =
    picked === null
      ? t('tide.pickFirst')
      : sign === null
        ? t('tide.pickSign')
        : t('tide.pickSecond', { a: pickedTile?.value ?? '', sign: SIGN[sign] })
  const hint = sign === 'sub' ? t('tide.subHint') : sign === 'div' ? t('tide.divHint') : null

  return (
    <div className="tide-build">
      <div className="tide-build-row">
        <div className="tide-signs" role="group" aria-label={t('tide.signs')}>
          {OPS.filter((op) => ops.includes(op)).map((op) => (
            <button
              key={op}
              type="button"
              className="tide-sign"
              data-op={op}
              aria-pressed={sign === op}
              aria-label={t(`iceberg.op.${op}`)}
              disabled={picked === null}
              onClick={() => build.pickSign(op)}
            >
              <span aria-hidden="true">{SIGN[op]}</span>
            </button>
          ))}
        </div>
        <div className="tide-tools">
          <button type="button" className="btn btn-quiet tide-tool" onClick={build.undo} disabled={!build.steps.length && sign === null}>
            <Undo2 aria-hidden="true" />
            {t('tide.undo')}
          </button>
          <button type="button" className="btn btn-quiet tide-tool" onClick={build.reset} disabled={!build.steps.length && picked === null}>
            <RotateCcw aria-hidden="true" />
            {t('tide.reset')}
          </button>
        </div>
      </div>
      <p className="tide-status" role="status">
        {status}
        {hint && <span className="tide-hint">{hint}</span>}
      </p>
      <div className="tide-answer-row">
        <p className="tide-off" data-on={off === 0 || undefined}>
          {off === null ? '' : off === 0 ? t('tide.onTarget') : t('tide.away', { n: off })}
        </p>
        <button type="button" className="btn btn-primary" disabled={!ready || !answer} onClick={() => answer && onAnswer(answer)}>
          {answer ? t('tide.answer', { n: answer.value }) : all ? t('tide.needAll') : t('tide.answer', { n: '' }).trim()}
        </button>
      </div>
    </div>
  )
}

/* ---------- The working, as lines of sums ---------- */

export function Working({ title, numbers, steps, tone }: { title: string; numbers: readonly number[]; steps: readonly Step[]; tone?: 'way' }) {
  const lines = describe(numbers, steps)
  if (!lines.length) return null
  return (
    <div className="tide-working" data-tone={tone}>
      <p className="tide-working-title">{title}</p>
      <ol>
        {lines.map((line, i) => (
          <li key={i} translate="no" style={{ '--i': i } as CSSProperties}>
            {line}
          </li>
        ))}
      </ol>
    </div>
  )
}

/* ---------- A room's reveal: everyone's working, closest first ---------- */

export interface RankRow {
  id: string
  name: string
  value: number | null
  off: number | null
  points: number
  steps: readonly Step[]
}

export function Ranking({ rows, numbers, me }: { rows: RankRow[]; numbers: readonly number[]; me: string }) {
  const t = useT()
  return (
    <div className="tide-ranking">
      <p className="tide-working-title">{t('tide.ranking')}</p>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} className="tide-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined} style={{ '--i': i } as CSSProperties}>
            <span className="tide-rank-n" aria-hidden="true">
              {r.value === null ? '' : i + 1}
            </span>
            <div className="tide-rank-body">
              <p className="tide-rank-head">
                <span className="tide-rank-name">{r.id === me ? t('tide.youName', { name: r.name }) : r.name}</span>
                <span className="tide-rank-value" translate="no">
                  {r.value === null ? t('tide.noAnswerShort') : r.off === 0 ? t('tide.rankExact', { value: r.value }) : t('tide.rankNear', { value: r.value, off: r.off ?? 0 })}
                </span>
              </p>
              {r.steps.length > 0 && (
                <p className="tide-rank-way" translate="no">
                  {describe(numbers, r.steps).join(' · ')}
                </p>
              )}
            </div>
            <span className="tide-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
