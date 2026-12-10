import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { useT } from '../../i18n'
import { FoldSea } from '../fold-lines/Board'
import { Lines, TokenView, sayText, useTokenLabel } from './Tokens'
import { gap, type Question, type Token } from './tools'
import './BuzzRush.css'

/*
  The Buzz Rush board borrows the Fold Lines sea: the question waits on the sky with its
  kind above it, and whatever the question is about lies on a sheet of ice on the water.
  A memory question shows its items there first, with a thin band of light running
  down, then they go under and the question takes the sky. The four answers sit in the
  arena's panel, numbered so a key can pick them.
*/

/** The question's words, for the sky */
export function useQuestionText() {
  const t = useT()
  return (q: Question) => sayText(t, q.text)
}

/** Tokens short enough to name in a sentence; a grid or a clock is pointed at instead */
const nameable = (tk: Token) => ['num', 'frac', 'txt', 'sym', 'word', 'arrow'].includes(tk.t)

/** The right answer in words, for the result line and Pip */
export function useAnswerText() {
  const t = useT()
  const label = useTokenLabel()
  return (q: Question) => {
    if (q.answer.type === 'number') return label({ t: 'num', v: q.answer.value })
    const right = q.answer.choices[q.answer.index]
    return nameable(right) ? label(right) : t('buzz.marked')
  }
}

interface SeaProps {
  q: Question
  phase: 'flash' | 'ask' | 'reveal'
  /** Paused while the items are up: they hide, and a new question comes */
  hidden?: boolean
}

export function BuzzSea({ q, phase, hidden }: SeaProps) {
  const t = useT()
  const ask = useQuestionText()
  const flashing = phase === 'flash'
  const revealed = phase === 'reveal'
  const right: Token = q.answer.type === 'number' ? { t: 'num', v: q.answer.value } : q.answer.choices[q.answer.index]
  // The reveal brings a memory question's items back up, so everyone sees what it was, and
  // puts the answer in the box; a question with nothing on the water shows the answer alone
  let lines = flashing || (revealed && q.flash) ? q.flash!.lines : q.show
  // A typed answer always lands on the ice; a picked one already shows marked among the choices
  if (revealed && !lines?.flat().some((tk) => tk.t === 'gap') && (q.answer.type === 'number' || q.flash || !lines?.length)) lines = [...(lines ?? []), [gap]]
  return (
    <FoldSea phase="ask" skyLabel={t(`buzz.kind.${q.kind}`)} sky={flashing ? t('buzz.remember') : ask(q)}>
      {hidden ? (
        <p className="fl-water-note">{t('buzz.hidden')}</p>
      ) : lines?.length ? (
        <div key={phase} className="br-sheet" data-flash={flashing || undefined} style={flashing ? ({ '--flash-ms': `${q.flash!.ms}ms` } as CSSProperties) : undefined}>
          <Lines lines={lines} fill={revealed ? right : undefined} />
          {flashing && <span className="br-flash-bar" aria-hidden="true" />}
        </div>
      ) : q.flash ? (
        <p className="fl-water-note">{t('buzz.gone')}</p>
      ) : (
        <p className="fl-water-note">{q.answer.type === 'choice' ? t('buzz.pickBelow') : t('buzz.typeBelow')}</p>
      )}
    </FoldSea>
  )
}

/* ---------- The four answers ---------- */

interface ChoicesProps {
  q: Question
  /** Who answers, for the group's name; the choices are shown but not pressable without it */
  label: string
  enabled: boolean
  onPick: (index: number) => void
  /** At the reveal: the right one is marked, and the one picked, if it was wrong */
  revealed?: boolean
  picked?: number | null
  /** Moves focus to the first answer as it turns true, and lets keys 1 to 4 pick */
  focus?: boolean
}

export function Choices({ q, label, enabled, onPick, revealed, picked, focus }: ChoicesProps) {
  const t = useT()
  const tokenLabel = useTokenLabel()
  const ref = useRef<HTMLDivElement>(null)
  // Keys 1 to 4 listen the whole time and check at the keypress whether picking is open, so a
  // key pressed the moment the answers open is never lost; the refs update before the screen paints
  const live = useRef({ keys: !!focus, onPick })
  useLayoutEffect(() => {
    live.current = { keys: !!focus, onPick }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!live.current.keys || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return
      const n = Number(e.key)
      if (n >= 1 && n <= 4) {
        e.preventDefault()
        live.current.onPick(n - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The play screen puts focus on its heading as a round starts; the answers take it a moment after
  useEffect(() => {
    if (!focus) return
    const id = window.setTimeout(() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [focus])
  if (q.answer.type !== 'choice') return null
  const { choices, index } = q.answer
  const kind = choices.every((c) => nameable(c)) ? 'words' : 'pictures'
  return (
    <div ref={ref} className="br-choices" data-kind={kind} role="group" aria-label={label}>
      {choices.map((c, i) => {
        const state = revealed ? (i === index ? 'right' : i === picked ? 'wrong' : undefined) : undefined
        const said = tokenLabel(c)
        return (
          <button
            key={i}
            type="button"
            className="br-choice"
            data-state={state}
            aria-keyshortcuts={enabled ? String(i + 1) : undefined}
            aria-disabled={!enabled || undefined}
            onClick={() => enabled && onPick(i)}
          >
            <span className="br-choice-key" aria-hidden="true">
              {i + 1}
            </span>
            <span className="br-choice-body" aria-hidden="true">
              <TokenView tk={c} first />
            </span>
            {/* The name comes from words, so a grid or a clock is said too, and the key badge stays out of it */}
            <span className="visually-hidden">{state === 'right' ? t('buzz.choiceRight', { c: said }) : state === 'wrong' ? t('buzz.choiceWrong', { c: said }) : said}</span>
          </button>
        )
      })}
    </div>
  )
}
