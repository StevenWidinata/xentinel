import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useT } from '../../i18n'
import { COLS, ROWS, reaches, rivalOf, type Move, type Position, type Rank, type Side } from './board'
import './FloeGambit.css'

/*
  The board: 7 floes across and 4 down on open water, your home row on the left whichever
  side you are. Each penguin wears its moves as dots around it: how far, and which way.
  The hopper's are rings, since it jumps over what is between.
  Tapping any penguin, a rival's too, lights the floes it could go to.
*/

/* ---------- Penguins ---------- */

const EIGHTH = Math.PI / 4
/** Where the dots sit: angles, and how many in a line outward */
const DOTS: Record<Rank, { angles: number[]; n: number }> = {
  leader: { angles: Array.from({ length: 8 }, (_, i) => i * EIGHTH), n: 1 },
  glider: { angles: [0, 2, 4, 6].map((i) => i * EIGHTH), n: 2 },
  skater: { angles: [1, 3, 5, 7].map((i) => i * EIGHTH), n: 2 },
  hopper: { angles: [0, 1, 2, 3].flatMap((q) => [Math.atan2(1, 2), Math.atan2(2, 1)].map((a) => a + (q * Math.PI) / 2)), n: 1 },
}

export function Token({ rank, mine }: { rank: Rank; mine: boolean }) {
  const { angles, n } = DOTS[rank]
  return (
    <svg className="fg-token" data-mine={mine || undefined} viewBox="-50 -50 100 100" aria-hidden="true">
      <circle className="fg-disc" r="47" />
      {angles.flatMap((a) =>
        Array.from({ length: n }, (_, i) => {
          const r = n === 1 ? 38 : 31 + i * 10
          return <circle key={`${a}.${i}`} className="fg-dot" data-jump={rank === 'hopper' || undefined} cx={Math.cos(a) * r} cy={Math.sin(a) * r} r={n === 1 ? 4.6 : 4} />
        }),
      )}
      {/* The head from the front; the leader wears a crest */}
      {rank === 'leader' && <path className="fg-crest" d="M-13 -15 -17 -27 -7 -21 0 -30 7 -21 17 -27 13 -15Z" />}
      <path className="fg-head" d="M0-20C-13-20-19-9-19 3-19 15-11 22 0 22S19 15 19 3C19-9 13-20 0-20Z" />
      <circle className="fg-cheek" cx="-7" cy="-2" r="7.5" />
      <circle className="fg-cheek" cx="7" cy="-2" r="7.5" />
      <circle className="fg-eye" cx="-6" cy="-1" r="2.8" />
      <circle className="fg-eye" cx="6" cy="-1" r="2.8" />
      <path className="fg-beak" d="M-5 6q5-3 10 0-5 7-10 0Z" />
    </svg>
  )
}

/* ---------- Floes ---------- */

const leaderOf = (p: Position, side: Side) => Math.max(0, p.findIndex((x) => x?.side === side && x.rank === 'leader'))

interface FloesProps {
  board: Position
  /** Whose home is on the left */
  me: Side
  /** Whose penguins the left ones are, when somebody only watches */
  owner?: string
  /** The rival's name, for the labels */
  rival: string
  last: Move | null
  /** This player may move now */
  live: boolean
  onMove: (m: Move) => void
}

export function Floes({ board, me, owner, rival, last, live, onMove }: FloesProps) {
  const t = useT()
  const grid = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [focus, setFocus] = useState(() => leaderOf(board, me))
  // Columns run away from your own home; the other side sees the board turned round
  const cellAt = (x: number, y: number) => (me === 0 ? x * COLS + y : (ROWS - 1 - x) * COLS + (COLS - 1 - y))
  // The moment the move is earned, the keys go to the board, on your own leader
  useEffect(() => {
    if (!live) return
    grid.current?.querySelector<HTMLElement>(`[data-floe="${leaderOf(board, me)}"]`)?.focus({ preventScroll: true })
    // only as it is earned
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live])
  const placeOf = (i: number) => {
    const k = me === 0 ? i : ROWS * COLS - 1 - i
    return [Math.floor(k / COLS), k % COLS] as const
  }

  // A penguin that moved or was taken is no longer the one picked
  const chosen = picked !== null && board[picked] ? picked : null
  const to = chosen === null ? [] : reaches(board, chosen)
  const mine = chosen !== null && board[chosen]!.side === me

  const press = (i: number) => {
    if (live && mine && to.includes(i)) {
      setPicked(null)
      onMove({ from: chosen!, to: i })
    } else setPicked(board[i] && i !== chosen ? i : null)
  }
  const onKey = (e: KeyboardEvent, x: number, y: number) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
    if (e.key === 'Escape' && chosen !== null) setPicked(null)
    if (!d) return
    e.preventDefault()
    const next = cellAt(Math.max(0, Math.min(ROWS - 1, x + d[0])), Math.max(0, Math.min(COLS - 1, y + d[1])))
    setFocus(next)
    grid.current?.querySelector<HTMLElement>(`[data-floe="${next}"]`)?.focus()
  }

  const nameOf = (i: number) => {
    const x = board[i]
    if (!x) return t('gambit.empty')
    const rank = t(`gambit.rank.${x.rank}`)
    return x.side === me && !owner ? t('gambit.yours', { rank }) : t('gambit.theirs', { rank, name: x.side === me ? owner! : rival })
  }

  return (
    <div className="fg-field">
      <div className="fg-water" data-live={live || undefined}>
        <div className="fg-floes" ref={grid} role="group" aria-label={t('gambit.board')}>
          {Array.from({ length: ROWS * COLS }, (_, k) => {
            const [x, y] = [k % ROWS, Math.floor(k / ROWS)]
            const i = cellAt(x, y)
            const hit = to.includes(i)
            return (
              <button
                key={i}
                type="button"
                className="fg-floe"
                data-floe={i}
                data-home={x === ROWS - 1 ? 'theirs' : x === 0 ? 'mine' : undefined}
                data-picked={i === chosen || undefined}
                data-to={hit ? (board[i] ? 'take' : 'go') : undefined}
                data-last={(last && (last.from === i || last.to === i)) || undefined}
                tabIndex={i === focus ? 0 : -1}
                aria-pressed={board[i] ? i === chosen : undefined}
                aria-label={t(hit ? 'gambit.floeTo' : 'gambit.floe', { x: x + 1, y: y + 1, what: nameOf(i) })}
                onFocus={() => setFocus(i)}
                onKeyDown={(e) => onKey(e, x, y)}
                onClick={() => press(i)}
              />
            )
          })}
          {([me, rivalOf(me)] as const).flatMap((side) =>
            (['leader', 'glider', 'skater', 'hopper'] as const).map((rank) => {
              const i = board.findIndex((p) => p?.side === side && p.rank === rank)
              if (i < 0) return null
              const [x, y] = placeOf(i)
              return (
                <span key={`${side}${rank}`} className="fg-piece" data-picked={i === chosen || undefined} style={{ '--x': x, '--y': y } as CSSProperties}>
                  <Token rank={rank} mine={side === me} />
                </span>
              )
            }),
          )}
        </div>
      </div>
      <p className="fg-caption">{chosen === null ? t(live ? 'gambit.pickOne' : 'gambit.tapHint') : t(`gambit.moves.${board[chosen]!.rank}`)}</p>
    </div>
  )
}

/* ---------- The two sides ---------- */

/** Both players and what they are doing, on their own side of the board */
export function Sides({ left, right }: { left: { name: string; says: string; on?: boolean }; right: { name: string; says: string; on?: boolean } }) {
  return (
    <div className="fg-sides">
      {[left, right].map((s, i) => (
        <p key={i} className="fg-side" data-on={s.on || undefined}>
          <span className="fg-swatch" data-mine={i === 0 || undefined} aria-hidden="true" />
          <strong>{s.name}</strong>
          <span>{s.says}</span>
        </p>
      ))}
    </div>
  )
}
