import type { ComponentType } from 'react'
import type { PipPose } from '../components/Pip'
import type { useT } from '../i18n'
import type { useRoom } from '../rooms/useRoom'
import type { Depth } from '../store/settings'

/* What every game with its own board hands the play screen and the rooms */

/** A game's own setup choices, by id; every value is a short string so it fits a URL and a room */
export type GameOptions = Record<string, string>

export interface LocalPlayer {
  id: string
  name: string
  scarf: string
  key?: string
}

/** One round on this device, solo or a shared device. The match mounts a fresh one for every round */
export interface LocalRoundProps {
  mode: 'solo' | 'device'
  depth: Depth
  options: GameOptions
  /** Right answers in a row so far, per player, counting this round once it is scored */
  streaks: Record<string, number>
  last: boolean
  players: LocalPlayer[]
  /** Who holds the buzzer on a shared device, from the match */
  buzzed: string | null
  lockedOut: string[]
  paused: boolean
  /** Tells the match whether buzzer keys and name taps count right now */
  onBuzzOpen: (open: boolean) => void
  onPoint: (id: string, points: number) => void
  /** A wrong answer; a game that takes points for one, such as Buzz Rush, gives them as a negative penalty */
  onWrong: (id: string, penalty?: number) => void
  /** Takes a player out of the rest of the round without counting a miss, as after a claim that still stands */
  onHold?: (id: string) => void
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
  Local: ComponentType<LocalRoundProps>
  /** Games not yet built for rooms leave these out, and play on the buzzer board in a room */
  Room?: ComponentType<RoomRoundProps>
  /** A room's shared board as a match starts */
  firstBoard?: () => unknown
}
