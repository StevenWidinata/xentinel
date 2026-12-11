import type { CSSProperties } from 'react'
import { useT } from '../../i18n'
import { SKY_H, SKY_W, worth, type Colour, type Constellation, type Sky } from './logic'
import './StarTrace.css'

/*
  The Star Trace board: a night sky over the ice, split into one band per constellation.
  While the sky plays, each constellation lights its stars one after another, every
  light in a colour with its own mark. Then the picked constellation's stars become
  buttons to tap out in order. At the reveal its stars show the order they lit in,
  numbered and coloured, with the taps that went right and the one that slipped.
*/

/** Each colour's own mark, so colour is never the only cue */
export function ColourMark({ colour }: { colour: Colour }) {
  return (
    <svg className="st-mark" viewBox="0 0 20 20" aria-hidden="true">
      {colour === 'red' && <path d="M10 3 17.5 16.5h-15Z" />}
      {colour === 'gold' && <path d="M10 2.5 17.5 10 10 17.5 2.5 10Z" />}
      {colour === 'green' && <rect x="4" y="4" width="12" height="12" rx="1" />}
      {colour === 'blue' && <circle cx="10" cy="10" r="6.5" />}
      {colour === 'violet' && <path d="M4.5 3 10 8.5 15.5 3 17 4.5 11.5 10 17 15.5 15.5 17 10 11.5 4.5 17 3 15.5 8.5 10 3 4.5Z" />}
      {colour === 'white' && <path d="M8.5 3h3v5.5H17v3h-5.5V17h-3v-5.5H3v-3h5.5Z" />}
    </svg>
  )
}

export type SkyView =
  /** The sky plays: `lit` is the light up now, `playing` the constellation whose turn it is */
  | { kind: 'watch'; lit: { c: number; i: number } | null; playing: number | null }
  /** Picking and tapping: the picked constellation's stars are buttons once `onTap` is given */
  | { kind: 'trace'; picked: number | null; taps: number[]; onTap?: (star: number) => void }
  /** The picked constellation's order, with how the taps went */
  | { kind: 'reveal'; picked: number | null; taps: number[] }

interface SkyProps {
  sky: Sky
  view: SkyView
  /** The stars go under while the game is paused */
  hidden?: boolean
}

const pos = (x: number, y: number) => ({ left: `${(x / SKY_W) * 100}%`, top: `${(y / SKY_H) * 100}%` }) as CSSProperties

export function StarSky({ sky, view, hidden }: SkyProps) {
  const t = useT()
  const n = sky.constellations.length
  const focus = view.kind === 'watch' ? view.playing : view.picked
  return (
    <div className="st-sky" data-view={view.kind} style={{ '--bands': n } as CSSProperties}>
      {hidden ? (
        <p className="st-hidden">{t('trace.hidden')}</p>
      ) : (
        <>
          <svg className="st-lines" viewBox={`0 0 ${SKY_W} ${SKY_H}`} preserveAspectRatio="none" aria-hidden="true">
            {sky.constellations.map((con, c) =>
              con.lines.map(([a, b], k) => (
                <line
                  key={`${c}-${k}`}
                  x1={con.stars[a].x}
                  y1={con.stars[a].y}
                  x2={con.stars[b].x}
                  y2={con.stars[b].y}
                  data-focus={focus === c || undefined}
                  data-dim={(focus !== null && focus !== c) || undefined}
                />
              )),
            )}
          </svg>
          {sky.constellations.map((con, c) => (
            <Band key={c} con={con} c={c} n={n} view={view} dim={focus !== null && focus !== c && view.kind !== 'watch'} />
          ))}
        </>
      )}
    </div>
  )
}

function Band({ con, c, n, view, dim }: { con: Constellation; c: number; n: number; view: SkyView; dim: boolean }) {
  const t = useT()
  const live = view.kind === 'trace' && view.picked === c && view.onTap
  const shown = view.kind !== 'watch' && view.picked === c ? view.taps : []
  // Stars tapped right so far, by star, with the light that each tap answered
  const right = new Map<number, number[]>()
  let slip: number | null = null
  shown.forEach((star, k) => {
    if (slip !== null) return
    if (con.order[k]?.star === star) right.set(star, [...(right.get(star) ?? []), k])
    else slip = star
  })
  const revealing = view.kind === 'reveal' && view.picked === c

  return (
    <div className="st-band" role="group" aria-label={t('trace.band', { c: c + 1, n })} data-dim={dim || undefined}>
      {con.stars.map((s, i) => {
        const lit = view.kind === 'watch' && view.lit?.c === c && con.order[view.lit.i].star === i ? con.order[view.lit.i].colour : null
        const hits = right.get(i) ?? []
        const lastHit = hits.length ? con.order[hits[hits.length - 1]].colour : null
        const lights = revealing ? con.order.map((l, k) => ({ ...l, k })).filter((l) => l.star === i) : []
        const colour = lit ?? lastHit ?? (revealing ? lights[0]?.colour : null)
        const style = pos(s.x, s.y)
        const body = (
          <>
            <span className="st-dot">{colour && <ColourMark colour={colour} />}</span>
            {revealing && lights.length > 0 && (
              <span className="st-orders" aria-hidden="true" translate="no">
                {lights.map((l) => (
                  <span key={l.k} className="st-order" data-colour={l.colour} data-right={hits.includes(l.k) || undefined}>
                    {l.k + 1}
                  </span>
                ))}
              </span>
            )}
          </>
        )
        const common = {
          className: 'st-star',
          style,
          'data-colour': colour ?? undefined,
          'data-lit': lit ? true : undefined,
          'data-hit': hits.length ? true : undefined,
          'data-slip': slip === i || undefined,
        }
        if (live) {
          const label = hits.length ? t('trace.starTapped', { i: i + 1, k: hits.map((k) => k + 1).join(', ') }) : t('trace.star', { i: i + 1 })
          return (
            <button key={i} type="button" {...common} aria-label={label} onClick={() => view.onTap!(i)}>
              {body}
            </button>
          )
        }
        let label = t('trace.star', { i: i + 1 })
        if (lit) label = t('trace.starLit', { i: i + 1, colour: t(`trace.colour.${lit}`) })
        else if (revealing && lights.length) label = t('trace.starOrder', { i: i + 1, k: lights.map((l) => l.k + 1).join(', ') })
        return (
          <span key={i} {...common} role="img" aria-label={label}>
            {body}
          </span>
        )
      })}
    </div>
  )
}

/** One button per constellation, under its own band: how many lights, and what it is worth */
export function Picker({ sky, picked, onPick, locked }: { sky: Sky; picked: number | null; onPick: (c: number) => void; locked: boolean }) {
  const t = useT()
  return (
    <div className="st-picker" role="group" aria-label={t('trace.pickLabel')} style={{ '--bands': sky.constellations.length } as CSSProperties}>
      {sky.constellations.map((con, c) => (
        <button
          key={c}
          type="button"
          className="st-pick"
          aria-pressed={picked === c}
          disabled={locked && picked !== c}
          onClick={() => onPick(c)}
          aria-label={t('trace.pickOne', { c: c + 1, k: con.order.length, w: worth(con) })}
        >
          <span className="st-pick-k">{t('trace.lights', { k: con.order.length })}</span>
          <span className="st-pick-w">{t('trace.worth', { w: worth(con) })}</span>
        </button>
      ))}
    </div>
  )
}

/* ---------- A room's reveal: everyone's trace, most points first ---------- */

export interface RankRow {
  id: string
  name: string
  picked: number | null
  right: number
  whole: boolean
  points: number
  ms: number | null
}

export function Ranking({ rows, sky, me }: { rows: RankRow[]; sky: Sky; me: string }) {
  const t = useT()
  return (
    <div className="st-ranking">
      <p className="st-ranking-title">{t('trace.ranking')}</p>
      <ol>
        {rows.map((r, i) => {
          const k = r.picked === null ? 0 : sky.constellations[r.picked].order.length
          const s = r.ms === null ? '' : (r.ms / 1000).toFixed(1)
          let how: string
          if (r.ms === null) how = t('trace.rankNone')
          else if (r.picked === null) how = t('trace.rankNoPick')
          else if (r.whole) how = t('trace.rankWhole', { k, s })
          else how = t('trace.rankSome', { r: r.right, k, s })
          return (
            <li key={r.id} className="st-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
              <span className="st-rank-n" aria-hidden="true">
                {r.ms === null ? '' : i + 1}
              </span>
              <span className="st-rank-name">{r.id === me ? t('trace.youName', { name: r.name }) : r.name}</span>
              <span className="st-rank-how">{how}</span>
              <span className="st-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
