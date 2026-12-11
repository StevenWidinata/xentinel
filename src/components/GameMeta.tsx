import { Check, CircleDashed } from 'lucide-react'
import type { Mode } from '../data/games'
import type { Depth } from '../store/settings'
import { MODES, MODE_ICON } from '../lib/gameMeta'
import { useT } from '../i18n'
import { isBuilt } from '../games/built'
import './GameMeta.css'

export function ModeIcons({ modes }: { modes: Mode[] }) {
  const t = useT()
  return (
    <span className="mode-icons">
      {MODES.map((m) => {
        const Icon = MODE_ICON[m]
        const on = modes.includes(m)
        return (
          <span key={m} className="mode-icon" data-on={on || undefined} title={t(`modes.${m}`)}>
            <Icon aria-hidden="true" />
            {on && <span className="visually-hidden">{t(`modes.${m}`)}</span>}
          </span>
        )
      })}
    </span>
  )
}

const DEPTH_LEVEL: Record<Depth, number> = { shallow: 1, mid: 2, deep: 3 }

/** Difficulty drawn as how far down the line goes */
export function DepthMark({ depth, showLabel = true }: { depth: Depth; showLabel?: boolean }) {
  const t = useT()
  const level = DEPTH_LEVEL[depth]
  return (
    <span className="depth-mark" data-depth={depth}>
      <svg viewBox="0 0 14 16" aria-hidden="true" focusable="false">
        {[0, 1, 2].map((i) => (
          <rect key={i} x="0" y={i * 5.5} width="14" height="3.5" rx="1.75" data-on={i < level || undefined} />
        ))}
      </svg>
      <span className={showLabel ? undefined : 'visually-hidden'}>{t(`depth.${depth}`)}</span>
    </span>
  )
}

/** Whether a game has its own board yet, or still opens the placeholder one */
export function BuiltTag({ slug }: { slug: string }) {
  const t = useT()
  const built = isBuilt(slug)
  const Icon = built ? Check : CircleDashed
  return (
    <span className="built-tag" data-built={built || undefined}>
      <Icon aria-hidden="true" />
      {t(built ? 'library.built' : 'library.notBuilt')}
    </span>
  )
}
