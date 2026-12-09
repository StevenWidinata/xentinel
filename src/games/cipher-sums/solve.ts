import { useCallback, useMemo, useState } from 'react'
import { play } from '../../lib/sound'
import { CHAIN, checkSum, lettersOf, place, type Chain, type CipherSum, type ColumnState, type Guess } from './logic'

/*
  A chain being cracked: the sum in front of the player, the digits put on its letters,
  the letter the next digit goes on, and the columns the last check marked. A sum that
  checks out locks its letters and the next sum comes up with them already known.
*/

export type CheckResult = 'solved' | 'wrong' | 'unfilled'

export interface Solve {
  /** The sum being cracked; CHAIN once all of them are */
  index: number
  sum: CipherSum
  guess: Guess
  /** Letters cracked in earlier sums: they keep their digits */
  locked: ReadonlySet<string>
  /** The sum's letters still to crack, in reading order */
  open: string[]
  selected: string | null
  /** What the last check found, column by column from the right; cleared by the next change */
  marks: ColumnState[] | null
  filled: boolean
  select: (letter: string) => void
  put: (digit: number) => void
  clear: () => void
  /** Moves the selection to the next or previous open letter, coming round at the ends */
  move: (step: 1 | -1) => void
  check: () => CheckResult
  /** Clears every digit put on this sum's open letters */
  reset: () => void
}

/** The letters known before a sum: every letter of the sums cracked before it */
export function lockedBefore(chain: Chain, index: number): Set<string> {
  return new Set(chain.sums.slice(0, index).flatMap(lettersOf))
}

/** The key's digits for a set of letters */
const known = (chain: Chain, letters: Iterable<string>): Guess => Object.fromEntries([...letters].map((l) => [l, chain.key[l]]))

/** A chain to crack; onSolved hears each sum's index the moment it checks out */
export function useSolve(chain: Chain): Solve {
  const [index, setIndex] = useState(0)
  const locked = useMemo(() => lockedBefore(chain, index), [chain, index])
  const sum = chain.sums[Math.min(index, CHAIN - 1)]
  const open = useMemo(() => (index < CHAIN ? lettersOf(sum).filter((l) => !locked.has(l)) : []), [sum, locked, index])
  const [guess, setGuess] = useState<Guess>({})
  const [selected, setSelected] = useState<string | null>(() => lettersOf(chain.sums[0])[0] ?? null)
  const [marks, setMarks] = useState<ColumnState[] | null>(null)
  const filled = index < CHAIN && lettersOf(sum).every((l) => guess[l] !== undefined)

  const select = useCallback((letter: string) => {
    if (open.includes(letter)) setSelected(letter)
  }, [open])

  const put = (digit: number) => {
    if (selected === null || !open.includes(selected)) return
    const next = place(guess, locked, selected, digit)
    if (next[selected] !== digit) return
    setGuess(next)
    setMarks(null)
    play('tap')
    // On to the next letter still without a digit, so a sum can be typed in one go
    const from = open.indexOf(selected)
    const after = [...open.slice(from + 1), ...open.slice(0, from)].find((l) => next[l] === undefined)
    if (after) setSelected(after)
  }

  const clear = () => {
    if (selected === null || guess[selected] === undefined) return
    setGuess(place(guess, locked, selected, null))
    setMarks(null)
  }

  const move = (step: 1 | -1) => {
    if (!open.length) return
    const at = selected === null ? -1 : open.indexOf(selected)
    setSelected(open[(at + step + open.length) % open.length])
  }

  const check = (): CheckResult => {
    if (!filled) return 'unfilled'
    const result = checkSum(sum, guess)
    if (!result.solved) {
      setMarks(result.columns)
      return 'wrong'
    }
    // The sum's letters lock with the key's digits, and the next sum comes up
    const nextIndex = index + 1
    const nextLocked = lockedBefore(chain, nextIndex)
    setGuess(known(chain, nextLocked))
    setMarks(null)
    setIndex(nextIndex)
    setSelected(nextIndex < CHAIN ? (lettersOf(chain.sums[nextIndex]).find((l) => !nextLocked.has(l)) ?? null) : null)
    return 'solved'
  }

  const reset = useCallback(() => {
    setGuess(known(chain, locked))
    setMarks(null)
    setSelected(open[0] ?? null)
  }, [chain, locked, open])

  return { index, sum, guess, locked, open, selected, marks, filled, select, put, clear, move, check, reset }
}
