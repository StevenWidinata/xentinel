import type { BoardInfo } from './types'
import { buzzRush } from './buzz-rush'
import { cardCurrent } from './card-current'
import { cipherSums } from './cipher-sums'
import { dossier } from './dossier'
import { echoCount } from './echo-count'
import { flickerField } from './flicker-field'
import { floeGambit } from './floe-gambit'
import { longSwim } from './long-swim'
import { foldLines } from './fold-lines'
import { ghostMaze } from './ghost-maze'
import { glintGrid } from './glint-grid'
import { hiddenFloes } from './hidden-floes'
import { icebergSum } from './iceberg-sum'
import { shardRush } from './shard-rush'
import { snapshot } from './snapshot'
import { spinFloe } from './spin-floe'
import { threeViews } from './three-views'
import { starSiege } from './star-siege'
import { starTrace } from './star-trace'
import { sumLattice } from './sum-lattice'
import { targetTide } from './target-tide'
import { vaultRun } from './vault-run'

/** Games that have their own board. Every other game still plays on the placeholder board */
const BOARDS: Record<string, BoardInfo> = {
  'iceberg-sum': icebergSum,
  'buzz-rush': buzzRush,
  'card-current': cardCurrent,
  'cipher-sums': cipherSums,
  'flicker-field': flickerField,
  'fold-lines': foldLines,
  'spin-floe': spinFloe,
  'target-tide': targetTide,
  'sum-lattice': sumLattice,
  'star-trace': starTrace,
  'hidden-floes': hiddenFloes,
  'glint-grid': glintGrid,
  'three-views': threeViews,
  'ghost-maze': ghostMaze,
  'shard-rush': shardRush,
  snapshot,
  dossier,
  'echo-count': echoCount,
  'vault-run': vaultRun,
  'floe-gambit': floeGambit,
  'long-swim': longSwim,
  'star-siege': starSiege,
}

export const boardFor = (slug: string): BoardInfo | null => BOARDS[slug] ?? null

/** A board that also plays in a room; the others use the room's buzzer board there */
export const roomBoardFor = (slug: string): (BoardInfo & Required<Pick<BoardInfo, 'Room' | 'firstBoard'>>) | null => {
  const b = BOARDS[slug]
  return b?.Room && b.firstBoard ? (b as BoardInfo & Required<Pick<BoardInfo, 'Room' | 'firstBoard'>>) : null
}

export type { BoardInfo, GameOptions } from './types'
