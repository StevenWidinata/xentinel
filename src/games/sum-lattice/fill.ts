import { useCallback, useMemo, useState } from 'react'
import { play } from '../../lib/sound'
import { CELLS, SIZE, checkGrid, colOf, isSolved, place, rowOf, startGrid, type Check, type Grid, type Puzzle } from './logic'

/*
  A grid being filled in: the digits put in so far and the square the next one goes
  into. Putting a digit in moves straight on to the next empty square.
*/

export interface Fill {
  grid: Grid
  /** The square digits go into */
  selected: number | null
  check: Check
  /** How many digits the player has put in, not counting the placed ones */
  placed: number
  select: (cell: number) => void
  put: (digit: number) => void
  clear: () => void
  /** Moves the selection by rows and columns, skipping placed digits, stopping at the edge */
  move: (rows: number, cols: number) => void
  reset: () => void
}

export const open = (p: Pick<Puzzle, 'givens'>, cell: number) => p.givens[cell] === undefined

/** The next empty square after this one, in reading order, coming round to the top; else null */
function nextEmpty(p: Pick<Puzzle, 'givens'>, grid: readonly number[], from: number): number | null {
  for (let i = 1; i <= CELLS; i++) {
    const c = (from + i) % CELLS
    if (open(p, c) && grid[c] === 0) return c
  }
  return null
}

export const firstOpen = (p: Pick<Puzzle, 'givens'>) => Array.from({ length: CELLS }, (_, i) => i).find((c) => open(p, c)) ?? null

/** A grid to fill in; onSolved hears the grid the moment a digit makes it hit every total */
export function useFill(puzzle: Puzzle, onSolved?: (grid: Grid) => void): Fill {
  const [grid, setGrid] = useState<Grid>(() => startGrid(puzzle))
  const [selected, setSelected] = useState<number | null>(() => firstOpen(puzzle))
  const check = useMemo(() => checkGrid(puzzle, grid), [puzzle, grid])
  const placed = grid.filter((d, i) => d > 0 && open(puzzle, i)).length

  const select = useCallback((cell: number) => open(puzzle, cell) && setSelected(cell), [puzzle])

  const put = (digit: number) => {
    if (selected === null || !open(puzzle, selected)) return
    const next = place(puzzle, grid, selected, digit)
    setGrid(next)
    play('tap')
    if (isSolved(puzzle, next)) onSolved?.(next)
    // Straight on to the next empty square, so a row can be typed in one go
    const after = nextEmpty(puzzle, next, selected)
    if (after !== null) setSelected(after)
  }

  const clear = () => {
    if (selected === null || grid[selected] === 0) return
    setGrid(place(puzzle, grid, selected, 0))
  }

  const move = (rows: number, cols: number) => {
    const from = selected ?? firstOpen(puzzle)
    if (from === null) return
    let r = rowOf(from)
    let c = colOf(from)
    for (;;) {
      r += rows
      c += cols
      if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return
      const cell = r * SIZE + c
      if (open(puzzle, cell)) {
        setSelected(cell)
        return
      }
    }
  }

  const reset = useCallback(() => {
    setGrid(startGrid(puzzle))
    setSelected(firstOpen(puzzle))
  }, [puzzle])

  return { grid, selected, check, placed, select, put, clear, move, reset }
}
