import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readTraceOptions, writeTraceOptions } from './logic'
import { TraceOptions } from './Options'
import { TraceRound } from './LocalRound'
import { TraceRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const starTrace: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeTraceOptions(readTraceOptions(raw)),
  // "20": the seconds to pick and tap
  scoreTag: (raw) => String(readTraceOptions(raw).time),
  summary: (raw, t) => t('trace.summary', { s: readTraceOptions(raw).time }),
  Options: TraceOptions,
  Local: TraceRound,
  Room: TraceRoomRound,
  firstBoard,
}
