import { DEFAULT_ROUNDS, ROUND_CHOICES } from './iceberg-sum/logic'

/** Games that have their own board. Every other game still plays on the placeholder board */
export interface BoardInfo {
  /** Match lengths players can pick, in rounds */
  rounds: readonly number[]
  defaultRounds: number
}

const BOARDS: Record<string, BoardInfo> = {
  'iceberg-sum': { rounds: ROUND_CHOICES, defaultRounds: DEFAULT_ROUNDS },
}

export const boardFor = (slug: string): BoardInfo | null => BOARDS[slug] ?? null
