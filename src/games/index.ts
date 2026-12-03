import type { BoardInfo } from './types'
import { icebergSum } from './iceberg-sum'

/** Games that have their own board. Every other game still plays on the placeholder board */
const BOARDS: Record<string, BoardInfo> = {
  'iceberg-sum': icebergSum,
}

export const boardFor = (slug: string): BoardInfo | null => BOARDS[slug] ?? null

export type { BoardInfo, GameOptions } from './types'
