import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readCipherOptions, writeCipherOptions } from './logic'
import { CipherOptionsForm } from './Options'
import { CipherRound } from './LocalRound'
import { CipherRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const cipherSums: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['terms', 'sub', 'time'],
  readOptions: (raw) => writeCipherOptions(readCipherOptions(raw)),
  // "2-120", with "-s" when subtraction is on
  scoreTag: (raw) => {
    const o = readCipherOptions(raw)
    return `${o.terms}-${o.time}${o.sub ? '-s' : ''}`
  },
  summary: (raw, t) => {
    const o = readCipherOptions(raw)
    return t(o.sub ? 'cipher.summarySub' : 'cipher.summary', { n: o.terms, s: o.time })
  },
  Options: CipherOptionsForm,
  Local: CipherRound,
  Room: CipherRoomRound,
  firstBoard,
}
