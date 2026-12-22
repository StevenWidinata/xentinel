import type { CSSProperties } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import { Pip } from '../../components/Pip'
import { useT } from '../../i18n'
import type { Lit } from './hooks'
import { DIRS, isOpen, route, step, type Dir, type Maze, type Walk } from './logic'
import './GhostMaze.css'

/*
  The Ghost Maze board: dark water ruled into faint squares, with Pip on it. Every square he
  has stood on turns to ice, joined to the next where he crossed. A wall he bumps flares and
  fades. At the reveal every wall shows, the ones he hit still flared, with the shortest way
  out drawn from the start.

  Drawn in units of 100 a square. The squares beside Pip take taps; the four arrow buttons
  under the board do the same for keyboards and screen readers, so the drawing itself is
  one picture with its state in words.
*/

const U = 100
const at = (size: number, cell: number) => ({ x: (cell % size) * U, y: Math.floor(cell / size) * U })
const mid = (size: number, cell: number) => {
  const p = at(size, cell)
  return `${p.x + U / 2} ${p.y + U / 2}`
}

/** The line along one side of a square */
function side(size: number, cell: number, dir: Dir): string {
  const { x, y } = at(size, cell)
  if (dir === 'N') return `M${x} ${y}h${U}`
  if (dir === 'S') return `M${x} ${y + U}h${U}`
  if (dir === 'W') return `M${x} ${y}v${U}`
  return `M${x + U} ${y}v${U}`
}

/** Every wall inside the grid, each once */
const walls = (maze: Maze) =>
  maze.open.flatMap((_, cell) => (['E', 'S'] as const).filter((d) => step(maze.size, cell, d) >= 0 && !isOpen(maze, cell, d)).map((d) => side(maze.size, cell, d))).join('')

export function MazeSea({ maze, walked, lit, revealed, hidden, onMove }: { maze: Maze; walked: Walk; lit: Lit[]; revealed?: boolean; hidden?: boolean; onMove?: (dir: Dir) => void }) {
  const t = useT()
  const { size } = maze
  const all = size * U
  const place = (cell: number) => t('maze.square', { r: Math.floor(cell / size) + 1, c: (cell % size) + 1 })

  if (hidden)
    return (
      <div className="gm-sea">
        <p className="gm-hidden">{t('maze.hidden')}</p>
      </div>
    )

  const label = t(revealed ? 'maze.boardShown' : 'maze.board', { size, at: place(walked.at), exit: place(maze.exit) })
  const trail = walked.trail
  const exit = at(size, maze.exit)
  const pip = at(size, walked.at)
  const bump = lit.at(-1)

  return (
    <div className="gm-sea">
      <div className="gm-grid" style={{ '--size': size } as CSSProperties}>
        <svg viewBox={`-6 -6 ${all + 12} ${all + 12}`} role="img" aria-label={label} data-maze>
          {maze.open.map((_, c) => {
            const p = at(size, c)
            return <rect key={c} className="gm-square" x={p.x + 4} y={p.y + 4} width={U - 8} height={U - 8} rx="10" />
          })}

          {/* The trail: a tile for every square stood on, bridged where Pip crossed */}
          <path className="gm-trail-way" d={`M${trail.map((c) => mid(size, c)).join('L')}`} />
          {[...new Set(trail)].map((c) => {
            const p = at(size, c)
            return <rect key={c} className="gm-trail" data-cell={c} x={p.x + 10} y={p.y + 10} width={U - 20} height={U - 20} rx="12" />
          })}

          <circle className="gm-start" cx={at(size, maze.start).x + U / 2} cy={at(size, maze.start).y + U / 2} r="16" />

          {/* The way out: a flag on a ringed square */}
          <g transform={`translate(${exit.x} ${exit.y})`}>
            <rect className="gm-exit" data-exit={maze.exit} x="9" y="9" width="82" height="82" rx="12" />
            <path className="gm-flag-pole" d="M36 78V22" />
            <path className="gm-flag" d="M38 23 74 36 38 50Z" />
          </g>

          <rect className="gm-edge" x="0" y="0" width={all} height={all} rx="10" />

          {revealed && (
            <>
              <path className="gm-route-under" d={`M${route(maze, maze.start, maze.exit).map((c) => mid(size, c)).join('L')}`} />
              <path className="gm-route" d={`M${route(maze, maze.start, maze.exit).map((c) => mid(size, c)).join('L')}`} />
              <path className="gm-wall" d={walls(maze)} />
              <path className="gm-hit" d={walked.hits.map((h) => side(size, h.cell, h.dir)).join('')} />
            </>
          )}
          {!revealed && lit.map((w) => <path key={w.id} className="gm-lit" data-wall={`${w.cell}${w.dir}`} d={side(size, w.cell, w.dir)} />)}

          {/* The squares beside Pip take taps */}
          {onMove &&
            DIRS.map((d) => {
              const c = step(size, walked.at, d)
              if (c < 0) return null
              const p = at(size, c)
              return <rect key={d} className="gm-tap" data-go={d} x={p.x} y={p.y} width={U} height={U} rx="10" onClick={() => onMove(d)} />
            })}
        </svg>
        <div className="gm-pip" aria-hidden="true" data-at={walked.at} style={{ transform: `translate(${pip.x}%, ${pip.y}%)` }}>
          <div key={bump?.id ?? 0} className="gm-pip-body" data-bump={bump?.dir}>
            <Pip />
          </div>
        </div>
      </div>
      {revealed && (
        <ul className="gm-key">
          <li>
            <span className="gm-key-line" data-line="route" />
            {t('maze.key.route')}
          </li>
          {walked.hits.length > 0 && (
            <li>
              <span className="gm-key-line" data-line="hit" />
              {t('maze.key.hit')}
            </li>
          )}
          <li>
            <span className="gm-key-line" data-line="wall" />
            {t('maze.key.wall')}
          </li>
        </ul>
      )}
    </div>
  )
}

const ARROWS = { N: ArrowUp, W: ArrowLeft, S: ArrowDown, E: ArrowRight }

/** Four arrow buttons, laid out like the arrow keys */
export function MovePad({ onMove }: { onMove: (dir: Dir) => void }) {
  const t = useT()
  return (
    <div className="gm-pad" role="group" aria-label={t('maze.pad')}>
      {(['N', 'W', 'S', 'E'] as const).map((d) => {
        const Icon = ARROWS[d]
        return (
          <button key={d} type="button" className="gm-pad-btn" data-dir={d} aria-label={t(`maze.go.${d}`)} onClick={() => onMove(d)}>
            <Icon size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
