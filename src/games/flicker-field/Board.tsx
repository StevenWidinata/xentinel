import { useState, type CSSProperties } from 'react'
import { useT } from '../../i18n'
import type { Depth } from '../../store/settings'
import type { Field } from './logic'
import './FlickerField.css'

/*
  The Flicker Field board: the total waits on the hazy sky at the waterline, and the
  grid is a sheet of ice blocks frozen into the water below. A steady number is cut
  into its block; a blinking one comes and goes on its own beat while its block stays,
  so there is always a place to look back to. At the reveal every number holds still,
  the ones that blinked keep a mark, each row's sum sits beside it, and the total
  catches the sun.
*/

interface SeaProps {
  field: Field
  depth: Depth
  /** The round is over: everything holds still and the sums show */
  revealed: boolean
  /** Everything but the sky goes under while the game is paused */
  hidden?: boolean
  /** When the round began, so every blink starts at the point in its beat the round is at */
  startedAt: number
}

export function FieldSea({ field, depth, revealed, hidden, startedAt }: SeaProps) {
  const t = useT()
  const { size, total } = field

  return (
    <div className="ff-sea" data-revealed={revealed || undefined} style={{ '--size': size } as CSSProperties}>
      <div className="ff-sky">
        <span className="ff-total-label">{t('flicker.total')}</span>
        <span className="ff-total" translate="no">
          {revealed ? total : '?'}
        </span>
      </div>
      <div className="ff-sun" aria-hidden="true" />
      <div className="ff-water">
        {hidden ? (
          <p className="ff-hidden">{t('flicker.hidden')}</p>
        ) : (
          <Grid field={field} depth={depth} revealed={revealed} startedAt={startedAt} />
        )}
      </div>
    </div>
  )
}

/**
 * The blocks. Each blink's starting point is fixed when the grid mounts, from how far into
 * the round that is: changing a running animation's delay would make it jump. The grid
 * mounts again after a pause, so it picks the beat up where the round has got to
 */
function Grid({ field, depth, revealed, startedAt }: Omit<SeaProps, 'hidden'>) {
  const t = useT()
  const { size, numbers, blinks } = field
  const [elapsed] = useState(() => Math.max(0, Date.now() - startedAt))
  const rows = Array.from({ length: size }, (_, r) => numbers.slice(r * size, r * size + size))
  return (
    <div className="ff-grid" role="group" aria-label={t('flicker.grid', { n: numbers.length, k: Object.keys(blinks).length })}>
      {numbers.map((n, cell) => {
        const b = blinks[cell]
        return (
          <span
            key={cell}
            className="ff-cell"
            data-blink={b ? '' : undefined}
            data-depth={depth}
            style={{ gridRow: Math.floor(cell / size) + 1, gridColumn: (cell % size) + 1 }}
          >
            <span
              className="ff-num"
              translate="no"
              style={b && !revealed ? ({ '--beat': `${b.beat}ms`, '--delay': `-${(elapsed + b.offset) % b.beat}ms` } as CSSProperties) : undefined}
            >
              {n}
            </span>
          </span>
        )
      })}
      {revealed &&
        rows.map((row, r) => {
          const sum = row.reduce((a, b) => a + b, 0)
          return (
            <span key={`r${r}`} className="ff-row-sum" style={{ gridRow: r + 1, gridColumn: size + 1 }}>
              <span aria-hidden="true" translate="no">
                {sum}
              </span>
              <span className="visually-hidden">{t('flicker.rowSum', { r: r + 1, n: sum })}</span>
            </span>
          )
        })}
    </div>
  )
}
