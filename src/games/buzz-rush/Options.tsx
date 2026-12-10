import type { ReactNode } from 'react'
import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { KINDS, TIME_CHOICES, kindsKey, readBuzzOptions } from './logic'
import type { Kind } from './tools'

/* A small drawing per kind of question, in the key's own colour */
const KIND_MARK: Record<Kind, ReactNode> = {
  // A plus and a times sign
  maths: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M4 12h10M9 7v10M19 7l8 10M27 7l-8 10" />
    </svg>
  ),
  // Three cards, the last turned face down
  memory: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="2" y="5" width="8" height="14" rx="1.5" />
      <rect x="12" y="5" width="8" height="14" rx="1.5" />
      <rect x="22" y="5" width="8" height="14" rx="1.5" fill="currentColor" fillOpacity="0.35" />
    </svg>
  ),
  // A row that grows, then a gap
  logic: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="currentColor">
      <circle cx="5" cy="15" r="2" />
      <circle cx="12" cy="13" r="3" />
      <circle cx="20" cy="11" r="4" />
      <rect x="25" y="6" width="6" height="12" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" />
    </svg>
  ),
  // A shape and its turn
  spatial: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="currentColor">
      <path d="M3 5h4v10h5v4H3Z" />
      <path d="M17 5h12v4H21v4h-4Z" fillOpacity="0.55" />
    </svg>
  ),
}

/** Which kinds of question to ask, any mix of at least one, and the clock to buzz */
export function BuzzOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readBuzzOptions(options)
  return (
    <>
      <Toggles<Kind>
        legend={t('buzz.kinds')}
        hint={t('buzz.kindsHint')}
        value={o.kinds}
        onChange={(next) => {
          if (next.length) onChange('kinds', kindsKey(next))
        }}
        options={KINDS.map((k) => ({
          value: k,
          mark: KIND_MARK[k],
          label: t(`buzz.kind.${k}`),
          // The last kind cannot be switched off
          disabled: o.kinds.length === 1 && o.kinds[0] === k,
        }))}
      />
      <Choice
        legend={t('buzz.time')}
        value={String(o.time)}
        onChange={(v) => onChange('time', v)}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
    </>
  )
}
