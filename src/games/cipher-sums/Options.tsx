import { Choice, SwitchRow } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TERM_CHOICES, TIME_CHOICES, readCipherOptions, writeCipherOptions, type CipherOptions } from './logic'

/** Subtraction, how many numbers an addition adds, and the clock for the whole chain */
export function CipherOptionsForm({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readCipherOptions(options)
  const set = (key: keyof CipherOptions, next: Partial<CipherOptions>) => onChange(key, writeCipherOptions({ ...o, ...next })[key])
  return (
    <>
      <Choice
        legend={t('cipher.terms')}
        value={String(o.terms)}
        onChange={(v) => set('terms', { terms: Number(v) as CipherOptions['terms'] })}
        options={TERM_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
      <SwitchRow label={t('cipher.sub')} hint={t('cipher.subHint')} checked={o.sub} onChange={(sub) => set('sub', { sub })} />
      <Choice
        legend={t('cipher.time')}
        hint={t('cipher.timeHint')}
        value={String(o.time)}
        onChange={(v) => set('time', { time: Number(v) as CipherOptions['time'] })}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
    </>
  )
}
