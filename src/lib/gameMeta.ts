import { Box, Eye, Puzzle, Shuffle, Sigma, Smartphone, User, Users, type LucideIcon } from 'lucide-react'
import type { Game, Group, Mode } from '../data/games'
import { useSettings } from '../store/settings'
import { useT } from '../i18n'

export const GROUP_ICON: Record<Group, LucideIcon> = {
  numeric: Sigma,
  memory: Eye,
  logic: Puzzle,
  spatial: Box,
  mixed: Shuffle,
}

export const MODE_ICON: Record<Mode, LucideIcon> = {
  solo: User,
  device: Users,
  room: Smartphone,
}

export const MODES: Mode[] = ['solo', 'device', 'room']

export function useGameCopy(game: Game) {
  const language = useSettings((s) => s.language)
  return game.copy[language]
}

/** Overall player range across every way the game can be played */
export function playerRange(game: Game): [number, number] {
  let min = Infinity
  let max = 0
  if (game.modes.includes('solo')) {
    min = 1
    max = Math.max(max, 1)
  }
  for (const m of ['device', 'room'] as const) {
    const r = game.players[m]
    if (game.modes.includes(m) && r) {
      min = Math.min(min, r[0])
      max = Math.max(max, r[1])
    }
  }
  return [min, max]
}

export function usePlayersLabel() {
  const t = useT()
  return ([a, b]: [number, number]) =>
    a === b ? (a === 1 ? t('library.soloOnly') : t('library.playersOne', { n: a })) : t('library.players', { a, b })
}

