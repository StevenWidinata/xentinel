import { useCallback, type CSSProperties, type ReactNode } from 'react'
import { useT, type TKey } from '../../i18n'
import { useSettings } from '../../store/settings'
import { NetView, SymbolIcon } from '../fold-lines/Board'
import { DIRS, type Line, type Text, type Token } from './tools'

/*
  Everything a Buzz Rush question can show: numbers, sums, symbols, words, arrows,
  small grids, clock faces and cube nets. Each draws in the current ink, so the same
  token reads on the ice sheet and on a dark answer button alike, and each has a
  label a screen reader can say.
*/

type T = ReturnType<typeof useT>

/** A line of the game's words, with its blanks filled; a blank can itself be a word */
export function sayText(t: T, text: Text) {
  const vars: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(text.vars ?? {})) vars[k] = typeof v === 'object' ? t(`buzz.word.${v.word}` as TKey) : v
  return t(text.key as TKey, vars)
}

const capital = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1)

function useNumber() {
  const language = useSettings((s) => s.language)
  return useCallback((v: number) => new Intl.NumberFormat(language === 'id' ? 'id-ID' : 'en-GB', { useGrouping: false, maximumFractionDigits: 3 }).format(v), [language])
}

/* ---------- Labels ---------- */

/** Where a clock hand points, as a reader says it: at 3, or between 3 and 4 */
function handAt(t: T, twelfths: number) {
  const at = ((twelfths % 12) + 12) % 12
  const n = (k: number) => (k % 12 === 0 ? 12 : k % 12)
  return Number.isInteger(at) ? t('buzz.label.at', { n: n(at) }) : t('buzz.label.between', { a: n(Math.floor(at)), b: n(Math.floor(at) + 1) })
}

/** The hands as drawn: in a mirror they sit flipped side to side */
const hands = (h: number, m: number, mirror?: boolean) => {
  const hour = (h % 12) + m / 60
  const minute = m / 5
  return mirror ? { hour: 12 - hour, minute: 12 - minute } : { hour, minute }
}

export function useTokenLabel() {
  const t = useT()
  const fmt = useNumber()
  const label = (tk: Token): string => {
    switch (tk.t) {
      case 'num':
        return fmt(tk.v)
      case 'frac':
        return `${tk.n}/${tk.d}`
      case 'txt':
        return tk.v
      case 'sym':
        return tk.c ? t('buzz.label.colourSym', { c: t(`buzz.word.colour.${tk.c}` as TKey), s: t(`fold.symbol.${tk.v}`) }) : t(`fold.symbol.${tk.v}`)
      case 'word':
        return t(`buzz.word.${tk.v}` as TKey)
      case 'say':
        return sayText(t, tk.v)
      case 'arrow': {
        const dir = t(`buzz.word.dir.${tk.v}` as TKey)
        return tk.n ? t('buzz.label.arrowN', { dir, n: tk.n }) : dir
      }
      case 'grid': {
        const at = (c: number) => t('buzz.label.cell', { r: Math.floor(c / tk.n) + 1, c: (c % tk.n) + 1 })
        const parts = [tk.on.length ? t('buzz.label.lit', { cells: tk.on.map(at).join(', ') }) : '']
        if (tk.dot !== undefined) parts.push(t('buzz.label.dot', { at: at(tk.dot) }))
        return [t('buzz.label.grid', { n: tk.n }), ...parts.filter(Boolean)].join('. ')
      }
      case 'clock': {
        const { hour, minute } = hands(tk.h, tk.m, tk.mirror)
        return t(tk.mirror ? 'buzz.label.mirrorClock' : 'buzz.label.clock', { h: handAt(t, hour), m: handAt(t, minute) })
      }
      case 'net':
        return t('buzz.label.net')
      case 'row':
        return tk.items.map(label).join(', ')
      case 'gap':
        return t('buzz.label.gap')
    }
  }
  return label
}

/* ---------- Drawings ---------- */

function GridView({ n, on, dot }: { n: number; on: number[]; dot?: number }) {
  const size = 24
  return (
    <svg className="br-grid" viewBox={`-2 -2 ${n * size + 4} ${n * size + 4}`} style={{ '--n': n } as CSSProperties} aria-hidden="true">
      {Array.from({ length: n * n }, (_, c) => (
        <rect key={c} x={(c % n) * size + 2} y={Math.floor(c / n) * size + 2} width={size - 4} height={size - 4} rx="3" data-on={on.includes(c) || undefined} />
      ))}
      {dot !== undefined && <circle cx={(dot % n) * size + size / 2} cy={Math.floor(dot / n) * size + size / 2} r={size * 0.28} className="br-grid-dot" />}
    </svg>
  )
}

function ClockView({ h, m, mirror }: { h: number; m: number; mirror?: boolean }) {
  const hourDeg = ((h % 12) + m / 60) * 30
  const minDeg = m * 6
  return (
    <svg className="br-clock" viewBox="-52 -52 104 104" data-mirror={mirror || undefined} aria-hidden="true">
      <circle r="48" className="br-clock-face" />
      <g transform={mirror ? 'scale(-1 1)' : undefined}>
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} y1={i === 0 ? -46 : -44} y2={i % 3 === 0 ? -36 : -40} transform={`rotate(${i * 30})`} className="br-clock-tick" data-main={i % 3 === 0 || undefined} />
        ))}
        <line y1="6" y2="-24" transform={`rotate(${hourDeg})`} className="br-clock-hour" />
        <line y1="8" y2="-38" transform={`rotate(${minDeg})`} className="br-clock-min" />
        <circle r="3.5" className="br-clock-pin" />
      </g>
    </svg>
  )
}

function ArrowView({ dir }: { dir: (typeof DIRS)[number] }) {
  return (
    <svg className="br-arrow" viewBox="-12 -12 24 24" aria-hidden="true">
      <g transform={`rotate(${DIRS.indexOf(dir) * 45})`}>
        <path d="M0 9V-7M-6 -1 0 -8 6 -1" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

/** One token as it is drawn; the caller gives the label */
export function TokenView({ tk, first }: { tk: Token; first?: boolean }) {
  const t = useT()
  const fmt = useNumber()
  let body: ReactNode
  switch (tk.t) {
    case 'num':
      body = fmt(tk.v)
      break
    case 'frac':
      body = (
        <span className="br-frac-stack">
          <span>{tk.n}</span>
          <span>{tk.d}</span>
        </span>
      )
      break
    case 'txt':
      body = tk.v
      break
    case 'sym':
      return (
        <span className="br-tk br-sym" data-c={tk.c}>
          <SymbolIcon s={tk.v} size={40} />
        </span>
      )
    case 'word': {
      const w = t(`buzz.word.${tk.v}` as TKey)
      body = first ? capital(w) : w
      break
    }
    case 'say':
      body = sayText(t, tk.v)
      break
    case 'arrow':
      return (
        <span className="br-tk br-arrow-wrap">
          <ArrowView dir={tk.v} />
          {tk.n && <span className="br-arrow-n">{tk.n}</span>}
        </span>
      )
    case 'grid':
      return (
        <span className="br-tk">
          <GridView n={tk.n} on={tk.on} dot={tk.dot} />
        </span>
      )
    case 'clock':
      return (
        <span className="br-tk">
          <ClockView h={tk.h} m={tk.m} mirror={tk.mirror} />
        </span>
      )
    case 'net':
      return (
        <span className="br-tk br-net">
          <NetView cells={tk.cells} symbols={tk.symbols} />
        </span>
      )
    case 'row':
      return (
        <span className="br-tk br-row">
          {tk.items.map((it, i) => (
            <TokenView key={i} tk={it} />
          ))}
        </span>
      )
    case 'gap':
      return <span className="br-tk br-gap">?</span>
  }
  return <span className={`br-tk br-${tk.t}`}>{body}</span>
}

/**
 * Lines of tokens, one under another; lines of the same length line up in columns.
 * Each line is read as one picture, apart from a cube net, which says itself square by square
 */
export function Lines({ lines, fill }: { lines: Line[]; fill?: Token }) {
  const tokenLabel = useTokenLabel()
  const table = lines.length > 1 && lines.every((l) => l.length === lines[0].length && l.length > 1)
  return (
    <div className="br-lines" data-table={table || undefined} style={table ? ({ '--cols': lines[0].length } as CSSProperties) : undefined}>
      {lines.map((line, i) => {
        // At the reveal the answer takes the box, marked
        const l = fill ? line.map((tk) => (tk.t === 'gap' ? fill : tk)) : line
        const net = l.some((tk) => tk.t === 'net')
        return (
          <div key={i} className="br-line" role={net ? undefined : 'img'} aria-label={net ? undefined : l.map(tokenLabel).join(' ')}>
            {l.map((tk, j) =>
              fill && line[j].t === 'gap' ? (
                <span key={j} className="br-filled">
                  <TokenView tk={tk} first={j === 0} />
                </span>
              ) : (
                <TokenView key={j} tk={tk} first={j === 0} />
              ),
            )}
          </div>
        )
      })}
    </div>
  )
}
