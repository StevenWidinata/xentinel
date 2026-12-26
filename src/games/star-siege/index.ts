import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, PUZZLE_MS, ROUND_CHOICES, START_STARS } from './logic'
import { firstBoard } from './room'

/** Star Siege has no choices of its own: depth sets the puzzles and their clock, and each round is a puzzle */
const NoOptions = () => null

export const starSiege: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: [],
  readOptions: () => ({}),
  scoreTag: () => '',
  summary: (_raw, t) => t('siege.summary', { s: `${PUZZLE_MS.shallow / 1000}–${PUZZLE_MS.deep / 1000}` }),
  Options: NoOptions,
  Room: part(() => import('./RoomRound').then((m) => m.SiegeRoomRound)),
  firstBoard,
  startScore: START_STARS,
  scoreIn: 'stars',
}
