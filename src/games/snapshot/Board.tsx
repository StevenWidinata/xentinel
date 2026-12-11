import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import { AnswerClock } from '../iceberg-sum/Board'
import { LIVES, TURN_MS, type Question } from './logic'
import { PAINT } from './paint'
import { useChoiceText, useQuestionText } from './text'
import './Snapshot.css'

/*
  The parts of the Snapshot board around the harbour: the question with its four choices,
  and the table of players with their lives. The choices take a tap or keys 1 to 4, and
  only on your turn; a choice crossed out by an earlier miss stays visible, struck through.
*/

interface CardProps {
  q: Question
  k: number
  n: number
  crossed: number[]
  /** Whose turn, in words, for the head of the card */
  who: string
  /** Time left on the turn */
  left: number
  /** With onPick the choices take taps: it is this phone's turn */
  onPick?: (choice: number) => void
  /** How the last turn went */
  last?: string
}

export function QuestionCard({ q, k, n, crossed, who, left, onPick, last }: CardProps) {
  const t = useT()
  const ask = useQuestionText()
  const say = useChoiceText()
  const first = useRef<HTMLButtonElement>(null)

  // Keys 1 to 4 pick, on your turn
  useEffect(() => {
    if (!onPick) return
    first.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key)) return
      const i = Number(e.key) - 1
      if (crossed.includes(i)) return
      e.preventDefault()
      onPick(i)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPick, crossed])

  return (
    <div className="snap-card" data-mine={onPick ? true : undefined}>
      <div className="snap-card-head">
        <p className="snap-card-n">
          {t('snap.questionOf', { k: k + 1, n })}
          <span className="snap-who">{who}</span>
        </p>
        <AnswerClock left={left} total={TURN_MS} />
      </div>
      {last && (
        <p className="snap-last" role="status">
          {last}
        </p>
      )}
      <p className="snap-q" id={`snap-q-${k}`}>
        {ask(q)}
      </p>
      <div className="snap-choices" role="group" aria-labelledby={`snap-q-${k}`}>
        {q.choices.map((c, i) => {
          const out = crossed.includes(i)
          const body = (
            <>
              <span className="snap-key" aria-hidden="true">
                {i + 1}
              </span>
              {c.t === 'c' && <span className="snap-swatch" style={{ background: PAINT[c.v] }} aria-hidden="true" />}
              <span className="snap-choice-text">{say(c)}</span>
              {out && <X className="snap-cross" size={18} strokeWidth={2} aria-hidden="true" />}
            </>
          )
          const label = out ? t('snap.ruledOut', { choice: say(c) }) : undefined
          return onPick ? (
            <button key={i} ref={i === q.choices.findIndex((_, j) => !crossed.includes(j)) ? first : undefined} type="button" className="snap-choice" data-out={out || undefined} disabled={out} aria-label={label} onClick={() => onPick(i)}>
              {body}
            </button>
          ) : (
            <div key={i} className="snap-choice" data-out={out || undefined} aria-label={label} role={label ? 'note' : undefined}>
              {body}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export interface Seat {
  id: string
  name: string
  lives: number
  turn: boolean
  me: boolean
}

/** Everyone in the match in seat order: their lives, who is answering, who is out */
export function Table({ seats }: { seats: Seat[] }) {
  const t = useT()
  return (
    <ol className="snap-table" aria-label={t('snap.players')}>
      {seats.map((s) => {
        const lives = s.lives === 0 ? t('snap.out') : s.lives === 1 ? t('snap.lifeOne') : t('snap.lives', { n: s.lives })
        return (
          <li key={s.id} className="snap-seat" data-turn={s.turn || undefined} data-out={s.lives === 0 || undefined} data-me={s.me || undefined}>
            <span className="snap-seat-name">{s.me ? t('snap.youName', { name: s.name }) : s.name}</span>
            <span className="snap-lives" aria-hidden="true">
              {Array.from({ length: LIVES }, (_, i) => (
                <span key={i} className="snap-life" data-lost={i >= s.lives || undefined} />
              ))}
            </span>
            <span className="visually-hidden">
              {lives}
              {s.turn ? `, ${t('snap.answeringTag')}` : ''}
            </span>
            {s.turn && (
              <span className="snap-seat-tag" aria-hidden="true">
                {t('snap.answeringTag')}
              </span>
            )}
            {s.lives === 0 && (
              <span className="snap-seat-tag" aria-hidden="true">
                {t('snap.out')}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
