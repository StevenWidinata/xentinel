import type { CSSProperties } from 'react'
import { useT } from '../../i18n'
import { SKY_H, SKY_W, type Colour, type Sky } from './logic'
import type { Flash } from './useChainRun'
import './StarTrace.css'

/*
  The Star Trace board: one night sky over the ice, every star in its own colour with its
  own mark. While the chain plays, one star at a time lights up bright. Then every star
  is a button. A miss shows the star that was due, ringed, with the wrong one marked; at
  the end of a run the stars show the chain's order, numbered.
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

interface SkyProps {
  sky: Sky
  /** The star lit now, and which light of the chain it is, so a star lit twice in a row reads as two */
  lit: number | null
  litIndex?: number | null
  /** The star just tapped right, keyed so it lights again on the next tap */
  pressed?: { star: number; n: number } | null
  flash?: Flash | null
  /** Given while it is your turn: every star is a button */
  onTap?: (star: number) => void
  /** At the end of a run: the chain's first so many links, numbered on their stars */
  order?: number
  /** The stars go under while the game is paused */
  hidden?: boolean
}

const pos = (x: number, y: number) => ({ left: `${(x / SKY_W) * 100}%`, top: `${(y / SKY_H) * 100}%` }) as CSSProperties

export function StarSky({ sky, lit, litIndex, pressed, flash, onTap, order, hidden }: SkyProps) {
  const t = useT()
  const due = flash?.kind === 'missed' ? flash.due : null
  const wrong = flash?.kind === 'missed' ? flash.tapped : null
  const numbers = (i: number) => (order ? sky.chain.slice(0, order).flatMap((s, k) => (s === i ? [k + 1] : [])) : [])
  return (
    <div className="st-sky" data-live={onTap ? true : undefined} data-cleared={flash?.kind === 'cleared' || undefined}>
      {hidden ? (
        <p className="st-hidden">{t('trace.hidden')}</p>
      ) : (
        <>
          <svg className="st-lines" viewBox={`0 0 ${SKY_W} ${SKY_H}`} preserveAspectRatio="none" aria-hidden="true">
            {sky.lines.map(([a, b], k) => (
              <line key={k} x1={sky.stars[a].x} y1={sky.stars[a].y} x2={sky.stars[b].x} y2={sky.stars[b].y} />
            ))}
          </svg>
          {sky.stars.map((s, i) => {
            const colour = sky.colours[i]
            const isLit = lit === i
            const isPressed = pressed?.star === i
            const nums = numbers(i)
            const name = t('trace.starName', { i: i + 1, colour: t(`trace.colour.${colour}`) })
            let label = name
            if (isLit) label = t('trace.starLit', { name })
            else if (due === i) label = t('trace.starDue', { name })
            else if (wrong === i) label = t('trace.starWrong', { name })
            else if (nums.length) label = t('trace.starOrder', { name, k: nums.join(', ') })
            const common = {
              className: 'st-star',
              style: pos(s.x, s.y),
              'data-colour': colour,
              'data-lit': isLit || isPressed || undefined,
              'data-due': due === i || undefined,
              'data-slip': wrong === i || undefined,
            }
            const body = (
              <>
                {/* A new key per light, so the same star lit twice running lights twice */}
                <span key={isLit ? `l${litIndex}` : isPressed ? `p${pressed!.n}` : 'idle'} className="st-dot">
                  <ColourMark colour={colour} />
                </span>
                {nums.length > 0 && (
                  <span className="st-orders" aria-hidden="true" translate="no">
                    {nums.map((k) => (
                      <span key={k} className="st-order">
                        {k}
                      </span>
                    ))}
                  </span>
                )}
              </>
            )
            return onTap ? (
              <button key={i} type="button" {...common} aria-label={label} onClick={() => onTap(i)}>
                {body}
              </button>
            ) : (
              <span key={i} {...common} role="img" aria-label={label}>
                {body}
              </span>
            )
          })}
        </>
      )}
    </div>
  )
}

/** The chain this turn, how far into it you are, and the lives left as a row of marks */
export function ChainBar({ length, taps, lives, of, best }: { length: number; taps: number; lives: number; of: number; best: number }) {
  const t = useT()
  return (
    <div className="st-chainbar">
      <p className="st-chain">
        <span className="st-chain-label">{t('trace.chain')}</span>
        <span className="st-chain-n" translate="no">
          {length}
        </span>
      </p>
      <p className="st-chain-progress" aria-live="polite">
        {taps > 0 ? t('trace.progress', { k: taps, n: length }) : best > 0 ? t('trace.best', { k: best }) : ''}
      </p>
      <p className="st-lives" aria-label={t('trace.livesLeft', { k: lives, n: of })}>
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className="st-life" data-gone={i >= lives || undefined} aria-hidden="true" />
        ))}
      </p>
    </div>
  )
}

/* ---------- A room's reveal: everyone's longest chain, longest first ---------- */

export interface RankRow {
  id: string
  name: string
  best: number
  top: boolean
  points: number
  ms: number | null
}

export function Ranking({ rows, me }: { rows: RankRow[]; me: string }) {
  const t = useT()
  return (
    <div className="st-ranking">
      <p className="st-ranking-title">{t('trace.ranking')}</p>
      <ol>
        {rows.map((r, i) => {
          const s = r.ms === null ? '' : (r.ms / 1000).toFixed(1)
          let how: string
          if (r.ms === null) how = t('trace.rankNone')
          else if (r.top) how = t('trace.rankTop', { k: r.best, s })
          else if (r.best === 0) how = t('trace.rankZero', { s })
          else how = t('trace.rankChain', { k: r.best, s })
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
