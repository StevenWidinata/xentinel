import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, OPS, ROUND_CHOICES, SIGN, opsKey, readOps } from './logic'
import { IcebergOptions } from './Options'
import { LocalRound } from './LocalRound'
import { RoomRound } from './RoomRound'
import { firstBoard } from './room'

export const icebergSum: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['ops'],
  readOptions: (raw) => ({ ops: opsKey(readOps(raw?.ops)) }),
  scoreTag: (o) => opsKey(readOps(o.ops)),
  summary: (o) => {
    const ops = readOps(o.ops)
    return OPS.filter((op) => ops.includes(op))
      .map((op) => (op === 'sq' ? 'x²' : SIGN[op]))
      .join(' ')
  },
  Options: IcebergOptions,
  Local: LocalRound,
  Room: RoomRound,
  firstBoard,
}
