import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, KINDS, ROUND_CHOICES, kindsKey, playable, readFoldOptions, writeFoldOptions } from './logic'
import { FoldOptions } from './Options'
import { firstBoard } from './room'

export const foldLines: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['kinds', 'time'],
  readOptions: (raw, depth) => {
    const o = readFoldOptions(raw)
    return writeFoldOptions(depth ? playable(depth, o) : o)
  },
  // "otpc-15": the kinds asked, and the seconds to answer
  scoreTag: (raw) => {
    const o = readFoldOptions(raw)
    return `${kindsKey(o.kinds)}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readFoldOptions(raw)
    const kinds = o.kinds.length === KINDS.length ? t('fold.allKinds') : o.kinds.map((k) => t(`fold.kind.${k}`).toLocaleLowerCase()).join(', ')
    return t('fold.summary', { kinds, s: o.time })
  },
  Options: FoldOptions,
  Local: part(() => import('./LocalRound').then((m) => m.FoldRound)),
  Room: part(() => import('./RoomRound').then((m) => m.FoldRoomRound)),
  firstBoard,
}
