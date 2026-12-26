import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readShardOptions, writeShardOptions } from './logic'
import { ShardOptions } from './Options'
import { firstBoard } from './room'

export const shardRush: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeShardOptions(readShardOptions(raw)),
  // "90": the seconds to fill the frame
  scoreTag: (raw) => String(readShardOptions(raw).time),
  summary: (raw, t) => t('shards.summary', { s: readShardOptions(raw).time }),
  Options: ShardOptions,
  Local: part(() => import('./LocalRound').then((m) => m.ShardRound)),
  Room: part(() => import('./RoomRound').then((m) => m.ShardRoomRound)),
  firstBoard,
}
