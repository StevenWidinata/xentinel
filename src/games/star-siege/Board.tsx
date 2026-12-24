import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { useT } from '../../i18n'
import type { Puzzle } from './puzzles'
import { Star, TileFace } from './Art'
import { useSiegeText } from './text'
import './StarSiege.css'

/*
  Around the puzzle's drawing: the four choices, by tap or keys 1 to 4, and the stars after
  each puzzle. A wrong tap costs a star, so the choices ignore taps for a moment after
  they appear: one meant for the last screen never counts here.
*/

const SETTLE_MS = 400

interface ChoicesProps {
  puzzle: Puzzle
  /** What this phone picked */
  picked: number | null
  /** The puzzle is over: the right choice shows */
  solved: boolean
  onPick?: (choice: number) => void
}

export function Choices({ puzzle, picked, solved, onPick }: ChoicesProps) {
  const t = useT()
  const say = useSiegeText()
  const cameAt = useRef(Infinity)
  const pick = (i: number) => {
    if (performance.now() - cameAt.current > SETTLE_MS) onPick?.(i)
  }
  const pickRef = useRef(pick)
  useEffect(() => {
    pickRef.current = pick
  })
  useEffect(() => {
    cameAt.current = performance.now()
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key)) return
      e.preventDefault()
      pickRef.current(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="ss-choices" data-kind={puzzle.kind} role="group" aria-labelledby="ss-ask">
      {puzzle.choices.map((c, i) => {
        const right = i === puzzle.answer
        const mine = i === picked
        // A miss is marked at once; the right choice only when the puzzle is over
        const mark = mine && !right ? 'wrong' : right && (solved || mine) ? 'right' : undefined
        const text = say.choice(c)
        return (
          <button key={i} type="button" className="ss-choice" data-mark={mark} aria-disabled={!onPick || undefined} onClick={() => pick(i)}>
            <span className="ss-key" aria-hidden="true">
              {i + 1}
            </span>
            {c.t === 'tile' ? (
              <TileFace tile={c.v} />
            ) : (
              <span className="ss-choice-text" aria-hidden="true">
                {text}
              </span>
            )}
            <span className="visually-hidden">{solved && right ? t('siege.wasRight', { choice: text }) : mine ? t('siege.wasMine', { choice: text }) : text}</span>
            {mark === 'right' && <Check className="ss-mark" size={18} strokeWidth={2} aria-hidden="true" />}
            {mark === 'wrong' && <X className="ss-mark" size={18} strokeWidth={2} aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}

export interface StandingRow {
  id: string
  name: string
  stars: number
  change: number
  me: boolean
}

/** Everyone's stars after a puzzle, most first, with what it won or cost them */
export function Standings({ rows }: { rows: StandingRow[] }) {
  const t = useT()
  return (
    <div>
      <p className="ss-standings-title">{t('siege.standings')}</p>
      <ol className="ss-standings">
        {rows.map((r) => (
          <li key={r.id} data-me={r.me || undefined} data-out={r.stars === 0 || undefined}>
            <span className="ss-name">{r.me ? t('siege.youName', { name: r.name }) : r.name}</span>
            <span className="ss-change" data-up={r.change > 0 || undefined}>
              {r.change > 0 ? `+${r.change}` : r.change < 0 ? `−${-r.change}` : ''}
            </span>
            <span className="ss-stars">
              {r.stars === 0 ? (
                t('siege.out')
              ) : (
                <>
                  <Star />
                  {r.stars}
                </>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
