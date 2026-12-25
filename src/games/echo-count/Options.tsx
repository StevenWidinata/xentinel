import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { useVoice } from '../../lib/voice'
import type { OptionsProps } from '../types'
import { KINDS, SPEEDS, TIME_CHOICES, kindsKey, readEchoOptions, type Kind } from './logic'
import { MARK } from './text'

/** The kinds of maths, at least one, how fast Pip reads, and the time to answer once he stops */
export function EchoOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const voice = useVoice()
  const { kinds, speed, time } = readEchoOptions(options)
  return (
    <>
      <Toggles<Kind>
        legend={t('echo.kinds')}
        hint={t('echo.kindsHint')}
        value={kinds}
        onChange={(next) => {
          if (next.length) onChange('kinds', kindsKey(next))
        }}
        options={KINDS.map((k) => ({
          value: k,
          mark: MARK[k],
          label: t(`echo.kind.${k}`),
          // The last one cannot be switched off
          disabled: kinds.length === 1 && kinds[0] === k,
        }))}
      />
      <Choice
        legend={t('echo.speed')}
        hint={voice === 'on' ? undefined : t(`echo.status.${voice}`)}
        value={speed}
        onChange={(v) => onChange('speed', v)}
        options={SPEEDS.map((s) => ({ value: s, label: t(`echo.speeds.${s}`) }))}
      />
      <Choice
        legend={t('echo.time')}
        value={String(time)}
        onChange={(v) => onChange('time', v)}
        options={TIME_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
      />
    </>
  )
}
