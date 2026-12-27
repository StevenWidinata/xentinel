import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readViewsOptions, writeViewsOptions } from './logic'
import { ViewsOptions } from './Options'
import { firstBoard } from './room'

export const threeViews: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw, depth) => writeViewsOptions(readViewsOptions(raw, depth)),
  // "60": the seconds to build
  scoreTag: (raw) => String(readViewsOptions(raw).time),
  summary: (raw, t) => t('views.summary', { s: readViewsOptions(raw).time }),
  Options: ViewsOptions,
  Local: part(() => import('./LocalRound').then((m) => m.ViewsRound)),
  Room: part(() => import('./RoomRound').then((m) => m.ViewsRoomRound)),
  firstBoard,
}
