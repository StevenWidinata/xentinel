import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import { useSettings } from '../../store/settings'
import { Ask } from './Ask'
import { shownAt, type Match } from './match'
import { QUESTIONS, type Question } from './questions'

/* What the solo swim and the room show alike: the clock to the checkpoint, and the question card */

const clockText = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** `left` is the time to the checkpoint; null when there is none to wait for */
export function CheckpointRow({ passed, total, left }: { passed: number; total: number; left: number | null }) {
  const t = useT()
  const showTimer = useSettings((s) => s.showTimer)
  return (
    <div className="ls-check">
      <p>{left === null ? t('swim.checkpointsDone', { n: passed, total }) : t('swim.checkpoint', { n: passed + 1, total })}</p>
      {left !== null && showTimer && (
        <p className="ls-clock" role="timer" aria-label={t('swim.untilCheckpoint')} data-low={left <= 10000 || undefined}>
          {clockText(left)}
        </p>
      )}
    </div>
  )
}

interface SwimAskProps {
  /** Null once every question is answered */
  q: Question | null
  swim: Pick<Match, 'now' | 'me' | 'picked'>
  place: number
  total: number
  /** Set when this player would leave now: the name to pass */
  pass: string | null
  enabled: boolean
  onPick: (choice: number) => void
  children?: ReactNode
}

export function SwimAsk({ q, swim, place, total, pass, enabled, onPick, children }: SwimAskProps) {
  const t = useT()
  const i = shownAt(swim)
  const wait = swim.now < swim.me.wait
  return (
    <>
      <p className="ls-meta">
        <span>{t('swim.question', { n: Math.min(i + 1, QUESTIONS) })}</span>
        <span className="ls-place" data-last={pass !== null || undefined}>
          {pass !== null ? t('swim.last', { name: pass }) : t('swim.place', { n: place, total })}
        </span>
      </p>
      {q ? <Ask q={q} i={i} enabled={enabled} missed={wait ? swim.picked!.choice : null} onPick={onPick} /> : <h2 className="ls-title">{t('swim.dry', { n: QUESTIONS })}</h2>}
      <div className="ls-foot">
        <p className="ls-note" role="status">
          {wait ? t('swim.wait', { n: Math.ceil((swim.me.wait - swim.now) / 1000) }) : ''}
        </p>
        {children}
      </div>
    </>
  )
}
