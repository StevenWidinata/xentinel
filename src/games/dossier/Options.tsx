import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { STUDY_CHOICES, readDossierOptions } from './logic'

/** How long the file stays open. Depth sets how much is in it; each round is one file */
export function DossierOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  return (
    <Choice
      legend={t('dossier.study')}
      hint={t('dossier.studyHint')}
      value={String(readDossierOptions(options).study)}
      onChange={(v) => onChange('study', v)}
      options={STUDY_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
    />
  )
}
