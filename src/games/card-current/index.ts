import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readCurrentOptions, writeCurrentOptions } from './logic'
import { CurrentOptions } from './Options'
import { CurrentRound } from './LocalRound'
import { CurrentRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const cardCurrent: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeCurrentOptions(readCurrentOptions(raw)),
  // "90": the seconds to rebuild
  scoreTag: (raw) => String(readCurrentOptions(raw).time),
  summary: (raw, t) => t('current.summary', { s: readCurrentOptions(raw).time }),
  Options: CurrentOptions,
  Local: CurrentRound,
  Room: CurrentRoomRound,
  firstBoard,
}
