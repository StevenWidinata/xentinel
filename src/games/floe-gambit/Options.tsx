import type { ReactNode } from 'react'
import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, kindsKey, readGambitOptions } from './logic'
import { KINDS, type Kind } from './questions'

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    {children}
  </svg>
)
/* A small drawing per kind of question, in the key's own colour */
const MARK: Record<Kind, ReactNode> = {
  turn: svg(
    <>
      <path d="M4 5h5v10h5v5H4Z" fill="currentColor" />
      <path d="M18 20v-5h5V10h5v10Z" transform="rotate(180 23 14)" />
    </>,
  ),
  cube: svg(<path d="M16 2 26 7 16 12 6 7ZM6 7v10l10 5 10-5V7M16 12v10" />),
  gap: svg(<path d="M6 3h20v18H6ZM12 9h8v6h-8Z" />),
  blocks: svg(<path d="M8 12h8v9H8ZM16 12h8v9h-8ZM12 3h8v9h-8Z" />),
}

/** Which kinds of question earn a move, any mix of at least one, and the clock on each */
export function GambitOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readGambitOptions(options)
  return (
    <>
      <Toggles<Kind>
        legend={t('gambit.kinds')}
        hint={t('fold.kindsHint')}
        value={o.kinds}
        onChange={(next) => {
          if (next.length) onChange('kinds', kindsKey(next))
        }}
        options={KINDS.map((k) => ({ value: k, mark: MARK[k], label: t(`gambit.kind.${k}`), disabled: o.kinds.length === 1 && o.kinds[0] === k }))}
      />
      <Choice legend={t('fold.time')} value={String(o.time)} onChange={(v) => onChange('time', v)} options={TIME_CHOICES.map((n) => ({ value: String(n), label: String(n) }))} />
    </>
  )
}
