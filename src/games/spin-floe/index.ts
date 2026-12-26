import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readSpinOptions } from './logic'
import { SpinOptions } from './Options'
import { firstBoard } from './room'

export const spinFloe: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['per', 'answer'],
  readOptions: (raw) => {
    const o = readSpinOptions(raw)
    return { per: String(o.per), answer: o.answer }
  },
  scoreTag: (o) => {
    const { per, answer } = readSpinOptions(o)
    return `${per}${answer === 'total' ? 't' : 'f'}`
  },
  summary: (o, t) => {
    const { per, answer } = readSpinOptions(o)
    return t(answer === 'total' ? 'cube.summaryTotal' : 'cube.summaryFace', { n: per })
  },
  Options: SpinOptions,
  Local: part(() => import('./LocalRound').then((m) => m.SpinRound)),
  Room: part(() => import('./RoomRound').then((m) => m.SpinRoomRound)),
  firstBoard,
}
