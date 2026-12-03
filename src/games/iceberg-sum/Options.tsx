import { Choice, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { COUNT_CHOICES, OPS, SIGN, longestFor, opsKey, readCount, readOps, validOps, type Op } from './logic'

/**
 * The operations picker, any mix of + − × ÷ x² so long as one of the first four stays on,
 * and how many numbers surface in a round
 */
export function IcebergOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const ops = readOps(options.ops)
  const count = readCount(options.count, ops)
  const longest = longestFor(ops)
  return (
    <>
    <Toggles<Op>
      legend={t('iceberg.ops')}
      hint={t('iceberg.opsHint')}
      value={ops}
      onChange={(next) => {
        if (validOps(next)) onChange('ops', opsKey(next))
      }}
      options={OPS.map((op) => ({
        value: op,
        mark: op === 'sq' ? 'x²' : SIGN[op],
        label: t(`iceberg.op.${op}`),
        tone: `var(--op-${op}-ui)`,
        // The last of + − × ÷ cannot be switched off
        disabled: ops.includes(op) && !validOps(ops.filter((o) => o !== op)),
      }))}
    />
    <Choice
      legend={t('iceberg.count')}
      hint={longest < 20 ? t('iceberg.countLimit', { n: longest }) : undefined}
      value={String(count)}
      onChange={(v) => onChange('count', v)}
      options={COUNT_CHOICES.map((n) => ({ value: String(n), label: String(n), disabled: n > longest }))}
    />
    </>
  )
}
