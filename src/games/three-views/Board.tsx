import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Check } from 'lucide-react'
import { useT } from '../../i18n'
import { match, viewsOf, type Heights, type Match, type Shape, type Views } from './logic'
import './ThreeViews.css'

/*
  The Three Views board. The rich thing on it is the build itself, drawn as a little stack
  of ice blocks seen from the front and the right, lit from above. Around it everything is
  flat: three view diagrams across the top, and the grid the player taps, seen from above
  with the front at the bottom and the right side on the right, as in the drawing.

  Each view draws the build's own view over the target's: a square both have is solid ice,
  one only the target has is a dashed outline still to fill, and one only the build has is
  crossed out as too much. A view that matches says so.

  The grid takes one tab stop: arrow keys move through it, Space or Enter adds a block,
  Backspace takes one off, and a number key sets the stack's height.
*/

type ViewName = 'top' | 'front' | 'side'

/** What each square of a view holds: both, only the target, only the build, or neither */
type Mark = 'both' | 'need' | 'extra' | 'none'

const markOf = (want: boolean, have: boolean): Mark => (want && have ? 'both' : want ? 'need' : have ? 'extra' : 'none')

/** A view's squares, row by row from the top, as the diagram draws them */
function squares(name: ViewName, size: number, maxH: number, target: Views, build: Views): Mark[] {
  if (name === 'top') return target.top.map((w, i) => markOf(w, build.top[i]))
  const want = target[name]
  const have = build[name]
  return Array.from({ length: maxH * size }, (_, i) => {
    const z = maxH - 1 - Math.floor(i / size)
    const k = i % size
    return markOf(want[k] > z, have[k] > z)
  })
}

function ViewDiagram({ name, shape, build, ok }: { name: ViewName; shape: Shape; build: Views; ok: boolean }) {
  const t = useT()
  const { size, maxH, views: target } = shape
  const marks = squares(name, size, maxH, target, build)

  // In words: what the target needs and what the build has, line by line
  let said: string
  if (name === 'top') {
    const line = (v: Views, r: number) => {
      const cols = v.top.slice(r * size, r * size + size).flatMap((x, k) => (x ? [k + 1] : []))
      return cols.length ? t('views.cols', { list: cols.join(', ') }) : t('views.none')
    }
    said = Array.from({ length: size }, (_, r) => t('views.topRow', { r: r + 1, want: line(target, r), have: line(build, r) })).join('; ')
  } else {
    said = t('views.heights', { want: target[name].join(', '), have: build[name].join(', ') })
  }

  return (
    <figure className="tv-view" data-ok={ok || undefined} style={{ '--cols': size } as CSSProperties}>
      <figcaption className="tv-view-head">
        <span className="tv-view-name">{t(`views.${name}`)}</span>
        <span className="tv-view-state">
          {ok ? (
            <>
              <Check size={14} strokeWidth={2} aria-hidden="true" />
              {t('views.matches')}
            </>
          ) : (
            t('views.notYet')
          )}
        </span>
      </figcaption>
      <div className="tv-view-grid" role="img" aria-label={`${t(`views.${name}`)}. ${ok ? t('views.matches') : t('views.notYet')}. ${said}`} data-view={name}>
        {marks.map((m, i) => (
          <span key={i} className="tv-sq" data-mark={m} />
        ))}
      </div>
    </figure>
  )
}

/** What the squares of a view mean; the diagrams say the same in words to screen readers */
function ViewKey() {
  const t = useT()
  return (
    <ul className="tv-key" aria-hidden="true">
      {(['both', 'need', 'extra'] as const).map((m) => (
        <li key={m}>
          <span className="tv-sq" data-mark={m} />
          {t(`views.key.${m}`)}
        </li>
      ))}
    </ul>
  )
}

/** The three target views, each with the build's own drawn over it */
export function ViewRow({ shape, build, match }: { shape: Shape; build: Heights; match: Match }) {
  const mine = viewsOf(shape.size, build)
  return (
    <div className="tv-views">
      <ViewDiagram name="top" shape={shape} build={mine} ok={match.top} />
      <ViewDiagram name="front" shape={shape} build={mine} ok={match.front} />
      <ViewDiagram name="side" shape={shape} build={mine} ok={match.side} />
      <ViewKey />
    </div>
  )
}

/** The grid seen from above: each square a stack, its height on its face; with onTap the squares take taps */
export function BuildGrid({ shape, heights, onTap, onSet }: { shape: Pick<Shape, 'size' | 'maxH'>; heights: Heights; onTap?: (cell: number) => void; onSet?: (cell: number, h: number) => void }) {
  const t = useT()
  const { size, maxH } = shape
  const [focus, setFocus] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  const key = (e: KeyboardEvent, c: number) => {
    const r = Math.floor(c / size)
    const k = c % size
    let next = c
    if (e.key === 'ArrowRight') next = k < size - 1 ? c + 1 : c
    else if (e.key === 'ArrowLeft') next = k > 0 ? c - 1 : c
    else if (e.key === 'ArrowDown') next = r < size - 1 ? c + size : c
    else if (e.key === 'ArrowUp') next = r > 0 ? c - size : c
    else if (e.key === 'Home') next = c - k
    else if (e.key === 'End') next = c - k + size - 1
    else if ((e.key === 'Backspace' || e.key === 'Delete') && onSet) {
      e.preventDefault()
      onSet(c, Math.max(0, heights[c] - 1))
      return
    } else if (/^[0-9]$/.test(e.key) && Number(e.key) <= maxH && onSet) {
      e.preventDefault()
      onSet(c, Number(e.key))
      return
    } else return
    e.preventDefault()
    setFocus(next)
    refs.current[next]?.focus()
  }

  const label = (c: number) => t(heights[c] === 1 ? 'views.squareOne' : 'views.square', { r: Math.floor(c / size) + 1, c: (c % size) + 1, n: heights[c] })

  return (
    <div className="tv-build">
      <div className="tv-build-grid" role="group" aria-label={onTap ? t('views.gridBuild', { max: maxH }) : t('views.gridShown')} style={{ '--size': size, '--max': maxH } as CSSProperties}>
        {heights.map((h, c) =>
          onTap ? (
            <button
              key={c}
              ref={(el) => {
                refs.current[c] = el
              }}
              type="button"
              className="tv-stack"
              data-h={h}
              data-thin={(h > 0 && h * 2 <= maxH) || undefined}
              style={{ '--h': h } as CSSProperties}
              aria-label={label(c)}
              tabIndex={c === focus ? 0 : -1}
              onFocus={() => setFocus(c)}
              onKeyDown={(e) => key(e, c)}
              onClick={() => onTap(c)}
            >
              {h > 0 && <span translate="no">{h}</span>}
            </button>
          ) : (
            <span key={c} className="tv-stack" data-h={h} data-thin={(h > 0 && h * 2 <= maxH) || undefined} style={{ '--h': h } as CSSProperties} role="img" aria-label={label(c)}>
              {h > 0 && <span translate="no">{h}</span>}
            </span>
          ),
        )}
      </div>
      <span className="tv-edge tv-edge-front" aria-hidden="true">
        {t('views.front')}
      </span>
      <span className="tv-edge tv-edge-side" aria-hidden="true">
        {t('views.side')}
      </span>
    </div>
  )
}

/*
  The build in three dimensions. A block at column x, row y (rows grow toward the front)
  and height z lands on the page at ((x - y) * 1, (x + y) * 0.5 - z): right is down and to
  the right, the front down and to the left, so the faces we see are the top, the front
  and the right side, as in the views. Blocks are drawn back to front, bottom to top.
*/
const P = (x: number, y: number, z: number) => `${(x - y).toFixed(2)},${((x + y) * 0.5 - z).toFixed(2)}`

export function IsoBuild({ size, maxH, heights, label }: { size: number; maxH: number; heights: Heights; label: string }) {
  const cubes: { x: number; y: number; z: number }[] = []
  for (let s = 0; s <= 2 * (size - 1); s++)
    for (let y = 0; y < size; y++) {
      const x = s - y
      if (x < 0 || x >= size) continue
      for (let z = 0; z < heights[y * size + x]; z++) cubes.push({ x, y, z })
    }
  const pad = 0.3
  return (
    <svg className="tv-iso" viewBox={`${-size - pad} ${-maxH - pad} ${2 * size + 2 * pad} ${size + maxH + 2 * pad}`} role="img" aria-label={label}>
      <polygon className="tv-iso-floor" points={[P(0, 0, 0), P(size, 0, 0), P(size, size, 0), P(0, size, 0)].join(' ')} />
      {/* The front edge of the floor, where the front view looks from */}
      <polyline className="tv-iso-front" points={[P(0, size, 0), P(size, size, 0)].join(' ')} />
      {cubes.map(({ x, y, z }) => (
        <g key={`${x}.${y}.${z}`} className="tv-cube">
          <polygon className="tv-cube-top" points={[P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)].join(' ')} />
          <polygon className="tv-cube-front" points={[P(x, y + 1, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x, y + 1, z)].join(' ')} />
          <polygon className="tv-cube-right" points={[P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x + 1, y, z)].join(' ')} />
        </g>
      ))}
    </svg>
  )
}

/**
 * The water: the three views with the build drawn over them, then the grid and the build in
 * three dimensions. shown is what the grid and the model show: the build itself, or at the
 * reveal of a miss, one build that fits. With onTap the grid takes taps
 */
export function ViewsSea({ shape, build, shown, caption, hidden, onTap, onSet }: { shape: Shape; build: Heights; shown?: Heights; caption: string; hidden?: boolean; onTap?: (cell: number) => void; onSet?: (cell: number, h: number) => void }) {
  const t = useT()
  const heights = shown ?? build
  return (
    <div className="tv-sea">
      {hidden ? (
        <p className="tv-hidden">{t('views.hidden')}</p>
      ) : (
        <>
          <ViewRow shape={shape} build={build} match={match(shape.views, viewsOf(shape.size, build))} />
          <div className="tv-play">
            <BuildGrid shape={shape} heights={heights} onTap={onTap} onSet={onSet} />
            <figure className="tv-model">
              <IsoBuild size={shape.size} maxH={shape.maxH} heights={heights} label={t('views.model', { what: caption })} />
              <figcaption className="tv-iso-caption">{caption}</figcaption>
            </figure>
          </div>
        </>
      )}
    </div>
  )
}

export interface RankRow {
  id: string
  name: string
  right: boolean
  views: number
  points: number
  ms: number | null
}

/** The room's ranking for a round: points, then the quicker; each row says how it went */
export function Ranking({ rows, me }: { rows: RankRow[]; me: string }) {
  const t = useT()
  return (
    <div className="tv-ranking">
      <p className="tv-ranking-title">{t('views.ranking')}</p>
      <ol>
        {rows.map((r, i) => {
          const s = r.ms === null ? '' : (r.ms / 1000).toFixed(1)
          const how = r.ms === null ? t('views.rankNone') : r.right ? t('views.rankRight', { s }) : t('views.rankViews', { k: r.views })
          return (
            <li key={r.id} className="tv-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
              <span className="tv-rank-n" aria-hidden="true">
                {r.ms === null ? '' : i + 1}
              </span>
              <span className="tv-rank-name">{r.id === me ? t('views.youName', { name: r.name }) : r.name}</span>
              <span className="tv-rank-how">{how}</span>
              <span className="tv-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
