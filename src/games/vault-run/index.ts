import type { BoardInfo } from '../types'
import { VaultRound } from './LocalRound'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readVaultOptions, writeVaultOptions } from './logic'
import { VaultRunOptions } from './Options'
import { VaultRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const vaultRun: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['locks', 'time'],
  readOptions: (raw) => writeVaultOptions(readVaultOptions(raw)),
  // Locks and minutes: "6-15"
  scoreTag: (raw) => {
    const o = readVaultOptions(raw)
    return `${o.locks}-${o.time}`
  },
  summary: (raw, t) => t('vault.summary', { n: readVaultOptions(raw).locks, m: readVaultOptions(raw).time }),
  Options: VaultRunOptions,
  Local: VaultRound,
  Room: VaultRoomRound,
  firstBoard,
  teams: true,
}
