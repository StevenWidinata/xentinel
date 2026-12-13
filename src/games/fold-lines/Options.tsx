import type { ReactNode } from 'react'
import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { KINDS, TIME_CHOICES, kindPlays, kindsKey, playable, readFoldOptions, type Kind } from './logic'

/* A small drawing per kind of question, in the key's own colour */
const KIND_MARK: Record<Kind, ReactNode> = {
  // Two faces with the cube between them
  opposite: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="7" width="8" height="10" />
      <rect x="22" y="7" width="8" height="10" />
      <path d="M12 12h8" strokeDasharray="2 2" />
    </svg>
  ),
  // Two faces sharing an edge
  touch: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="6" y="5" width="10" height="14" />
      <rect x="16" y="5" width="10" height="14" fill="currentColor" fillOpacity="0.35" />
    </svg>
  ),
  // A cube with its top filled in
  top: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M16 2 26 7 16 12 6 7Z" fill="currentColor" />
      <path d="M6 7v10l10 5 10-5V7M16 12v10" />
    </svg>
  ),
  // A plain cube
  cube: (
    <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M16 2 26 7 16 12 6 7Z" />
      <path d="M6 7v10l10 5 10-5V7M16 12v10" />
    </svg>
  ),
}

/** Which kinds of question to ask, any mix of at least one, and the clock to answer. Kinds that wait for Deep are greyed out above it */
export function FoldOptions({ options, depth, onChange }: OptionsProps) {
  const t = useT()
  const o = playable(depth, readFoldOptions(options))
  const deepOnly = KINDS.some((k) => !kindPlays(depth, k))
  return (
    <>
      <Toggles<Kind>
        legend={t('fold.kinds')}
        hint={deepOnly ? t('fold.kindsHintDeep') : t('fold.kindsHint')}
        value={o.kinds}
        onChange={(next) => {
          if (next.length) onChange('kinds', kindsKey(next))
        }}
        options={KINDS.map((k) => ({
          value: k,
          mark: KIND_MARK[k],
          label: t(`fold.kind.${k}`),
          // The last kind cannot be switched off, and a kind that waits for Deep cannot come on
          disabled: !kindPlays(depth, k) || (o.kinds.length === 1 && o.kinds[0] === k),
        }))}
      />
      <Choice
        legend={t('fold.time')}
        value={String(o.time)}
        onChange={(v) => onChange('time', v)}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
    </>
  )
}
