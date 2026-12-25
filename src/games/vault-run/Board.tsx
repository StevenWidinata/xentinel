import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Pip } from '../../components/Pip'
import { useT } from '../../i18n'
import { useSettings } from '../../store/settings'
import type { Lock } from './logic'
import { SYMBOLS, clock, clueText } from './text'
import './VaultRun.css'

/*
  The vault: a round door frozen into a glacier. Each lock is a bolt on its rim; opening
  one draws the bolt in, and with the last one in, the door swings away from the light.
  The dials sit in the middle, the clues beside it.
*/

const isSums = (lock: Lock) => lock.kind === 'pattern' && lock.clues[0].t === 'eq'

/* ---------- The door ---------- */

interface DoorProps {
  locks: number
  opened: number
  /** The door stands open: every bolt is in */
  open: boolean
  jammed: boolean
  children?: ReactNode
}

export function Door({ locks, opened, open, jammed, children }: DoorProps) {
  const t = useT()
  return (
    <div className="vr-wall">
      <svg className="vr-ice" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <path d="M0 0h150L96 118 0 168Z" />
        <path d="M400 0v124l-86-22L262 0Z" />
        <path d="M0 400V292l74 26 52 82Z" />
        <path d="M400 400h-96l28-96 68-44Z" />
      </svg>
      <div className="vr-door" data-open={open || undefined} data-jammed={jammed || undefined}>
        <div className="vr-out" aria-hidden="true">
          <span className="vr-out-sea" />
          {open && (
            <span className="vr-out-pip">
              <Pip pose="cheer" />
            </span>
          )}
        </div>
        <div className="vr-leaf">
          <svg viewBox="0 0 400 400" role="img" aria-label={t('vault.bolts', { n: opened, total: locks })}>
            {Array.from({ length: locks }, (_, i) => (
              <g key={i} transform={`rotate(${(i * 360) / locks} 200 200)`}>
                <rect className="vr-bolt" data-in={i < opened || undefined} data-now={(i === opened && !open) || undefined} x="184" y="4" width="32" height="54" rx="6" />
              </g>
            ))}
            <circle className="vr-steel" cx="200" cy="200" r="172" />
            <circle className="vr-groove" cx="200" cy="200" r="158" />
            {Array.from({ length: 60 }, (_, i) => (
              <path key={i} className="vr-tick" d={`M200 48v${i % 5 ? 6 : 12}`} transform={`rotate(${i * 6} 200 200)`} />
            ))}
            <circle className="vr-face" cx="200" cy="200" r="132" />
          </svg>
          {children && <div className="vr-middle">{children}</div>}
        </div>
      </div>
    </div>
  )
}

/* ---------- The dials ---------- */

interface DialsProps {
  lock: Lock
  values: readonly number[]
  onChange: (next: number[]) => void
  /** Enter on a dial tries the code */
  onTry: () => void
  /** The code is shown, not set: the right one, after time ran out */
  fixed?: boolean
}

const turned = (n: number) => (n + 10) % 10

export function Dials({ lock, values, onChange, onTry, fixed }: DialsProps) {
  const t = useT()
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const set = (i: number, n: number) => onChange(values.map((v, k) => (k === i ? turned(n) : v)))
  const name = (i: number) => (lock.kind === 'order' ? lock.names![i] : isSums(lock) ? SYMBOLS[i] : String(i + 1))

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const go = (k: number) => refs.current[Math.max(0, Math.min(values.length - 1, k))]?.focus()
    if (e.key === 'ArrowUp') set(i, values[i] + 1)
    else if (e.key === 'ArrowDown') set(i, values[i] - 1)
    else if (e.key === 'ArrowLeft') go(i - 1)
    else if (e.key === 'ArrowRight') go(i + 1)
    else if (e.key === 'Home') set(i, 0)
    else if (e.key === 'End') set(i, 9)
    else if (/^\d$/.test(e.key)) {
      set(i, Number(e.key))
      go(i + 1)
    } else if (e.key === 'Enter') {
      // A held Enter must not try the next lock's code as well
      if (!e.repeat) onTry()
    } else return
    e.preventDefault()
  }

  return (
    <div className="vr-dials" role="group" aria-label={t('vault.dials')} data-fixed={fixed || undefined}>
      {values.map((v, i) => (
        <div key={i} className="vr-dial">
          <span className="vr-dial-name" aria-hidden="true">
            {name(i)}
          </span>
          {!fixed && (
            // The wheel itself turns from the keyboard, so its arrows stay out of the tab order
            <button type="button" className="vr-turn" tabIndex={-1} aria-label={t('vault.up', { dial: name(i) })} onClick={() => set(i, v + 1)}>
              <ChevronUp aria-hidden="true" />
            </button>
          )}
          <div
            ref={(el) => {
              refs.current[i] = el
            }}
            className="vr-wheel"
            {...(fixed
              ? { role: 'img', 'aria-label': `${t('vault.dial', { dial: name(i) })}: ${v}` }
              : { role: 'spinbutton', tabIndex: 0, 'aria-label': t('vault.dial', { dial: name(i) }), 'aria-valuenow': v, 'aria-valuemin': 0, 'aria-valuemax': 9, onKeyDown: (e: KeyboardEvent) => onKey(e, i) })}
          >
            {v}
          </div>
          {!fixed && (
            <button type="button" className="vr-turn" tabIndex={-1} aria-label={t('vault.down', { dial: name(i) })} onClick={() => set(i, v - 1)}>
              <ChevronDown aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

/* ---------- The clues ---------- */

interface CluesProps {
  lock: Lock
  /** Which lock this is, from 0, and how many there are */
  at: number
  locks: number
  /** The code that opened the lock before */
  before?: readonly number[]
  /** Paused: thinking time is not free */
  hidden?: boolean
  /** In a room: which pieces this player holds, by number. All of them when left out */
  hand?: readonly number[]
}

export function Clues({ lock, at, locks, before, hidden, hand }: CluesProps) {
  const t = useT()
  const rule =
    lock.kind === 'order'
      ? t('vault.rule.order', { names: lock.names!.join(', ') })
      : lock.kind === 'pattern'
        ? t(isSums(lock) ? 'vault.rule.sums' : 'vault.rule.series')
        : t(`vault.rule.${lock.kind}`)
  return (
    <div className="vr-clues">
      <h2 className="vr-title">{t('vault.lock', { n: at + 1, total: locks })}</h2>
      {hidden ? (
        <p className="vr-rule">{t('vault.hidden')}</p>
      ) : (
        <>
          <p className="vr-rule">{rule}</p>
          {lock.kind === 'cipher' && (
            <p className="vr-abc" translate="no">
              ABCDEFGHIJKLMNOPQRSTUVWXYZ
            </p>
          )}
          <ul className="vr-pieces">
            {lock.clues.map((c, i) => (hand && !hand.includes(i) ? null : (
              <li key={i} data-kind={c.t} translate={c.t === 'word' ? 'no' : undefined}>
                {clueText(c, lock, t)}
              </li>
            )))}
          </ul>
          {hand && hand.length < lock.clues.length && <p className="vr-hand">{t('vault.room.hand', { n: hand.length, total: lock.clues.length })}</p>}
          {before && (
            <p className="vr-before">
              {t('vault.before')} <strong>{before.join(' ')}</strong>
            </p>
          )}
        </>
      )}
    </div>
  )
}

/* ---------- The clock ---------- */

export function VaultClock({ left, total }: { left: number; total: number }) {
  const t = useT()
  if (!useSettings((s) => s.showTimer)) return null
  return (
    <div className="vr-clock" data-low={left <= 60000 || undefined} role="timer" aria-label={t('play.timeLeft')}>
      <span className="vr-clock-n">{clock(left)}</span>
      <span className="vr-clock-bar" aria-hidden="true">
        <span style={{ '--left': left / total } as CSSProperties} />
      </span>
    </div>
  )
}
