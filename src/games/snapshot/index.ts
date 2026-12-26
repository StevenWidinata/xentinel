import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, TURN_MS } from './logic'
import { firstBoard } from './room'

/** Snapshot has no choices of its own: depth sets the harbour, and the rounds are the most scenes a match can run to */
const NoOptions = () => null

export const snapshot: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: [],
  readOptions: () => ({}),
  scoreTag: () => '',
  summary: (_raw, t) => t('snap.summary', { s: TURN_MS / 1000 }),
  Options: NoOptions,
  Room: part(() => import('./RoomRound').then((m) => m.SnapshotRoomRound)),
  firstBoard,
}
