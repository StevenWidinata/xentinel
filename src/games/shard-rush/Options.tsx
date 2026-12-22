import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { TIME_CHOICES, readShardOptions } from './logic'

/** The clock to fill the frame. Depth sets the frame and the shards */
export function ShardOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time } = readShardOptions(options)
  return (
    <Choice
      legend={t('shards.time')}
      hint={t('shards.timeHint')}
      value={String(time)}
      onChange={(v) => onChange('time', v)}
      options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
