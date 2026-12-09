import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, kindsKey, readFoldOptions, writeFoldOptions } from './logic'
import { FoldOptions } from './Options'
import { FoldRound } from './LocalRound'
import { FoldRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const foldLines: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['kinds', 'time'],
  readOptions: (raw) => writeFoldOptions(readFoldOptions(raw)),
  // "otpc-15": the kinds asked, and the seconds to answer
  scoreTag: (raw) => {
    const o = readFoldOptions(raw)
    return `${kindsKey(o.kinds)}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readFoldOptions(raw)
    const kinds = o.kinds.length === 4 ? t('fold.allKinds') : o.kinds.map((k) => t(`fold.kind.${k}`).toLocaleLowerCase()).join(', ')
    return t('fold.summary', { kinds, s: o.time })
  },
  Options: FoldOptions,
  Local: FoldRound,
  Room: FoldRoomRound,
  firstBoard,
}
