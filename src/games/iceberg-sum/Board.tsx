import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useT } from '../../i18n'
import { useSettings, type Depth } from '../../store/settings'
import { play } from '../../lib/sound'
import { LEAD_MS, LEVELS, readAnswer, shown, type Term } from './logic'
import './IcebergSum.css'

/*
  The pieces every way of playing shares: the berg where numbers surface, the
  answer field, and the clock for answering.
*/

export type BergView =
  | { kind: 'idle' }
  | { kind: 'number'; term: Term; i: number; total: number; sinking: boolean }
  | { kind: 'ask'; total: number }
  | { kind: 'sum'; terms: Term[]; totals: number[]; sum: number }

export function Berg({ view, depth }: { view: BergView; depth: Depth }) {
  const t = useT()
  const total = view.kind === 'number' || view.kind === 'ask' ? view.total : view.kind === 'sum' ? view.terms.length : 0
  const surfaced = view.kind === 'number' ? view.i + 1 : total
  // Screen readers hear each number as it surfaces, in words, and the sum when it is revealed
  const spoken = view.kind === 'number' && !view.sinking ? t(`iceberg.say.${view.term.op}`, { n: view.term.n }) : view.kind === 'sum' ? `= ${view.sum}` : ''
  return (
    <div className="berg" data-kind={view.kind} style={{ '--berg-ms': `${LEVELS[depth].ms}ms` } as React.CSSProperties}>
      <div className="berg-sun" aria-hidden="true" />
      {view.kind === 'number' && (
        <div key={view.i} className="berg-floe" data-sinking={view.sinking || undefined} aria-hidden="true">
          <span className="berg-n" data-op={view.term.op}>
            {shown(view.term)}
          </span>
        </div>
      )}
      {view.kind === 'ask' && (
        <div className="berg-floe berg-floe-rest" aria-hidden="true">
          <span className="berg-n berg-q">?</span>
        </div>
      )}
      {view.kind === 'sum' && (
        <div className="berg-floe berg-floe-rest" aria-hidden="true">
          <span className="berg-n">{view.sum}</span>
        </div>
      )}
      <div className="berg-water" aria-hidden="true" />
      {total > 0 && (
        <ol className="berg-dots" aria-label={t('iceberg.progress', { n: surfaced, total })}>
          {Array.from({ length: total }, (_, i) => (
            <li key={i} data-on={i < surfaced || undefined} />
          ))}
        </ol>
      )}
      {view.kind === 'sum' && <Steps terms={view.terms} totals={view.totals} />}
      <p className="visually-hidden" aria-live="assertive" aria-atomic="true">
        {spoken}
      </p>
    </div>
  )
}

/** The reveal: every number with the total it made, so a slip is easy to find */
function Steps({ terms, totals }: { terms: Term[]; totals: number[] }) {
  const t = useT()
  return (
    <ol className="berg-steps" translate="no" aria-label={t('iceberg.steps')}>
      {terms.map((term, i) => (
        <li key={i} data-op={term.op}>
          <span className="berg-step-op">{shown(term)}</span>
          {i > 0 && <span className="berg-step-total">{totals[i]}</span>}
        </li>
      ))}
    </ol>
  )
}

/** Plays a round's numbers once from the moment it mounts; remount it to play again */
export function FlashRun({ terms, depth, onDone }: { terms: Term[]; depth: Depth; onDone: () => void }) {
  const [step, setStep] = useState<{ i: number; sinking: boolean }>({ i: -1, sinking: false })
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    const { ms } = LEVELS[depth]
    const timers: number[] = []
    terms.forEach((_, i) => {
      const at = LEAD_MS + i * ms
      timers.push(window.setTimeout(() => {
        setStep({ i, sinking: false })
        play('tap')
      }, at))
      // Each number sinks a little before the next one, so two in a row never blur together
      timers.push(window.setTimeout(() => setStep({ i, sinking: true }), at + ms * 0.8))
    })
    timers.push(window.setTimeout(() => done.current(), LEAD_MS + terms.length * ms))
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [terms, depth])

  const view: BergView =
    step.i < 0 ? { kind: 'idle' } : { kind: 'number', term: terms[step.i], i: step.i, total: terms.length, sinking: step.sinking }
  return <Berg view={view} depth={depth} />
}

/** A ring that empties as the time to answer runs out */
export function AnswerClock({ left, total }: { left: number; total: number }) {
  const t = useT()
  const showTimer = useSettings((s) => s.showTimer)
  if (!showTimer) return null
  const secs = Math.ceil(left / 1000)
  return (
    <div className="ice-clock" data-low={secs <= 5 || undefined} role="timer" aria-label={t('play.timeLeft')}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="ice-clock-track" />
        <circle cx="18" cy="18" r="15" className="ice-clock-fill" style={{ strokeDashoffset: `${94.25 * (1 - left / total)}` }} />
      </svg>
      <span>{secs}</span>
    </div>
  )
}

interface AnswerFormProps {
  label: string
  onAnswer: (value: number) => void
  /** Focus the field when it appears; on by default */
  focus?: boolean
}

export function AnswerForm({ label, onAnswer, focus = true }: AnswerFormProps) {
  const t = useT()
  const id = useId()
  const [raw, setRaw] = useState('')
  const [error, setError] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true })
  }, [focus])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = readAnswer(raw)
    if (value === null) {
      setError(true)
      ref.current?.focus()
      return
    }
    onAnswer(value)
  }

  return (
    <form className="ice-answer" onSubmit={submit} noValidate>
      <label htmlFor={id} className="ctl-label">
        {label}
      </label>
      <div className="ice-answer-row">
        <input
          ref={ref}
          id={id}
          className="input ice-answer-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={6}
          value={raw}
          aria-invalid={error || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setRaw(e.target.value)
            if (error) setError(false)
          }}
        />
        <button type="submit" className="btn btn-primary">
          {t('iceberg.answer')}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {t('iceberg.notNumber')}
        </p>
      )}
    </form>
  )
}
