import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readFloeOptions, type Time } from './logic'

/** The clock: how long you get to rebuild once the floes sink. Depth sets the floes and the look */
export function FloeOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readFloeOptions(options)
  return (
    <Choice
      legend={t('floes.time')}
      hint={t('floes.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', String(Number(v) as Time))}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
