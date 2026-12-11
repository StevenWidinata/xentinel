import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { QUESTION_CHOICES, TIME_CHOICES, readGlintOptions } from './logic'

/** The clock to put the gems back, and how many questions follow. Depth sets the grid, the gems and the look */
export function GlintOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const { time, questions } = readGlintOptions(options)
  return (
    <>
      <Choice
        legend={t('glint.time')}
        hint={t('glint.timeHint')}
        value={String(time)}
        onChange={(v) => onChange('time', v)}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
      <Choice
        legend={t('glint.questions')}
        hint={t('glint.questionsHint')}
        value={String(questions)}
        onChange={(v) => onChange('questions', v)}
        options={QUESTION_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
    </>
  )
}
