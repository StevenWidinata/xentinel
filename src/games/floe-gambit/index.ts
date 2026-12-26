import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, kindsKey, readGambitOptions, writeGambitOptions } from './logic'
import { GambitOptions } from './Options'
import { KINDS } from './questions'
import { firstBoard } from './room'

export const floeGambit: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['kinds', 'time'],
  readOptions: (raw) => writeGambitOptions(readGambitOptions(raw)),
  // Kinds and seconds: "tcgb-30"
  scoreTag: (raw) => {
    const o = readGambitOptions(raw)
    return `${kindsKey(o.kinds)}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readGambitOptions(raw)
    return t('gambit.summary', { kinds: o.kinds.length === KINDS.length ? t('fold.allKinds') : o.kinds.map((k) => t(`gambit.kind.${k}`)).join(', '), s: o.time })
  },
  Options: GambitOptions,
  Local: part(() => import('./LocalRound').then((m) => m.GambitRound)),
  Room: part(() => import('./RoomRound').then((m) => m.GambitRoomRound)),
  firstBoard,
}
