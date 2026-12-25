import type { ReactNode } from 'react'
import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { LEG_CHOICES, MOST_CHECKPOINTS, kindsKey, readSwimOptions } from './logic'
import { KINDS, type Kind } from './questions'

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    {children}
  </svg>
)
/* A small drawing per kind of question, in the key's own colour */
const MARK: Record<Kind, ReactNode> = {
  sums: svg(<path d="M4 12h10M9 7v10M19 8l8 8M27 8l-8 8" />),
  patterns: svg(<path d="M4 20v-4M12 20v-8M20 20V8M28 20V4" />),
  spatial: svg(<path d="M16 2 26 7 16 12 6 7ZM6 7v10l10 5 10-5V7M16 12v10" />),
  logic: svg(<path d="M5 6h12M5 12h8M5 18h12M20 12l3 3 5-7" />),
}

/** Which kinds of question to swim through, any mix of at least one, and how far apart the checkpoints are */
export function SwimOptionsControls({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readSwimOptions(options)
  return (
    <>
      <Toggles<Kind>
        legend={t('buzz.kinds')}
        hint={t('buzz.kindsHint')}
        value={o.kinds}
        onChange={(next) => {
          if (next.length) onChange('kinds', kindsKey(next))
        }}
        options={KINDS.map((k) => ({ value: k, mark: MARK[k], label: t(`swim.kind.${k}`), disabled: o.kinds.length === 1 && o.kinds[0] === k }))}
      />
      <Choice legend={t('swim.leg')} hint={t('swim.legHint', { n: o.leg * MOST_CHECKPOINTS })} value={String(o.leg)} onChange={(v) => onChange('leg', v)} options={LEG_CHOICES.map((n) => ({ value: String(n), label: String(n) }))} />
    </>
  )
}
