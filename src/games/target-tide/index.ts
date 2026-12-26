import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, OPS, ROUND_CHOICES, SIGN, opsKey, playable, readTideOptions, writeTideOptions } from './logic'
import { TideOptions } from './Options'
import { firstBoard } from './room'

export const targetTide: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['n', 'big', 'ops', 'all', 'time'],
  readOptions: (raw, depth) => {
    const o = readTideOptions(raw)
    return writeTideOptions(depth ? playable(depth, o) : o)
  },
  // "6-1-asmd-60", with "-e" when every number has to be used
  scoreTag: (raw) => {
    const o = readTideOptions(raw)
    return `${o.count}-${o.big}-${opsKey(o.ops)}-${o.time}${o.all ? '-e' : ''}`
  },
  summary: (raw, t) => {
    const o = readTideOptions(raw)
    const ops = OPS.filter((op) => o.ops.includes(op))
      .map((op) => SIGN[op])
      .join(' ')
    return t(o.all ? 'tide.summaryAll' : 'tide.summary', { n: o.count, big: o.big, ops, s: o.time })
  },
  Options: TideOptions,
  Local: part(() => import('./LocalRound').then((m) => m.TideRound)),
  Room: part(() => import('./RoomRound').then((m) => m.TideRoomRound)),
  firstBoard,
}
