import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readGlintOptions, writeGlintOptions } from './logic'
import { GlintOptions } from './Options'
import { GlintRound } from './LocalRound'
import { GlintRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const glintGrid: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time', 'questions'],
  readOptions: (raw) => writeGlintOptions(readGlintOptions(raw)),
  // "60/3": seconds to place, then questions per round
  scoreTag: (raw) => {
    const o = readGlintOptions(raw)
    return `${o.time}/${o.questions}`
  },
  summary: (raw, t) => {
    const o = readGlintOptions(raw)
    return t('glint.summary', { s: o.time, q: o.questions })
  },
  Options: GlintOptions,
  Local: GlintRound,
  Room: GlintRoomRound,
  firstBoard,
}
