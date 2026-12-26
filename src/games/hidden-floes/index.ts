import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readFloeOptions, writeFloeOptions } from './logic'
import { FloeOptions } from './Options'
import { firstBoard } from './room'

export const hiddenFloes: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeFloeOptions(readFloeOptions(raw)),
  // "30": the seconds to rebuild
  scoreTag: (raw) => String(readFloeOptions(raw).time),
  summary: (raw, t) => t('floes.summary', { s: readFloeOptions(raw).time }),
  Options: FloeOptions,
  Local: part(() => import('./LocalRound').then((m) => m.FloesRound)),
  Room: part(() => import('./RoomRound').then((m) => m.FloesRoomRound)),
  firstBoard,
}
