import { Choice } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { LOCK_CHOICES, TIME_CHOICES, readVaultOptions } from './logic'

/** How many locks hold the door, and the minutes for all of them. Each round is one vault */
export function VaultRunOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const o = readVaultOptions(options)
  return (
    <>
      <Choice
        legend={t('vault.locks')}
        value={String(o.locks)}
        onChange={(v) => onChange('locks', v)}
        options={LOCK_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
      <Choice
        legend={t('vault.time')}
        hint={t('vault.timeHint')}
        value={String(o.time)}
        onChange={(v) => onChange('time', v)}
        options={TIME_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
    </>
  )
}
