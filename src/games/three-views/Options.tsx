import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readViewsOptions } from './logic'

/** The clock to build. Depth sets the grid and how tall the stacks can be */
export function ViewsOptions({ options, depth, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readViewsOptions(options, depth)
  return (
    <Choice
      legend={t('views.time')}
      hint={t('views.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', v)}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
