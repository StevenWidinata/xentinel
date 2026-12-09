import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readFieldOptions, writeFieldOptions } from './logic'
import { FieldOptionsForm } from './Options'
import { FieldRound } from './LocalRound'
import { FieldRoomRound } from './RoomRound'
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
  Local: FieldRound,
  Room: FieldRoomRound,
  firstBoard,
}
