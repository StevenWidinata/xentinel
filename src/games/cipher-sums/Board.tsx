import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { Eraser, RotateCcw } from 'lucide-react'
import { Keycap } from '../../components/ui/Controls'
import { useT } from '../../i18n'
import { CHAIN, solveLine, widthOf, writeSum, type Chain, type ColumnState, type Guess } from './logic'
import type { Solve } from './solve'
import './CipherSums.css'

/*
  The Cipher Sums board: the digits float on the hazy sky at the waterline as ice keys,
  and the sum is cut into the water below as blocks of ice, one column per place, the
  way it would be written out by hand. A block shows its letter until it gets a digit.
  A column that doesn't add up at a check runs red from top to bottom.
*/

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]

/** What the sea shows when nobody is cracking it live */
export interface Still {
  index: number
  guess: Guess
  locked: ReadonlySet<string>
  marks: ColumnState[] | null
}

interface SeaProps {
  chain: Chain
  solve: Solve | null
  still?: Still
  /** Everything but the sky goes under while the game is paused */
  hidden?: boolean
}

export function CipherSea({ chain, solve, still, hidden }: SeaProps) {
  const t = useT()
  const live = !!solve
  const view = solve ?? still ?? { index: 0, guess: {}, locked: new Set<string>(), marks: null }
  const index = Math.min(view.index, CHAIN - 1)
  const sum = chain.sums[index]
  const { guess, locked, marks } = view
  const selected = solve?.selected ?? null
  const tileRefs = useRef(new Map<string, HTMLButtonElement>())

  // Digits, clearing, moving and checking from the keyboard. No letter keys: P pauses, and letters are what the sums are made of
  useEffect(() => {
    if (!solve) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault()
        solve.put(Number(e.key))
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        solve.clear()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault()
        solve.move(1)
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        solve.move(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Keyboard focus follows the selection while it is on the sum
  useEffect(() => {
    if (selected === null) return
    const focused = document.activeElement
    const target = tileRefs.current.get(selected)
    if (focused instanceof HTMLElement && focused.closest('.cip-sum') && focused !== target) target?.focus({ preventScroll: true })
  }, [selected])

  const width = widthOf(sum)
  const rows = [...sum.terms, sum.result]
  const ruleRow = sum.terms.length + 1
  // Who holds each digit: a cracked letter, or one with a guess on it
  const holder = new Map(Object.entries(guess).map(([l, d]) => [d, l]))
  const cracked = [...locked].sort()
  const firstTile = new Set<string>()

  return (
    <div className="cip-sea" data-live={live || undefined}>
      <div className="cip-sky">
        <div className="cip-tray" role="group" aria-label={t('cipher.digits')}>
          {DIGITS.map((d) => {
            const on = holder.get(d)
            const fixed = on !== undefined && locked.has(on)
            return (
              <span key={d} className="cip-tray-slot">
                <button
                  type="button"
                  className="cip-digit"
                  data-used={on !== undefined || undefined}
                  data-fixed={fixed || undefined}
                  aria-label={fixed ? t('cipher.digitCracked', { d, l: on }) : on !== undefined ? t('cipher.digitOn', { d, l: on }) : String(d)}
                  aria-disabled={!live || selected === null || fixed || undefined}
                  tabIndex={live ? 0 : -1}
                  onClick={() => live && !fixed && solve.put(d)}
                >
                  <span translate="no">{d}</span>
                </button>
              </span>
            )
          })}
        </div>
      </div>
      <div className="cip-sun" aria-hidden="true" />
      <div className="cip-water">
        {hidden ? (
          <p className="cip-hidden">{t('cipher.hidden')}</p>
        ) : (
          <>
            <div className="cip-head">
              <p className="cip-step">{t('cipher.step', { n: index + 1, total: CHAIN })}</p>
              {cracked.length > 0 && (
                <p className="cip-known" translate="no">
                  <span className="visually-hidden">{t('cipher.known')} </span>
                  {cracked.map((l) => (
                    <span key={l} className="cip-known-pair">
                      {l}
                      <b>{guess[l] ?? chain.key[l]}</b>
                    </span>
                  ))}
                </p>
              )}
            </div>
            <div
              className="cip-sum"
              role="group"
              aria-label={t('cipher.sumIs', { sum: writeSum(sum) })}
              style={{ '--cols': width, '--terms': sum.terms.length } as CSSProperties}
            >
              {marks?.map((state, col) =>
                state === 'open' ? null : (
                  <span key={`m${col}`} className="cip-mark" data-state={state} style={{ gridColumn: width + 1 - col, gridRow: `1 / ${rows.length + 2}` }} aria-hidden="true" />
                ),
              )}
              {rows.map((word, r) => {
                const row = r < sum.terms.length ? r + 1 : ruleRow + 1
                return word.split('').map((letter, i) => {
                  const col = width - word.length + i + 2
                  const digit = guess[letter]
                  const isLocked = locked.has(letter)
                  const first = !firstTile.has(letter)
                  firstTile.add(letter)
                  const label = isLocked
                    ? t('cipher.tileCracked', { l: letter, d: digit ?? chain.key[letter] })
                    : digit !== undefined
                      ? t('cipher.tileGuess', { l: letter, d: digit })
                      : t('cipher.tileEmpty', { l: letter })
                  return (
                    <button
                      key={`${r}-${i}`}
                      ref={(el) => {
                        if (first && el) tileRefs.current.set(letter, el)
                      }}
                      type="button"
                      className="cip-tile"
                      style={{ gridRow: row, gridColumn: col }}
                      data-locked={isLocked || undefined}
                      data-filled={(digit !== undefined && !isLocked) || undefined}
                      data-picked={(live && selected === letter) || undefined}
                      aria-pressed={live && !isLocked ? selected === letter : undefined}
                      aria-disabled={!live || isLocked || undefined}
                      aria-label={label}
                      tabIndex={live && !isLocked && first && (selected === letter || (selected === null && letter === solve?.open[0])) ? 0 : -1}
                      onClick={() => live && !isLocked && solve.select(letter)}
                    >
                      {digit !== undefined || isLocked ? (
                        <>
                          <span className="cip-tile-d" translate="no">
                            {digit ?? chain.key[letter]}
                          </span>
                          <span className="cip-tile-l" translate="no">
                            {letter}
                          </span>
                        </>
                      ) : (
                        <span className="cip-tile-big" translate="no">
                          {letter}
                        </span>
                      )}
                    </button>
                  )
                })
              })}
              <span className="cip-op" style={{ gridRow: sum.terms.length, gridColumn: 1 }} aria-hidden="true">
                {sum.op === 'add' ? '+' : '−'}
              </span>
              <span className="cip-rule" style={{ gridRow: ruleRow, gridColumn: `1 / ${width + 2}` }} aria-hidden="true" />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ---------- Cracking: clear, start over, check and the keys ---------- */

export function SolveBar({ solve, onCheck, children }: { solve: Solve; onCheck: () => void; children?: ReactNode }) {
  const t = useT()
  const { selected, guess, marks, filled, open, locked } = solve
  const off = marks?.filter((m) => m === 'off').length ?? 0
  const left = open.filter((l) => guess[l] === undefined).length

  // The button lets go of the keyboard, or an Enter right after typing digits again would press it, not check them
  const letGo = (then: () => void) => (e: { currentTarget: HTMLElement }) => {
    e.currentTarget.blur()
    then()
  }

  // Enter checks once every letter has a digit
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return
      // A letter on the sum is a button too, but Enter on it checks rather than picking it again
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, dialog') || (target.closest('button') && !target.closest('.cip-sum'))) return
      if (!filled) return
      e.preventDefault()
      onCheck()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const status = marks
    ? off === 1
      ? t('cipher.offOne')
      : t('cipher.offMany', { n: off })
    : filled
      ? t('cipher.ready')
      : selected === null
        ? t('cipher.pickLetter')
        : t('cipher.pickDigit', { l: selected, n: left })

  return (
    <div className="cip-solve">
      <p className="cip-status" role="status" data-off={marks ? '' : undefined}>
        {status}
      </p>
      <div className="cip-tools">
        <button type="button" className="btn btn-primary cip-check" onClick={onCheck} disabled={!filled}>
          {t('cipher.check')}
        </button>
        <button type="button" className="btn btn-quiet cip-tool" onClick={letGo(solve.clear)} disabled={selected === null || guess[selected] === undefined}>
          <Eraser aria-hidden="true" />
          {t('cipher.clear')}
        </button>
        <button type="button" className="btn btn-quiet cip-tool" onClick={letGo(solve.reset)} disabled={!open.some((l) => guess[l] !== undefined && !locked.has(l))}>
          <RotateCcw aria-hidden="true" />
          {t('cipher.reset')}
        </button>
        {children}
      </div>
      <p className="cip-keys">
        <Keycap>0</Keycap>–<Keycap>9</Keycap> {t('cipher.keyPlace')} <Keycap>←</Keycap>
        <Keycap>→</Keycap> {t('cipher.keyMove')} <Keycap>⌫</Keycap> {t('cipher.keyClear')} <Keycap>↵</Keycap> {t('cipher.keyCheck')}
      </p>
    </div>
  )
}

/* ---------- The chain, cracked, for the reveal ---------- */

export function ChainList({ chain, by, title }: { chain: Chain; by: (index: number) => string | null; title: string }) {
  const t = useT()
  return (
    <div className="cip-chain">
      <p className="cip-chain-title">{title}</p>
      <ol>
        {chain.sums.map((s, i) => {
          const who = by(i)
          return (
            <li key={i} data-cracked={who !== null || undefined}>
              <span className="cip-chain-letters" translate="no">
                {writeSum(s)}
              </span>
              <span className="cip-chain-digits" translate="no">
                {solveLine(s, chain.key)}
              </span>
              <span className="cip-chain-who">{who ?? t('cipher.notCracked')}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/* ---------- A room's reveal: most cracked first, quickest among equals ---------- */

export interface RankRow {
  id: string
  name: string
  cracked: number
  points: number
  ms: number | null
}

export function Ranking({ rows, me }: { rows: RankRow[]; me: string }) {
  const t = useT()
  return (
    <div className="cip-ranking">
      <p className="cip-chain-title">{t('cipher.ranking')}</p>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} className="cip-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
            <span className="cip-rank-n" aria-hidden="true">
              {r.cracked > 0 ? i + 1 : ''}
            </span>
            <span className="cip-rank-name">{r.id === me ? t('cipher.youName', { name: r.name }) : r.name}</span>
            <span className="cip-rank-how">
              {r.cracked > 0 ? t('cipher.rankCracked', { k: r.cracked, total: CHAIN, s: ((r.ms ?? 0) / 1000).toFixed(1) }) : t('cipher.rankNone')}
            </span>
            <span className="cip-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
