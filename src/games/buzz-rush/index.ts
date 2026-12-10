import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, kindsKey, readBuzzOptions, writeBuzzOptions } from './logic'
import { BuzzOptions } from './Options'
import { BuzzRound } from './LocalRound'
import { BuzzRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const buzzRush: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['kinds', 'time'],
  readOptions: (raw) => writeBuzzOptions(readBuzzOptions(raw)),
  // "mfls-15": the kinds asked, and the seconds to buzz
  scoreTag: (raw) => {
    const o = readBuzzOptions(raw)
    return `${kindsKey(o.kinds)}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readBuzzOptions(raw)
    const kinds = o.kinds.length === 4 ? t('buzz.allKinds') : o.kinds.map((k) => t(`buzz.kind.${k}`).toLocaleLowerCase()).join(', ')
    return t('buzz.summary', { kinds, s: o.time })
  },
  Options: BuzzOptions,
  Local: BuzzRound,
  Room: BuzzRoomRound,
  firstBoard,
}
