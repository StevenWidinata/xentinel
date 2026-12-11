import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readViewsOptions, writeViewsOptions } from './logic'
import { ViewsOptions } from './Options'
import { ViewsRound } from './LocalRound'
import { ViewsRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const threeViews: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeViewsOptions(readViewsOptions(raw)),
  // "60": the seconds to build
  scoreTag: (raw) => String(readViewsOptions(raw).time),
  summary: (raw, t) => t('views.summary', { s: readViewsOptions(raw).time }),
  Options: ViewsOptions,
  Local: ViewsRound,
  Room: ViewsRoomRound,
  firstBoard,
}
