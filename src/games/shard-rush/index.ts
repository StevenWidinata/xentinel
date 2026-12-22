import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readShardOptions, writeShardOptions } from './logic'
import { ShardOptions } from './Options'
import { ShardRound } from './LocalRound'
import { ShardRoomRound } from './RoomRound'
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
  Local: ShardRound,
  Room: ShardRoomRound,
  firstBoard,
}
