/*
  The games that have their own board, by slug. The rest still open the placeholder board.
  Kept apart from the board registry so the library and game pages can mark which games
  are built without loading every board; built.test.ts keeps the two in step.
*/
const BUILT = new Set([
  'iceberg-sum',
  'buzz-rush',
  'card-current',
  'cipher-sums',
  'flicker-field',
  'fold-lines',
  'spin-floe',
  'target-tide',
  'sum-lattice',
  'star-trace',
  'hidden-floes',
  'glint-grid',
  'three-views',
  'snapshot',
  'ghost-maze',
  'shard-rush',
  'dossier',
  'echo-count',
  'vault-run',
  'floe-gambit',
  'long-swim',
  'star-siege',
])

export const isBuilt = (slug: string) => BUILT.has(slug)
