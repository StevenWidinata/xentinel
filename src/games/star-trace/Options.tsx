import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { LIVES_CHOICES, readTraceOptions, type Lives } from './logic'

/** Lives: how many misses end a run. Depth sets the sky, where the chain starts and how far it grows */
export function TraceOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { lives } = readTraceOptions(options)
  return (
    <Choice
      legend={t('trace.lives')}
      hint={t('trace.livesHint')}
      value={String(lives)}
      onChange={(v) => onChange('lives', String(Number(v) as Lives))}
      options={LIVES_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
    />
  )
}
