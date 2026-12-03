import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { PER_CHOICES, readSpinOptions, type AnswerMode } from './logic'

/** How many numbers each face carries, and whether the total has to be typed too */
export function SpinOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { per, answer } = readSpinOptions(options)
  return (
    <>
      <Choice
        legend={t('cube.per')}
        value={String(per)}
        onChange={(v) => onChange('per', v)}
        options={PER_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
      <Choice<AnswerMode>
        legend={t('cube.answerWith')}
        value={answer}
        onChange={(v) => onChange('answer', v)}
        options={[
          { value: 'face', label: t('cube.modeFace') },
          { value: 'total', label: t('cube.modeTotal') },
        ]}
      />
    </>
  )
}
