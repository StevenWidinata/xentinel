import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readLatticeOptions, writeLatticeOptions } from './logic'
import { LatticeOptions } from './Options'
import { LatticeRound } from './LocalRound'
import { LatticeRoomRound } from './RoomRound'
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
  Local: LatticeRound,
  Room: LatticeRoomRound,
  firstBoard,
}
