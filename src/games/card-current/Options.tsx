import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readCurrentOptions, type Time } from './logic'

/** The clock: how long you get to rebuild the deck once it sinks. Depth sets the deck and its pace */
export function CurrentOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readCurrentOptions(options)
  return (
    <Choice
      legend={t('current.time')}
      hint={t('current.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', String(Number(v) as Time))}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
