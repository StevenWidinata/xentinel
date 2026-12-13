import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useT } from '../../i18n'
import type { Cell, Question, Symbol, View } from './logic'
import './FoldLines.css'

/*
  The Fold Lines board: the question waits on the hazy sky, and the net lies on the
  water below like a sheet of ice cut into squares, a symbol on each. When it folds
  away, the water keeps only what the question is about (at Shallow the net stays). At
  the reveal the net comes back with the faces that answer it marked, and folds up into
  its cube on the water, so you can see how it goes together and turn it to check.
*/

/* ---------- Symbols: each looks the same however it is turned ---------- */

const SHAPES: Record<Symbol, ReactNode> = {
  circle: <circle cx="50" cy="50" r="28" />,
  ring: <circle cx="50" cy="50" r="26" fill="none" strokeWidth="11" />,
  square: <rect x="25" y="25" width="50" height="50" />,
  diamond: <path d="M50 15 85 50 50 85 15 50Z" />,
  plus: <path d="M50 18v64M18 50h64" fill="none" strokeWidth="13" />,
  cross: <path d="M25 25l50 50M75 25 25 75" fill="none" strokeWidth="13" />,
  target: (
    <>
      <circle cx="50" cy="50" r="28" fill="none" strokeWidth="8" />
      <circle cx="50" cy="50" r="10" />
    </>
  ),
  star: <path d="M50 12 60 40 88 50 60 60 50 88 40 60 12 50 40 40Z" />,
}

/** A symbol drawn in a 100 × 100 box, in the current ink */
export function SymbolMark({ s }: { s: Symbol }) {
  return (
    <g className="fl-mark" data-s={s} fill="currentColor" stroke="currentColor" strokeWidth="0">
      {SHAPES[s]}
    </g>
  )
}

/** A symbol on its own, as an inline picture */
export function SymbolIcon({ s, size = 28 }: { s: Symbol; size?: number }) {
  return (
    <svg className="fl-icon" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <SymbolMark s={s} />
    </svg>
  )
}

/* ---------- The net ---------- */

export type Marks = Partial<Record<Symbol, 'ask' | 'answer'>>

const CELL = 100

/** Row by row, which symbol sits in which column: enough to picture the net without seeing it */
function useNetLabel() {
  const t = useT()
  return (cells: readonly Cell[], symbols: readonly Symbol[]) => {
    const rows = [...new Set(cells.map((c) => c[1]))].sort((a, b) => a - b)
    const parts = rows.map((y) =>
      t('fold.netRow', {
        r: y + 1,
        list: cells
          .map((c, i) => [c, symbols[i]] as const)
          .filter(([c]) => c[1] === y)
          .sort((a, b) => a[0][0] - b[0][0])
          .map(([c, s]) => t('fold.inColumn', { s: t(`fold.symbol.${s}`), c: c[0] + 1 }))
          .join(', '),
      }),
    )
    return t('fold.netLabel', { rows: parts.join('. ') })
  }
}

export function NetView({ cells, symbols, marks }: { cells: readonly Cell[]; symbols: readonly Symbol[]; marks?: Marks }) {
  const label = useNetLabel()
  const w = Math.max(...cells.map((c) => c[0])) + 1
  const h = Math.max(...cells.map((c) => c[1])) + 1
  return (
    <svg className="fl-net" viewBox={`-4 -4 ${w * CELL + 8} ${h * CELL + 8}`} style={{ '--w': w, '--h': h } as CSSProperties} role="img" aria-label={label(cells, symbols)}>
      {cells.map(([x, y], i) => (
        <g key={i} className="fl-square" data-mark={marks?.[symbols[i]]} transform={`translate(${x * CELL} ${y * CELL})`}>
          <rect className="fl-square-face" x="0" y="0" width={CELL} height={CELL} />
          <g transform="translate(18 18) scale(0.64)">
            <SymbolMark s={symbols[i]} />
          </g>
        </g>
      ))}
    </svg>
  )
}

/* ---------- The reveal: the net folds up into its cube ---------- */

type Dir = 'e' | 'w' | 'n' | 's'
interface Hinge {
  i: number
  dir: Dir
  kids: Hinge[]
}

/**
 * The net as hinges, the way fold() rolls it: the first square stays flat, facing you,
 * and every other square hangs off the one it was reached from, by the edge they share
 */
function hingesOf(cells: readonly Cell[]): Hinge {
  const at = new Map(cells.map((c, i) => [c.join(':'), i]))
  const root: Hinge = { i: 0, dir: 'e', kids: [] }
  const seen = new Set([0])
  const queue = [root]
  while (queue.length) {
    const h = queue.shift()!
    const [x, y] = cells[h.i]
    for (const [dx, dy, dir] of [
      [1, 0, 'e'],
      [-1, 0, 'w'],
      [0, -1, 'n'],
      [0, 1, 's'],
    ] as const) {
      const j = at.get(`${x + dx}:${y + dy}`)
      if (j === undefined || seen.has(j)) continue
      seen.add(j)
      const kid: Hinge = { i: j, dir, kids: [] }
      h.kids.push(kid)
      queue.push(kid)
    }
  }
  return root
}

/** Where a square sits against the one it hangs off, and the quarter turn that folds it away from you */
const HINGE: Record<Dir, { left: string; top: string; origin: string; fold: string }> = {
  e: { left: '100%', top: '0', origin: 'left center', fold: 'rotateY(90deg)' },
  w: { left: '-100%', top: '0', origin: 'right center', fold: 'rotateY(-90deg)' },
  n: { left: '0', top: '-100%', origin: 'center bottom', fold: 'rotateX(90deg)' },
  s: { left: '0', top: '100%', origin: 'center top', fold: 'rotateX(-90deg)' },
}

function Face({ h, symbols, marks, root }: { h: Hinge; symbols: readonly Symbol[]; marks?: Marks; root?: boolean }) {
  const hinge = HINGE[h.dir]
  return (
    <div
      className="fl-face3d"
      data-mark={marks?.[symbols[h.i]]}
      style={root ? undefined : ({ left: hinge.left, top: hinge.top, transformOrigin: hinge.origin, '--fold': hinge.fold } as CSSProperties)}
      data-root={root || undefined}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <g transform="translate(18 18) scale(0.64)">
          <SymbolMark s={symbols[h.i]} />
        </g>
      </svg>
      {h.kids.map((k) => (
        <Face key={k.i} h={k} symbols={symbols} marks={marks} />
      ))}
    </div>
  )
}

/**
 * The marked net, flat at first; a moment later it folds up into its cube and tips so
 * three faces show. Turn spins it a quarter turn, Tip rolls it forward, and Unfold lays
 * it flat again. With less motion asked for, every move happens at once
 */
export function FoldUp({ cells, symbols, marks }: { cells: readonly Cell[]; symbols: readonly Symbol[]; marks?: Marks }) {
  const t = useT()
  const label = useNetLabel()
  const root = useMemo(() => hingesOf(cells), [cells])
  const [folded, setFolded] = useState(false)
  const [yaw, setYaw] = useState(0)
  const [pitch, setPitch] = useState(0)
  useEffect(() => {
    const id = window.setTimeout(() => setFolded(true), 600)
    return () => window.clearTimeout(id)
  }, [])
  const w = Math.max(...cells.map((c) => c[0])) + 1
  const h = Math.max(...cells.map((c) => c[1])) + 1
  const [rx, ry] = cells[0]
  const style = {
    '--w': w,
    '--h': h,
    '--rx': rx,
    '--ry': ry,
    // Folded, the cube's middle moves to the middle of the net's box, then turns
    '--dx': w / 2 - rx - 0.5,
    '--dy': h / 2 - ry - 0.5,
    '--yaw': `${-90 * yaw}deg`,
    '--pitch': `${90 * pitch}deg`,
  } as CSSProperties
  return (
    <div className="fl-foldup">
      <div className="fl-fold" data-folded={folded || undefined} data-turned={yaw + pitch > 0 || undefined} style={style} role="img" aria-label={`${label(cells, symbols)}. ${t(folded ? 'fold.foldedUp' : 'fold.laidFlat')}`}>
        <div className="fl-fold-scene">
          <div className="fl-fold-root">
            <Face h={root} symbols={symbols} marks={marks} root />
          </div>
        </div>
      </div>
      <div className="fl-fold-tools">
        <button
          type="button"
          className="btn fl-fold-btn"
          onClick={() => {
            // Unfolding lays it flat the way it first lay; folding again starts from the first view
            setFolded((f) => !f)
            setYaw(0)
            setPitch(0)
          }}
        >
          {t(folded ? 'fold.unfold' : 'fold.foldUp')}
        </button>
        <button type="button" className="btn fl-fold-btn" disabled={!folded} onClick={() => setYaw((v) => v + 1)}>
          {t('fold.turn')}
        </button>
        <button type="button" className="btn fl-fold-btn" disabled={!folded} onClick={() => setPitch((v) => v + 1)}>
          {t('fold.tip')}
        </button>
      </div>
    </div>
  )
}

/* ---------- A drawn cube: top, front left, front right ---------- */

const R3 = Math.sqrt(3) / 2
/**
 * Each face as where its square's corner goes and where its two edges run, on a cube
 * whose near top corner is at 0, 0 with edges 1 long. Any way the square lands is right:
 * the symbols look the same turned or flipped
 */
const FACES = {
  top: { o: [0, -1], x: [R3, 0.5], y: [-R3, 0.5] },
  left: { o: [-R3, -0.5], x: [R3, 0.5], y: [0, 1] },
  right: { o: [0, 0], x: [R3, -0.5], y: [0, 1] },
} as const

export function CubeView({ view, label, size = 120 }: { view: { top: Symbol | null; left: Symbol; right: Symbol }; label?: string; size?: number }) {
  const s = 60
  return (
    <svg className="fl-cube" viewBox={`${-R3 * s - 4} ${-s - 4} ${2 * R3 * s + 8} ${2 * s + 8}`} width={size} height={(size * (2 * s + 8)) / (2 * R3 * s + 8)} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {(['top', 'left', 'right'] as const).map((side) => {
        const f = FACES[side]
        const m = [f.x[0] * s, f.x[1] * s, f.y[0] * s, f.y[1] * s, f.o[0] * s, f.o[1] * s].map((n) => n / 100)
        const sym = view[side]
        return (
          <g key={side} className="fl-cube-face" data-side={side} transform={`matrix(${m.map((n, i) => (i < 4 ? n : n * 100)).join(' ')})`}>
            <rect x="0" y="0" width="100" height="100" />
            {sym ? (
              <g transform="translate(18 18) scale(0.64)">
                <SymbolMark s={sym} />
              </g>
            ) : (
              <text x="50" y="68" textAnchor="middle" className="fl-cube-q">
                ?
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/* ---------- The sea ---------- */

interface SeaProps {
  /** The question, or the study count, on the sky */
  sky: ReactNode
  skyLabel: string
  children: ReactNode
  phase: 'study' | 'fold' | 'ask' | 'reveal'
}

export function FoldSea({ sky, skyLabel, children, phase }: SeaProps) {
  return (
    <div className="fl-sea" data-phase={phase}>
      <div className="fl-sky">
        <span className="fl-sky-label">{skyLabel}</span>
        <span className="fl-sky-text">{sky}</span>
      </div>
      <div className="fl-sun" aria-hidden="true" />
      <div className="fl-water">{children}</div>
    </div>
  )
}

/** The question in words, for the sky */
export function useAsk() {
  const t = useT()
  const name = (s: Symbol) => t(`fold.symbol.${s}`)
  return (q: Question) => {
    if (q.kind === 'opposite') return t('fold.askOpposite', { s: name(q.of) })
    if (q.kind === 'touch') return t('fold.askTouch', { a: name(q.a), b: name(q.b) })
    if (q.kind === 'top') return t('fold.askTop', { front: name(q.front), right: name(q.right) })
    return t('fold.askCube')
  }
}

/** What the water shows while the question is asked: only what it is about */
export function AskPicture({ q }: { q: Question }) {
  const t = useT()
  if (q.kind === 'opposite' || q.kind === 'touch') {
    const list = q.kind === 'opposite' ? [q.of] : [q.a, q.b]
    return (
      <div className="fl-tiles" aria-hidden="true">
        {list.map((s) => (
          <span key={s} className="fl-tile">
            <SymbolIcon s={s} size={56} />
          </span>
        ))}
      </div>
    )
  }
  if (q.kind === 'top') {
    return <CubeView view={{ top: null, left: q.front, right: q.right }} size={150} label={t('fold.cubeTopAsk', { front: t(`fold.symbol.${q.front}`), right: t(`fold.symbol.${q.right}`) })} />
  }
  return <p className="fl-water-note">{t('fold.pickBelow')}</p>
}

/* ---------- The answers ---------- */

export type Picked = { choice: string; right: boolean } | null

interface ChoicesProps {
  q: Question
  /** Who answers, for the group's name; the choices are shown but not pressable without it */
  label: string
  enabled: boolean
  onPick: (choice: string) => void
  /** At the reveal: the right one is marked, and the one picked, if it was wrong */
  revealed?: boolean
  picked?: string | null
  /** Moves focus to the first answer as it turns true, so keys can answer straight away */
  focus?: boolean
}

export function Choices({ q, label, enabled, onPick, revealed, picked, focus }: ChoicesProps) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  // The play screen puts focus on its heading as a round starts; the answers take it a moment after
  useEffect(() => {
    if (!focus) return
    const id = window.setTimeout(() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [focus])
  const name = (s: Symbol) => t(`fold.symbol.${s}`)
  const answer = String(q.answer)
  const items: { id: string; content: ReactNode; aria: string }[] =
    q.kind === 'cube'
      ? q.choices.map((v: View, i) => ({
          id: String(i),
          aria: t('fold.cubeChoice', { n: i + 1, top: name(v.top), left: name(v.left), right: name(v.right) }),
          content: <CubeView view={v} size={96} />,
        }))
      : q.kind === 'touch'
        ? q.choices.map((c) => ({ id: c, aria: t(`fold.${c}`), content: <span className="fl-choice-word">{t(`fold.${c}`)}</span> }))
        : q.choices.map((s) => ({
            id: s,
            aria: name(s),
            content: (
              <>
                <SymbolIcon s={s} size={30} />
                <span className="fl-choice-word">{name(s)}</span>
              </>
            ),
          }))
  return (
    <div ref={ref} className="fl-choices" data-kind={q.kind} role="group" aria-label={label}>
      {items.map((it) => {
        const state = revealed ? (it.id === answer ? 'right' : it.id === picked ? 'wrong' : undefined) : undefined
        return (
          <button
            key={it.id}
            type="button"
            className="fl-choice"
            data-state={state}
            aria-label={state === 'right' ? t('fold.choiceRight', { c: it.aria }) : state === 'wrong' ? t('fold.choiceWrong', { c: it.aria }) : it.aria}
            aria-disabled={!enabled || undefined}
            onClick={() => enabled && onPick(it.id)}
          >
            {it.content}
          </button>
        )
      })}
    </div>
  )
}

/** Which faces the question is about, for the net that stays up at Shallow */
export function askMarks(q: Question): Marks {
  if (q.kind === 'opposite') return { [q.of]: 'ask' }
  if (q.kind === 'touch') return { [q.a]: 'ask', [q.b]: 'ask' }
  if (q.kind === 'top') return { [q.front]: 'ask', [q.right]: 'ask' }
  return {}
}

/** Which faces the reveal marks on the net: what was asked about, and the answer */
export function marksFor(q: Question): Marks {
  if (q.kind === 'opposite') return { [q.of]: 'ask', [q.answer]: 'answer' }
  if (q.kind === 'touch') return { [q.a]: 'ask', [q.b]: 'ask' }
  if (q.kind === 'top') return { [q.front]: 'ask', [q.right]: 'ask', [q.answer]: 'answer' }
  const v = q.choices[q.answer]
  return { [v.top]: 'answer', [v.left]: 'answer', [v.right]: 'answer' }
}

/** The right answer in words, for the result line */
export function useAnswerText() {
  const t = useT()
  return (q: Question) => {
    if (q.kind === 'touch') return t(`fold.${q.answer}`)
    if (q.kind === 'cube') return t('fold.cubeN', { n: q.answer + 1 })
    return t(`fold.symbol.${q.answer}`)
  }
}

/** Any answer in words: a symbol's name, yes or no, or which cube */
export function useChoiceText() {
  const t = useT()
  return (q: Question, id: string) => {
    if (q.kind === 'touch') return t(`fold.${id as 'yes' | 'no'}`)
    if (q.kind === 'cube') return t('fold.cubeN', { n: Number(id) + 1 })
    return t(`fold.symbol.${id as Symbol}`)
  }
}

/* ---------- A room's reveal: right answers first, quickest first ---------- */

export interface RankRow {
  id: string
  name: string
  choice: string | null
  right: boolean
  points: number
  ms: number | null
}

export function Ranking({ rows, q, me }: { rows: RankRow[]; q: Question; me: string }) {
  const t = useT()
  const text = useChoiceText()
  return (
    <div className="fl-ranking">
      <p className="fl-ranking-title">{t('fold.ranking')}</p>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} className="fl-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
            <span className="fl-rank-n" aria-hidden="true">
              {r.right ? i + 1 : ''}
            </span>
            <span className="fl-rank-name">{r.id === me ? t('fold.youName', { name: r.name }) : r.name}</span>
            <span className="fl-rank-how">
              {r.choice === null
                ? t('fold.rankNone')
                : r.right
                  ? t('fold.rankRight', { s: ((r.ms ?? 0) / 1000).toFixed(1) })
                  : t('fold.rankWrong', { answer: text(q, r.choice) })}
            </span>
            <span className="fl-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
