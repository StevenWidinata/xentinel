import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { useT } from '../../i18n'
import type { Cut, Gem, PlaceCheck, Placed, Question, Round } from './logic'
import { useAnswerText, useGemName, useQuestionText } from './text'
import './GlintGrid.css'

/*
  The Glint Grid board: a square of dark water ruled into a grid, numbered along the top
  and the left so a question can name any square. Gems sit on it as bright cut stones,
  each its own colour and cut, with its number on its face. While placing, the squares are
  switches; while a question asks where a gem was, the grid is empty and every square can
  be tapped. At the reveal the real layout comes back: a gem put in the wrong square shows
  as a faded ghost where it was put, and a wrong number is struck through beside the real one.

  The grid takes one tab stop: arrow keys move through it, Space or Enter picks a square.
*/

const SHAPE: Record<Cut, ReactNode> = {
  round: <circle cx="12" cy="12" r="9.5" />,
  square: <rect x="3" y="3" width="18" height="18" rx="2.5" />,
  diamond: <path d="M12 1.5 22.5 12 12 22.5 1.5 12Z" />,
  triangle: <path d="M12 2.5 22.5 21h-21Z" />,
  hexagon: <path d="M12 1.5 21.1 6.75v10.5L12 22.5l-9.1-5.25V6.75Z" />,
}

/** A gem: its cut in its colour, a facet of light, and its number on its face when there is one */
export function GemFace({ gem, number }: { gem: Pick<Gem, 'colour' | 'cut'>; number?: number | null | '?' }) {
  return (
    <span className="gg-gem" data-colour={gem.colour} data-cut={gem.cut} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <g className="gg-gem-body">{SHAPE[gem.cut]}</g>
        <path className="gg-gem-facet" d="M7 7.5 11 5.5 9.5 10Z" />
      </svg>
      {number !== undefined && number !== null && (
        <span className="gg-gem-n" translate="no">
          {number}
        </span>
      )}
    </span>
  )
}

export type GridView =
  | { kind: 'look'; round: Round }
  /** Placing: every square is a switch; selected is the gem in hand */
  | { kind: 'place'; round: Round; placed: Placed[]; selected: number | null; onCell?: (cell: number) => void }
  /** A question: the grid is empty; with onCell its squares can be tapped */
  | { kind: 'ask'; round: Round; onCell?: (cell: number) => void }
  | { kind: 'reveal'; round: Round; placed: Placed[]; check: PlaceCheck }

interface GridProps {
  view: GridView
  /** The gems go under while the game is paused */
  hidden?: boolean
}

export function GlintGrid({ view, hidden }: GridProps) {
  const t = useT()
  const gemName = useGemName()
  const { round } = view
  const { size, gems } = round
  const cells = size * size
  const onCell = view.kind === 'place' || view.kind === 'ask' ? view.onCell : undefined
  const [focus, setFocus] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  const where = (c: number) => t('glint.square', { r: Math.floor(c / size) + 1, c: (c % size) + 1 })

  const move = (e: KeyboardEvent, c: number) => {
    const r = Math.floor(c / size)
    const k = c % size
    let next = c
    if (e.key === 'ArrowRight') next = k < size - 1 ? c + 1 : c
    else if (e.key === 'ArrowLeft') next = k > 0 ? c - 1 : c
    else if (e.key === 'ArrowDown') next = r < size - 1 ? c + size : c
    else if (e.key === 'ArrowUp') next = r > 0 ? c - size : c
    else if (e.key === 'Home') next = c - k
    else if (e.key === 'End') next = c - k + size - 1
    else return
    e.preventDefault()
    setFocus(next)
    refs.current[next]?.focus()
  }

  /** What sits in a square, and its name for screen readers */
  const content = (c: number): { node: ReactNode; label: string; mark?: string } => {
    if (view.kind === 'look') {
      const g = gems.find((x) => x.cell === c)
      return g ? { node: <GemFace gem={g} number={g.number} />, label: `${where(c)}: ${gemName(g)}, ${g.number}` } : { node: null, label: where(c) }
    }
    if (view.kind === 'place') {
      const i = view.placed.findIndex((p) => p.cell === c)
      if (i < 0) return { node: null, label: where(c) }
      const n = view.placed[i].number
      return {
        node: <GemFace gem={gems[i]} number={n ?? '?'} />,
        label: `${where(c)}: ${gemName(gems[i])}, ${n ?? t('glint.noNumber')}`,
        mark: view.selected === i ? 'held' : undefined,
      }
    }
    if (view.kind === 'ask') return { node: null, label: where(c) }
    // The reveal: the real gem, or the ghost of one put here by mistake
    const real = gems.findIndex((g) => g.cell === c)
    const ghost = view.placed.findIndex((p, i) => p.cell === c && gems[i].cell !== c)
    if (real >= 0) {
      const g = gems[real]
      const ok = view.check.gems[real]
      const theirs = view.placed[real].number
      return {
        node: (
          <>
            <GemFace gem={g} number={g.number} />
            {!ok.number && theirs !== null && (
              <span className="gg-their-n" translate="no">
                {theirs}
              </span>
            )}
          </>
        ),
        label: t(ok.square ? 'glint.revealRight' : 'glint.revealMissed', { where: where(c), gem: gemName(g), n: g.number }),
        mark: ok.square ? 'right' : 'missed',
      }
    }
    if (ghost >= 0) return { node: <GemFace gem={gems[ghost]} number={view.placed[ghost].number ?? '?'} />, label: t('glint.revealGhost', { where: where(c), gem: gemName(gems[ghost]) }), mark: 'ghost' }
    return { node: null, label: where(c) }
  }

  let label = t('glint.gridLook')
  if (view.kind === 'place') label = onCell ? t('glint.gridPlace') : t('glint.gridLocked')
  else if (view.kind === 'ask') label = onCell ? t('glint.gridWhere') : t('glint.gridEmpty')
  else if (view.kind === 'reveal') label = t('glint.gridReveal')

  return (
    <div className="gg-sea" data-view={view.kind}>
      {hidden ? (
        <p className="gg-hidden">{t('glint.hidden')}</p>
      ) : (
        <div className="gg-frame" style={{ '--size': size } as CSSProperties}>
          <span className="gg-corner" aria-hidden="true" />
          {Array.from({ length: size }, (_, k) => (
            <span key={`c${k}`} className="gg-label" aria-hidden="true">
              {k + 1}
            </span>
          ))}
          <div className="gg-rows" aria-hidden="true">
            {Array.from({ length: size }, (_, r) => (
              <span key={`r${r}`} className="gg-label">
                {r + 1}
              </span>
            ))}
          </div>
          <div className="gg-grid" role="group" aria-label={label}>
            {Array.from({ length: cells }, (_, c) => {
              const { node, label: cellLabel, mark } = content(c)
              return onCell ? (
                <button
                  key={c}
                  ref={(el) => {
                    refs.current[c] = el
                  }}
                  type="button"
                  className="gg-cell"
                  data-mark={mark}
                  aria-label={cellLabel}
                  tabIndex={c === focus ? 0 : -1}
                  onFocus={() => setFocus(c)}
                  onKeyDown={(e) => move(e, c)}
                  onClick={() => onCell(c)}
                >
                  {node}
                </button>
              ) : (
                <span key={c} className="gg-cell" data-mark={mark} role={node ? 'img' : undefined} aria-label={node ? cellLabel : undefined}>
                  {node}
                </span>
              )
            })}
          </div>
        </div>
      )}
      {view.kind === 'reveal' && !hidden && (
        <ul className="gg-legend" aria-hidden="true">
          <li>
            <span className="gg-key" data-mark="right" />
            {t('glint.legendRight')}
          </li>
          <li>
            <span className="gg-key" data-mark="missed" />
            {t('glint.legendMissed')}
          </li>
          <li>
            <span className="gg-key" data-mark="ghost" />
            {t('glint.legendGhost')}
          </li>
          <li>
            <span className="gg-key gg-key-n" translate="no">
              4
            </span>
            {t('glint.legendNumber')}
          </li>
        </ul>
      )}
    </div>
  )
}

/** The gems still to place, and those placed, by their looks alone: no numbers */
export function Tray({ round, placed, selected, onPick }: { round: Round; placed: Placed[]; selected: number | null; onPick: (i: number) => void }) {
  const t = useT()
  const gemName = useGemName()
  return (
    <div className="gg-tray" role="group" aria-label={t('glint.tray')}>
      {round.gems.map((g, i) => {
        const p = placed[i]
        let label = gemName(g)
        if (p.cell !== null) label = t('glint.trayPlaced', { gem: gemName(g), where: t('glint.square', { r: Math.floor(p.cell / round.size) + 1, c: (p.cell % round.size) + 1 }) })
        return (
          <button key={i} type="button" className="gg-tray-gem" aria-pressed={selected === i} data-placed={p.cell !== null || undefined} aria-label={label} onClick={() => onPick(i)}>
            <GemFace gem={g} number={p.number ?? undefined} />
          </button>
        )
      })}
    </div>
  )
}

/** Numbers 1 to 9 for the gem in hand; keys 1 to 9 do the same */
export function NumberPad({ value, gem, onPick }: { value: number | null; gem: string; onPick: (n: number) => void }) {
  const t = useT()
  return (
    <div className="gg-pad" role="group" aria-label={t('glint.padLabel', { gem })}>
      {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" className="gg-pad-n" aria-pressed={value === n} onClick={() => onPick(n)}>
          {n}
        </button>
      ))}
    </div>
  )
}

/** Four gems to choose from, for "which carried the most" */
export function GemChoices({ round, q, onPick }: { round: Round; q: Extract<Question, { kind: 'most' }>; onPick: (i: number) => void }) {
  const t = useT()
  const gemName = useGemName()
  return (
    <div className="gg-choices" role="group" aria-label={t('glint.choices')}>
      {q.choices.map((i) => (
        <button key={i} type="button" className="gg-choice" onClick={() => onPick(i)}>
          <GemFace gem={round.gems[i]} />
          <span>{gemName(round.gems[i])}</span>
        </button>
      ))}
    </div>
  )
}

/** Every question with the player's answer and the right one */
export function AnswerList({ round, answers }: { round: Round; answers: (number | null)[] }) {
  const t = useT()
  const ask = useQuestionText()
  const say = useAnswerText()
  return (
    <ol className="gg-answers" aria-label={t('glint.answersLabel')}>
      {round.questions.map((q, i) => {
        const right = answers[i] === q.answer
        return (
          <li key={i} className="gg-answer" data-right={right || undefined}>
            <span className="gg-answer-mark" aria-hidden="true">
              {right ? '✓' : '✗'}
            </span>
            <span className="gg-answer-q">{ask(round, q)}</span>
            <span className="gg-answer-a">
              {right ? t('glint.answerRight', { a: say(round, q, q.answer) }) : t('glint.answerWrong', { yours: say(round, q, answers[i]), a: say(round, q, q.answer) })}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
