import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, OPS, ROUND_CHOICES, SIGN, opsKey, readCount, readOps } from './logic'
import { IcebergOptions } from './Options'
import { firstBoard } from './room'

export const icebergSum: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['ops', 'count'],
  readOptions: (raw) => {
    const ops = readOps(raw?.ops)
    return { ops: opsKey(ops), count: String(readCount(raw?.count, ops)) }
  },
  // Count first, then the letters: "10asm"
  scoreTag: (o) => {
    const ops = readOps(o.ops)
    return `${readCount(o.count, ops)}${opsKey(ops)}`
  },
  summary: (o, t) => {
    const ops = readOps(o.ops)
    const signs = OPS.filter((op) => ops.includes(op))
      .map((op) => (op === 'sq' ? 'x²' : SIGN[op]))
      .join(' ')
    return t('iceberg.summary', { n: readCount(o.count, ops), ops: signs })
  },
  Options: IcebergOptions,
  Local: part(() => import('./LocalRound').then((m) => m.LocalRound)),
  Room: part(() => import('./RoomRound').then((m) => m.RoomRound)),
  firstBoard,
}
