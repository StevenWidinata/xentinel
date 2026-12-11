import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readTraceOptions, type Time } from './logic'

/** The clock: how long you get to pick a constellation and tap it out. Depth sets the sky and its pace */
export function TraceOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readTraceOptions(options)
  return (
    <Choice
      legend={t('trace.time')}
      hint={t('trace.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', String(Number(v) as Time))}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
