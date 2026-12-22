import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readMazeOptions } from './logic'

/** The clock to get out. Depth sets the size of the maze */
export function MazeOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readMazeOptions(options)
  return (
    <Choice
      legend={t('maze.time')}
      hint={t('maze.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', v)}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
