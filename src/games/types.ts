import type { ComponentType } from 'react'
import type { PipPose } from '../components/Pip'
import type { useT } from '../i18n'
import type { useRoom } from '../rooms/useRoom'
import type { RoomState } from '../rooms/protocol'
import type { Depth } from '../store/settings'

/* What every game with its own board hands the play screen and the rooms */

/** A game's own setup choices, by id; every value is a short string so it fits a URL and a room */
export type GameOptions = Record<string, string>

/** One round on this phone, for one player. The match mounts a fresh one for every round */
export interface LocalRoundProps {
  depth: Depth
  options: GameOptions
  /** Right answers in a row so far, counting this round once it is scored */
  streak: number
  last: boolean
  paused: boolean
  onPoint: (points: number) => void
  /** A wrong answer, or a round that ran out; one that came close can still score, but ends the streak */
  onWrong: (points?: number) => void
  onNext: () => void
}

export interface PipLine {
  text: string
  key: string
  pose: PipPose
}

export type Room = ReturnType<typeof useRoom>

export interface RoomRoundProps {
  room: Room
  onPip: (line: PipLine) => void
}

export interface OptionsProps {
  options: GameOptions
  /** Some choices only work at some depths */
  depth: Depth
  onChange: (id: string, value: string) => void
}

/** A component that downloads on its own; see part.ts */
export type Part<P extends object> = ComponentType<P> & { preload: () => void }

export interface BoardInfo {
  /** Match lengths players can pick, in rounds */
  rounds: readonly number[]
  defaultRounds: number
  /** The ids of the game's own choices, as URL params and room keys */
  optionIds: readonly string[]
  /** Fills in defaults and drops anything unreadable, from a URL or a room; with a depth, also anything that can't play at it */
  readOptions: (raw: Partial<Record<string, string | null>> | undefined, depth?: Depth) => GameOptions
  /** Part of the best-score key, so different choices never compete with each other */
  scoreTag: (options: GameOptions) => string
  /** A short line naming the choices, for the lobby and the results */
  summary: (options: GameOptions, t: ReturnType<typeof useT>) => string
  /** The setup controls for the game's own choices */
  Options: ComponentType<OptionsProps>
  /** Games played only in rooms, such as Buzz Rush, leave this out */
  Local?: Part<LocalRoundProps>
  Room: Part<RoomRoundProps>
  /** A room's shared board as a match starts */
  firstBoard: () => unknown
  /** Races two teams in a room, from four players up; everyone on a team scores the same */
  teams?: true
  /** What everyone's score starts at in a room; 0 when left out */
  startScore?: number
  /** What a room's scores count, when it isn't points */
  scoreIn?: 'stars' | 'answers'
  /** Who placed where in a room, first place first, when that isn't simply the score */
  order?: (state: RoomState) => string[]
}
