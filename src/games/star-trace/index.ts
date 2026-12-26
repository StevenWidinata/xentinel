import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readTraceOptions, writeTraceOptions } from './logic'
import { TraceOptions } from './Options'
import { firstBoard } from './room'

export const starTrace: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['lives'],
  readOptions: (raw) => writeTraceOptions(readTraceOptions(raw)),
  // "chain-3": the lives a run has. The "chain" keeps old best scores from the first version apart
  scoreTag: (raw) => `chain-${readTraceOptions(raw).lives}`,
  summary: (raw, t) => t('trace.summary', { n: readTraceOptions(raw).lives }),
  Options: TraceOptions,
  Local: part(() => import('./LocalRound').then((m) => m.TraceRound)),
  Room: part(() => import('./RoomRound').then((m) => m.TraceRoomRound)),
  firstBoard,
}
