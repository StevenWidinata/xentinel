import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readCipherOptions, writeCipherOptions } from './logic'
import { CipherOptionsForm } from './Options'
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
  Local: part(() => import('./LocalRound').then((m) => m.CipherRound)),
  Room: part(() => import('./RoomRound').then((m) => m.CipherRoomRound)),
  firstBoard,
}
