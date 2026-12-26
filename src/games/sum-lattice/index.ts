import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readLatticeOptions, writeLatticeOptions } from './logic'
import { LatticeOptions } from './Options'
import { firstBoard } from './room'

export const sumLattice: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeLatticeOptions(readLatticeOptions(raw)),
  // "90": the seconds per round
  scoreTag: (raw) => String(readLatticeOptions(raw).time),
  summary: (raw, t) => t('lattice.summary', { s: readLatticeOptions(raw).time }),
  Options: LatticeOptions,
  Local: part(() => import('./LocalRound').then((m) => m.LatticeRound)),
  Room: part(() => import('./RoomRound').then((m) => m.LatticeRoomRound)),
  firstBoard,
}
