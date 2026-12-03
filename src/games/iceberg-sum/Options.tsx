import { Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { OPS, SIGN, opsKey, readOps, validOps, type Op } from './logic'

/** The operations picker: any mix of + − × ÷ x², so long as one of the first four stays on */
export function IcebergOptions({ options, onChange }: OptionsProps) {
  const t = useT()
  const ops = readOps(options.ops)
  return (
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
  )
}
