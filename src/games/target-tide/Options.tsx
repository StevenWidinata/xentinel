import { Choice, SwitchRow, Toggles } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import type { OptionsProps } from '../types'
import { BIG_CHOICES, COUNT_CHOICES, OPS, SIGN, TARGET, TIME_CHOICES, canPlay, mostBig, playable, readTideOptions, writeTideOptions, type Big, type Op, type TideOptions } from './logic'

/** Each choice's URL and room key */
const KEY: Record<keyof TideOptions, string> = { count: 'n', big: 'big', time: 'time', ops: 'ops', all: 'all' }

/**
 * How many numbers, how many of them big, which signs, the clock and whether every
 * number has to be used. Choices that can't deal a target at this depth are greyed out;
 * the ones shown are what the round will really use
 */
export function TideOptions({ options, depth, onChange }: OptionsProps) {
  const t = useT()
  const o = playable(depth, readTideOptions(options))
  const ok = (next: Partial<TideOptions>) => {
    const n = { ...o, ...next }
    return canPlay(depth, { ...n, big: Math.min(n.big, mostBig(n.count)) as Big })
  }
  // Each choice writes only itself: reading the choices back caps and moves the rest to what can play
  const set = (next: Partial<TideOptions>) => {
    const [[key, value]] = Object.entries(writeTideOptions({ ...o, ...next })).filter(([k]) => k === KEY[Object.keys(next)[0] as keyof TideOptions])
    onChange(key, value)
  }

  const countOff = COUNT_CHOICES.map((n) => !ok({ count: n }))
  const bigOff = BIG_CHOICES.map((b) => b > mostBig(o.count) || !ok({ big: b }))
  const opOff = OPS.map((op) => (o.ops.includes(op) ? o.ops.length === 1 || !ok({ ops: o.ops.filter((x) => x !== op) }) : !ok({ ops: OPS.filter((x) => x === op || o.ops.includes(x)) })))
  const allOff = !ok({ all: !o.all })
  // Say why only when the depth is what greys a choice out, not the size of the deal
  const limited = countOff.some(Boolean) || BIG_CHOICES.some((b, i) => bigOff[i] && b <= mostBig(o.count)) || opOff.some((off, i) => off && !(o.ops.length === 1 && o.ops[0] === OPS[i])) || allOff
  const [lo, hi] = TARGET[depth]

  return (
    <>
      <Choice
        legend={t('tide.count')}
        value={String(o.count)}
        onChange={(v) => set({ count: Number(v) as TideOptions['count'] })}
        options={COUNT_CHOICES.map((n, i) => ({ value: String(n), label: String(n), disabled: countOff[i] }))}
      />
      <Choice
        legend={t('tide.big')}
        hint={t('tide.bigHint')}
        value={String(o.big)}
        onChange={(v) => set({ big: Number(v) as Big })}
        options={BIG_CHOICES.map((b, i) => ({ value: String(b), label: String(b), disabled: bigOff[i] }))}
      />
      <Toggles<Op>
        legend={t('tide.ops')}
        hint={limited ? t('tide.limited', { lo, hi }) : undefined}
        value={o.ops}
        onChange={(next) => next.length > 0 && set({ ops: next })}
        options={OPS.map((op, i) => ({
          value: op,
          mark: SIGN[op],
          label: t(`iceberg.op.${op}`),
          tone: `var(--op-${op}-ui)`,
          disabled: opOff[i],
        }))}
      />
      <SwitchRow label={t('tide.all')} hint={t('tide.allHint')} checked={o.all} disabled={allOff} onChange={(all) => set({ all })} />
      <Choice
        legend={t('tide.time')}
        value={String(o.time)}
        onChange={(v) => set({ time: Number(v) as TideOptions['time'] })}
        options={TIME_CHOICES.map((s) => ({ value: String(s), label: String(s) }))}
      />
    </>
  )
}
