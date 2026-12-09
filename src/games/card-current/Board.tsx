import type { CSSProperties, ReactNode } from 'react'
import { useT } from '../../i18n'
import { SUIT_SIGN, isRed, rankOf, suitOf, type Card, type Deal, type Rebuild } from './logic'
import './CardCurrent.css'

/*
  The Card Current board: a count waits on the hazy sky, and the run of cards rides the
  current below. While the deck turns, one card at a time floats up on the water. Once
  it sinks, the water holds a row of numbered slots to rebuild the run into, from a
  tray of the same cards in the panel. At the reveal each slot is marked right or not,
  and a slot that is not shows the card that belonged there.
*/

/** "7 of hearts", for screen readers */
export function useCardName() {
  const t = useT()
  return (c: Card) => {
    const r = rankOf(c)
    const rank = r === 'A' || r === 'J' || r === 'Q' || r === 'K' ? t(`current.rank.${r}`) : r
    return t('current.cardName', { rank, suit: t(`current.suit.${suitOf(c)}`) })
  }
}

/** A card's face: rank above suit, red suits in red. Always hidden from screen readers; whatever holds it names it */
export function CardFace({ card, size }: { card: Card; size: 'big' | 'small' }) {
  const sign = SUIT_SIGN[suitOf(card)]
  return (
    <span className="cc-face" data-size={size} data-red={isRed(card) || undefined} aria-hidden="true" translate="no">
      <span className="cc-face-rank">{rankOf(card)}</span>
      <span className="cc-face-suit">{sign}</span>
      {size === 'big' && <span className="cc-pip">{sign}</span>}
    </span>
  )
}

type SeaView =
  | { kind: 'study'; index: number }
  /** Without onLift the slots are locked: the run went in and waits for the reveal */
  | { kind: 'rebuild'; rebuild: Rebuild; onLift?: (slot: number) => void }
  | { kind: 'reveal'; rebuild: Rebuild }

interface SeaProps {
  deal: Deal
  view: SeaView
  /** Everything but the sky goes under while the game is paused */
  hidden?: boolean
}

export function CurrentSea({ deal, view, hidden }: SeaProps) {
  const t = useT()
  const n = deal.order.length
  let label: string
  let count: ReactNode
  if (view.kind === 'study') {
    label = t('current.card')
    count = t('current.of', { k: view.index + 1, n })
  } else if (view.kind === 'rebuild') {
    label = t('current.placed')
    count = t('current.of', { k: view.rebuild.filter((c) => c !== null).length, n })
  } else {
    label = t('current.inPlace')
    count = t('current.of', { k: deal.order.filter((c, i) => view.rebuild[i] === c).length, n })
  }

  return (
    <div className="cc-sea" data-view={view.kind}>
      <div className="cc-sky">
        <span className="cc-count-label">{label}</span>
        <span className="cc-count" translate="no">
          {count}
        </span>
      </div>
      <div className="cc-sun" aria-hidden="true" />
      <div className="cc-water">
        {hidden ? (
          <p className="cc-hidden">{t('current.hidden')}</p>
        ) : view.kind === 'study' ? (
          <Turning deal={deal} index={view.index} />
        ) : (
          <Slots deal={deal} rebuild={view.rebuild} mode={view.kind === 'reveal' ? 'reveal' : view.onLift ? 'live' : 'locked'} onLift={view.kind === 'rebuild' ? view.onLift : undefined} />
        )}
      </div>
    </div>
  )
}

/** The card turned over now. A new key per card, so each one floats up on its own */
function Turning({ deal, index }: { deal: Deal; index: number }) {
  const name = useCardName()
  const card = deal.order[index]
  return (
    <div className="cc-turning">
      <span key={index} className="cc-card" data-size="big" role="img" aria-label={name(card)}>
        <CardFace card={card} size="big" />
      </span>
    </div>
  )
}

/**
 * The slots, in order. While rebuilding, a filled slot is a button that lifts its card back
 * to the tray, and the next empty one is lit. At the reveal each slot is marked
 */
function Slots({ deal, rebuild, mode, onLift }: { deal: Deal; rebuild: Rebuild; mode: 'live' | 'locked' | 'reveal'; onLift?: (slot: number) => void }) {
  const t = useT()
  const name = useCardName()
  const next = rebuild.indexOf(null)
  const revealed = mode === 'reveal'
  return (
    <ol className="cc-slots" aria-label={t(revealed ? 'current.slotsReveal' : 'current.slots')} style={{ '--n': deal.order.length } as CSSProperties}>
      {deal.order.map((right, i) => {
        const card = rebuild[i]
        const ok = card === right
        let label: string
        if (revealed) label = card === null ? t('current.slotMissed', { i: i + 1, right: name(right) }) : ok ? t('current.slotRight', { i: i + 1, card: name(card) }) : t('current.slotWrong', { i: i + 1, card: name(card), right: name(right) })
        else if (card === null) label = t('current.slotEmpty', { i: i + 1 })
        else label = mode === 'live' ? t('current.slotLift', { i: i + 1, card: name(card) }) : t('current.slotCard', { i: i + 1, card: name(card) })
        return (
          <li key={i} className="cc-slot" data-next={(mode === 'live' && i === next) || undefined} data-mark={revealed ? (ok ? 'right' : 'wrong') : undefined}>
            <span className="cc-slot-n" aria-hidden="true">
              {i + 1}
            </span>
            {onLift && card !== null ? (
              <button type="button" className="cc-card" data-size="small" aria-label={label} onClick={() => onLift(i)}>
                <CardFace card={card} size="small" />
              </button>
            ) : (
              <span className="cc-card" data-size="small" data-empty={card === null || undefined} role="img" aria-label={label}>
                {card !== null && <CardFace card={card} size="small" />}
              </span>
            )}
            {revealed && !ok && (
              <span className="cc-slot-right" aria-hidden="true" translate="no">
                {`${rankOf(right)}${SUIT_SIGN[suitOf(right)]}`}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The deal's cards by suit and rank. A placed card stays in its spot, pressed; tapping it again lifts it back */
export function Tray({ deal, rebuild, onPick }: { deal: Deal; rebuild: Rebuild; onPick: (card: Card) => void }) {
  const t = useT()
  const name = useCardName()
  return (
    <div className="cc-tray" role="group" aria-label={t('current.tray')}>
      {deal.tray.map((c) => {
        const at = rebuild.indexOf(c)
        return (
          <button
            key={c}
            type="button"
            className="cc-card"
            data-size="small"
            aria-pressed={at >= 0}
            aria-label={at >= 0 ? t('current.trayPlaced', { card: name(c), i: at + 1 }) : name(c)}
            onClick={() => onPick(c)}
          >
            <CardFace card={c} size="small" />
          </button>
        )
      })}
    </div>
  )
}

/* ---------- A room's reveal: everyone's run, most in place first ---------- */

export interface RankRow {
  id: string
  name: string
  right: number
  points: number
  ms: number | null
}

export function Ranking({ rows, total, me }: { rows: RankRow[]; total: number; me: string }) {
  const t = useT()
  return (
    <div className="cc-ranking">
      <p className="cc-ranking-title">{t('current.ranking')}</p>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} className="cc-rank" data-me={r.id === me || undefined} data-scored={r.points > 0 || undefined}>
            <span className="cc-rank-n" aria-hidden="true">
              {r.ms === null ? '' : i + 1}
            </span>
            <span className="cc-rank-name">{r.id === me ? t('current.youName', { name: r.name }) : r.name}</span>
            <span className="cc-rank-how">
              {r.ms === null
                ? t('current.rankNone')
                : t(r.right === total ? 'current.rankAll' : 'current.rankSome', { k: r.right, n: total, s: (r.ms / 1000).toFixed(1) })}
            </span>
            <span className="cc-rank-points">{r.points > 0 ? `+${r.points}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
