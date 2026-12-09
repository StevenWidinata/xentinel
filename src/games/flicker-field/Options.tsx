import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { FLICKER_CHOICES, GRID_CHOICES, TIME_CHOICES, readFieldOptions, writeFieldOptions, type FieldOptions } from './logic'

/** The grid's size, how much of it blinks, and the clock. The blink choice carries the note about flashing */
export function FieldOptionsForm({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readFieldOptions(options)
  const set = (key: keyof FieldOptions, next: Partial<FieldOptions>) => onChange(key, writeFieldOptions({ ...o, ...next })[key])
  return (
    <>
      <Choice
        legend={t('flicker.size')}
        value={String(o.size)}
        onChange={(v) => set('size', { size: Number(v) as FieldOptions['size'] })}
        options={GRID_CHOICES.map((n) => ({ value: String(n), label: `${n} × ${n}` }))}
      />
      <Choice
        legend={t('flicker.blinking')}
        hint={t('flicker.blinkHint')}
        value={o.flicker}
        onChange={(v) => set('flicker', { flicker: v as FieldOptions['flicker'] })}
        options={FLICKER_CHOICES.map((f) => ({ value: f, label: t(`flicker.share.${f}`) }))}
      />
      <Choice
        legend={t('flicker.time')}
        value={String(o.time)}
        onChange={(v) => set('time', { time: Number(v) as FieldOptions['time'] })}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
    </>
  )
}
