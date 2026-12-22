import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readMazeOptions, writeMazeOptions } from './logic'
import { MazeOptions } from './Options'
import { MazeRound } from './LocalRound'
import { MazeRoomRound } from './RoomRound'
import { firstBoard } from './room'

export const ghostMaze: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['time'],
  readOptions: (raw) => writeMazeOptions(readMazeOptions(raw)),
  // "60": the seconds to get out
  scoreTag: (raw) => String(readMazeOptions(raw).time),
  summary: (raw, t) => t('maze.summary', { s: readMazeOptions(raw).time }),
  Options: MazeOptions,
  Local: MazeRound,
  Room: MazeRoomRound,
  firstBoard,
}
