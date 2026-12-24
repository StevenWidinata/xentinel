import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { useT } from '../../i18n'
import { WEIGHTS, saidTrue, seated, type Balance, type Person, type Puzzle, type Tile, type Weight } from './puzzles'
import { sentence, useSiegeText } from './text'

/* What each puzzle shows, drawn on the night sky; once it is over the same drawing holds the solution */

/** Five points round a centre, for the stars everywhere on this board */
function starPath(cx: number, cy: number, r: number) {
  return Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI * i) / 5 - Math.PI / 2
    const k = i % 2 ? r * 0.45 : r
    return `${i ? 'L' : 'M'}${(cx + k * Math.cos(a)).toFixed(2)} ${(cy + k * Math.sin(a)).toFixed(2)}`
  }).join('') + 'Z'
}

export function Star({ size = 18 }: { size?: number }) {
  return (
    <svg className="ss-star" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <path d={starPath(10, 10.6, 9.6)} />
    </svg>
  )
}

/* ---------- Tiles ---------- */

function Mark({ shape, fill, x, y, r }: { shape: Tile['shape']; fill: number; x: number; y: number; r: number }) {
  const path =
    shape === 'circle'
      ? `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
      : shape === 'square'
        ? `M${x - r * 0.88} ${y - r * 0.88}h${r * 1.76}v${r * 1.76}h${-r * 1.76}Z`
        : shape === 'triangle'
          ? `M${x} ${y - r}L${x + r} ${y + r * 0.8}H${x - r}Z`
          : shape === 'diamond'
            ? `M${x} ${y - r * 1.1}L${x + r * 0.85} ${y}L${x} ${y + r * 1.1}L${x - r * 0.85} ${y}Z`
            : starPath(x, y + r * 0.08, r * 1.12)
  const id = `half-${shape}-${x}-${y}`.replace(/\./g, '_')
  return (
    <g>
      {fill === 1 && (
        <clipPath id={id}>
          <rect x={x - r * 1.3} y={y} width={r * 2.6} height={r * 1.3} />
        </clipPath>
      )}
      {fill > 0 && <path d={path} fill="currentColor" clipPath={fill === 1 ? `url(#${id})` : undefined} />}
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </g>
  )
}

const SPOTS: Record<number, [number, number][]> = {
  1: [[30, 30]],
  2: [
    [18, 30],
    [42, 30],
  ],
  3: [
    [30, 18],
    [18, 41],
    [42, 41],
  ],
}

export function TileFace({ tile }: { tile: Tile }) {
  return (
    <svg className="ss-tile-face" viewBox="0 0 60 60" aria-hidden="true">
      {SPOTS[tile.count].map(([x, y]) => (
        <Mark key={`${x}-${y}`} shape={tile.shape} fill={tile.fill} x={x} y={y} r={9} />
      ))}
    </svg>
  )
}

/* ---------- Scales ---------- */

const ITEM: Record<Weight, ReactNode> = {
  pebble: <ellipse cx="12" cy="15.5" rx="6.5" ry="5" fill="#a9bcc4" />,
  shell: (
    <>
      <path d="M12 21 2.8 12.5a9.4 9.4 0 0 1 18.4 0Z" fill="#f0b9a0" />
      <path d="M12 20.500V4.800M12 20.500 6.200 6.800M12 20.500 17.800 6.800" stroke="#8a4a36" strokeWidth="1.2" fill="none" />
    </>
  ),
  fish: (
    <>
      <path d="M2 13c3.500-6 10.500-6.500 14.500-1.200L22 7.500v11l-5.500-4.300C12.500 19.500 5.500 19 2 13Z" fill="#7cc8e0" />
      <circle cx="6.800" cy="12" r="1.200" fill="#0a1d24" />
    </>
  ),
  anchor: <path d="M12 7.500V21M12 21c-4.500 0-7.500-2.700-8-6.500M12 21c4.500 0 7.500-2.700 8-6.500M8 11h8M12 7.500a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600Z" fill="none" stroke="#f5d79c" strokeWidth="2.200" strokeLinecap="round" />,
}

function Item({ w }: { w: Weight }) {
  return (
    <svg className="ss-item" viewBox="0 0 24 24" aria-hidden="true">
      {ITEM[w]}
    </svg>
  )
}

function Pan({ load }: { load: Balance['left'] }) {
  return (
    <span className="ss-pan">
      <span className="ss-load">{WEIGHTS.flatMap((w) => Array.from({ length: load[w] ?? 0 }, (_, i) => <Item key={`${w}${i}`} w={w} />))}</span>
    </span>
  )
}

/* ---------- The six ---------- */

export function Art({ puzzle: p, solved }: { puzzle: Puzzle; solved: boolean }) {
  const t = useT()
  const say = useSiegeText()

  if (p.kind === 'seats') {
    const row: (Person | null)[] = solved ? seated(p.people, p.clues) : p.people.map(() => null)
    return (
      <div className="ss-art">
        <ol className="ss-bench" aria-label={t('siege.bench')}>
          {row.map((who, i) => (
            <li key={i} className="ss-seat" data-asked={i === p.seat || undefined}>
              <span className="visually-hidden">
                {t('siege.seat', { n: i + 1, who: who ?? (i === p.seat ? t('siege.asked') : t('siege.unknown')) })}
              </span>
              <span className="ss-sitter" aria-hidden="true" translate="no">
                {who ?? (i === p.seat ? '?' : '')}
              </span>
              <span className="ss-seat-n" aria-hidden="true">
                {i + 1}
              </span>
            </li>
          ))}
        </ol>
        <p className="ss-names" translate="no">
          {p.people.join(', ')}
        </p>
        <ul className="ss-clues">
          {p.clues.map((c, i) => (
            <li key={i}>{say.clue(c)}</li>
          ))}
        </ul>
      </div>
    )
  }

  if (p.kind === 'suspects') {
    const right = p.choices[p.answer]
    return (
      <ul className="ss-art ss-suspects">
        {p.said.map(({ who, said }) => {
          const honest = right.t === 'person' && saidTrue(said, right.v)
          return (
            <li key={who}>
              <span className="ss-who" translate="no">
                {who}
              </span>
              <span className="ss-quote">{say.said(who, said)}</span>
              {solved && (
                <span className="ss-verdict" data-true={honest || undefined}>
                  {honest ? <Check size={16} strokeWidth={2} aria-hidden="true" /> : <X size={16} strokeWidth={2} aria-hidden="true" />}
                  {t(honest ? 'siege.truth' : 'siege.lie')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    )
  }

  if (p.kind === 'scales')
    return (
      <div className="ss-art">
        <ul className="ss-scales">
          {p.balances.map((b, i) => (
            <li key={i} className="ss-scale">
              <span className="visually-hidden">{say.balance(b)}</span>
              <span className="ss-pans" aria-hidden="true">
                <Pan load={b.left} />
                <Pan load={b.right} />
              </span>
              <svg className="ss-beam" viewBox="0 0 24 14" aria-hidden="true">
                <path d="M12 0 22 14H2Z" />
              </svg>
            </li>
          ))}
        </ul>
        <ul className="ss-key-items">
          {WEIGHTS.filter((w) => p.weights[w]).map((w) => (
            <li key={w}>
              <Item w={w} />
              {sentence(t(`siege.weight.${w}`))}
              {solved && <strong> {p.weights[w]}</strong>}
            </li>
          ))}
        </ul>
      </div>
    )

  if (p.kind === 'lock')
    return (
      <ul className="ss-art ss-tries">
        {p.guesses.map((g, i) => (
          <li key={i}>
            <span className="visually-hidden">{t('siege.code', { code: g.code.join(' ') })}: </span>
            <span className="ss-code" aria-hidden="true">
              {g.code.map((n, k) => (
                <span key={k}>{n}</span>
              ))}
            </span>
            <span className="ss-rate">
              {g.placed > 0 && <span>{t('siege.placed', { n: g.placed })}</span>}
              {g.moved > 0 && <span>{t('siege.moved', { n: g.moved })}</span>}
              {g.placed + g.moved === 0 && <span>{t('siege.noneRight')}</span>}
            </span>
          </li>
        ))}
      </ul>
    )

  if (p.kind === 'must')
    return (
      <div className="ss-art">
        <ul className="ss-clues">
          <li className="ss-fact">{sentence(say.fact(p.fact))}</li>
          {p.rules.map((r, i) => (
            <li key={i}>{t('siege.rule', { a: say.fact(r.if), b: say.fact(r.then) })}</li>
          ))}
        </ul>
        {solved && <p className="ss-why">{sentence(p.chain.map((f, i) => (i ? t('siege.so', { b: say.fact(f) }) : say.fact(f))).join(', '))}</p>}
      </div>
    )

  const right = p.choices[p.answer]
  return (
    <ul className="ss-art ss-grid" aria-label={t('siege.grid')}>
      {[...p.tiles, solved && right.t === 'tile' ? right.v : null].map((x, i) => (
        <li key={i} className="ss-tile" data-gap={i === 8 || undefined}>
          <span className="visually-hidden">{x ? say.tile(x) : t('siege.gap')}</span>
          {x ? <TileFace tile={x} /> : <span aria-hidden="true">?</span>}
        </li>
      ))}
    </ul>
  )
}
