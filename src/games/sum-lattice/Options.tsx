import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readLatticeOptions, type Time } from './logic'

/** The clock: how long each round gives you to fill the grid in */
export function LatticeOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readLatticeOptions(options)
  return (
    <Choice
      legend={t('lattice.time')}
      hint={t('lattice.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', String(Number(v) as Time))}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
