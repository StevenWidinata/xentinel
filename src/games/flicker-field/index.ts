import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readFieldOptions, writeFieldOptions } from './logic'
import { FieldOptionsForm } from './Options'
import { firstBoard } from './room'

export const flickerField: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['size', 'flicker', 'time'],
  readOptions: (raw) => writeFieldOptions(readFieldOptions(raw)),
  // "4-half-60"
  scoreTag: (raw) => {
    const o = readFieldOptions(raw)
    return `${o.size}-${o.flicker}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readFieldOptions(raw)
    return t('flicker.summary', { size: o.size, share: t(`flicker.share.${o.flicker}`).toLocaleLowerCase(), s: o.time })
  },
  Options: FieldOptionsForm,
  Local: part(() => import('./LocalRound').then((m) => m.FieldRound)),
  Room: part(() => import('./RoomRound').then((m) => m.FieldRoomRound)),
  firstBoard,
}
