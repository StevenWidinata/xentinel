import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { LayoutList, Search, Waypoints, X } from 'lucide-react'
import { GAMES, GROUP_ORDER, metresFor, type Game, type Group, type Mode } from '../data/games'
import { GamePreview } from '../components/GamePreview'
import { BuiltTag, DepthMark, ModeIcons } from '../components/GameMeta'
import { isBuilt } from '../games/built'
import { GROUP_ICON, MODES, MODE_ICON, playerRange, useGameCopy, usePlayersLabel } from '../lib/gameMeta'
import { Pip } from '../components/Pip'
import { LogoMark } from '../components/Logo'
import { useT } from '../i18n'
import { useSettings } from '../store/settings'
import { usePageTitle } from '../hooks/usePageTitle'
import './Library.css'

const isGroup = (v: string | null): v is Group => !!v && (GROUP_ORDER as string[]).includes(v)
const isMode = (v: string | null): v is Mode => !!v && (MODES as string[]).includes(v)

export function Library() {
  const t = useT()
  const language = useSettings((s) => s.language)
  const [params, setParams] = useSearchParams()
  usePageTitle(t('library.title'))

  // Filters live in the URL so a filtered list can be shared and survives a reload
  const group = isGroup(params.get('group')) ? (params.get('group') as Group) : null
  const mode = isMode(params.get('mode')) ? (params.get('mode') as Mode) : null
  const query = (params.get('q') ?? '').slice(0, 60)
  const view = params.get('view') === 'list' ? 'list' : 'dive'

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }

  const matchesText = (g: Game) => {
    if (!query.trim()) return true
    const q = query.trim().toLowerCase()
    return [g.name, g.copy[language].tagline, t(`groups.${g.group}`)].some((s) => s.toLowerCase().includes(q))
  }

  // Counts per kind respect the mode and search, so every chip tells the truth
  const beforeGroup = GAMES.filter((g) => (!mode || g.modes.includes(mode)) && matchesText(g))
  const shown = beforeGroup.filter((g) => !group || g.group === group)
  const counts: Record<string, number> = { all: beforeGroup.length }
  for (const g of beforeGroup) counts[g.group] = (counts[g.group] ?? 0) + 1

  const clear = () => setParams(view === 'list' ? { view: 'list' } : {}, { replace: true })

  return (
    <div className="library">
      <header className="lib-head container">
        <h1>{t('library.title')}</h1>
        <p>{t('library.lead', { n: GAMES.length, k: GAMES.filter((g) => isBuilt(g.slug)).length })}</p>
      </header>

      <div className="lib-filters" role="search" aria-label={t('library.filters')}>
        <div className="container lib-filters-inner">
          <div className="chips" role="group" aria-label={t('library.kind')}>
            {(['all', ...GROUP_ORDER] as const).map((key) => {
              const pressed = key === 'all' ? !group : group === key
              const Icon = key === 'all' ? null : GROUP_ICON[key]
              return (
                <button
                  key={key}
                  type="button"
                  className="chip"
                  aria-pressed={pressed}
                  onClick={() => update('group', key === 'all' ? null : key)}
                >
                  {Icon && <Icon aria-hidden="true" />}
                  {t(`groups.${key}`)}
                  <span className="chip-count">{counts[key] ?? 0}</span>
                </button>
              )
            })}
          </div>

          <div className="lib-tools">
            <div className="segmented" role="group" aria-label={t('library.howToPlay')}>
              <button type="button" aria-pressed={!mode} onClick={() => update('mode', null)}>
                {t('modes.any')}
              </button>
              {MODES.map((m) => {
                const Icon = MODE_ICON[m]
                return (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => update('mode', m)}>
                    <Icon aria-hidden="true" />
                    <span className="segmented-label">{t(`modes.${m}`)}</span>
                  </button>
                )
              })}
            </div>

            <label className="search">
              <span className="visually-hidden">{t('library.search')}</span>
              <Search aria-hidden="true" />
              <input
                type="search"
                name="q"
                autoComplete="off"
                spellCheck={false}
                maxLength={60}
                placeholder={t('library.searchPlaceholder')}
                value={query}
                onChange={(e) => update('q', e.target.value || null)}
              />
              {query && (
                <button type="button" className="search-clear" aria-label={t('library.clear')} onClick={() => update('q', null)}>
                  <X aria-hidden="true" />
                </button>
              )}
            </label>

            <div className="segmented view-toggle" role="group" aria-label={t('library.view')}>
              <button type="button" aria-pressed={view === 'dive'} onClick={() => update('view', null)}>
                <Waypoints aria-hidden="true" />
                <span className="segmented-label">{t('library.dive')}</span>
              </button>
              <button type="button" aria-pressed={view === 'list'} onClick={() => update('view', 'list')}>
                <LayoutList aria-hidden="true" />
                <span className="segmented-label">{t('library.list')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <p className="visually-hidden" aria-live="polite">
        {shown.length === 1 ? t('library.resultsOne') : t('library.results', { n: shown.length })}
      </p>

      {shown.length === 0 ? (
        <div className="container">
          <div className="lib-empty">
            <div className="lib-empty-pip">
              <Pip pose="think" track />
            </div>
            <div>
              <h2>{t('library.emptyTitle')}</h2>
              <p>{t('library.emptyBody')}</p>
              <button type="button" className="btn btn-secondary" onClick={clear}>
                {t('library.clear')}
              </button>
            </div>
          </div>
        </div>
      ) : view === 'dive' ? (
        <DiveView games={shown} />
      ) : (
        <ListView games={shown} />
      )}
    </div>
  )
}

/* ---------- Dive view: the games hang off one line, zone by zone ---------- */

function DiveView({ games }: { games: Game[] }) {
  const t = useT()
  const zones = GROUP_ORDER.map((g) => ({ group: g, games: games.filter((x) => x.group === g) })).filter((z) => z.games.length)
  // Sides alternate along the whole line, not per zone
  const sideOf = (g: Game) => (games.indexOf(g) % 2 ? 'right' : 'left')

  return (
    <div className="dive container">
      <DepthGauge games={games} />
      {zones.map(({ group, games: zoneGames }) => {
        const Icon = GROUP_ICON[group]
        const top = metresFor(zoneGames[0])
        const bottom = metresFor(zoneGames[zoneGames.length - 1])
        return (
          <section key={group} className="zone" aria-labelledby={`zone-${group}`}>
            <header className="zone-head">
              <span className="zone-icon">
                <Icon aria-hidden="true" />
              </span>
              <div>
                <h2 id={`zone-${group}`}>{t(`groups.${group}`)}</h2>
                <p>{t(`groupBlurb.${group}`)}</p>
              </div>
              <span className="zone-range">
                {top === bottom ? t('depth.metres', { m: top }) : `${top}–${t('depth.metres', { m: bottom })}`}
              </span>
            </header>
            <ol className="line">
              {zoneGames.map((g, row) => (
                <Stop key={g.slug} game={g} side={sideOf(g)} shape={games.indexOf(g) % 4} row={row + 1} />
              ))}
            </ol>
          </section>
        )
      })}
    </div>
  )
}

function Stop({ game, side, shape, row }: { game: Game; side: 'left' | 'right'; shape: number; row: number }) {
  const t = useT()
  const copy = useGameCopy(game)
  const playersLabel = usePlayersLabel()
  const metres = metresFor(game)
  return (
    <li className="stop" data-side={side} data-metres={metres} style={{ gridRow: row }}>
      <span className="stop-node" aria-hidden="true">
        <span className="stop-depth">{t('depth.metres', { m: metres })}</span>
      </span>
      <Link to={`/games/${game.slug}`} className="station" data-shape={shape} data-built={isBuilt(game.slug) || undefined}>
        <span className="station-ice">
          <GamePreview kind={game.preview} />
        </span>
        <span className="station-body">
          <span className="station-name">{game.name}</span>
          <BuiltTag slug={game.slug} />
          <span className="station-tagline">{copy.tagline}</span>
          <span className="station-meta">
            <ModeIcons modes={game.modes} />
            <span>{playersLabel(playerRange(game))}</span>
            <span>{t('library.minutes', { n: game.minutes })}</span>
            <DepthMark depth={game.difficulty} />
          </span>
        </span>
      </Link>
    </li>
  )
}

/** Fixed gauge on wide screens: reads the depth of whatever game is at eye level */
function DepthGauge({ games }: { games: Game[] }) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const max = games.length ? metresFor(games[games.length - 1]) : 0

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const stops = Array.from(document.querySelectorAll<HTMLElement>('.stop'))
      const eye = window.innerHeight * 0.45
      // Only show the gauge once the dive has started
      const bar = document.querySelector('.lib-filters')?.getBoundingClientRect().top ?? Infinity
      const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 64
      root.current?.toggleAttribute('data-visible', bar <= navH + 1 && stops.length > 0)
      let metres = 0
      for (let i = 0; i < stops.length; i++) {
        const top = stops[i].getBoundingClientRect().top
        if (top > eye) {
          const prevTop = i > 0 ? stops[i - 1].getBoundingClientRect().top : top - 200
          const prevM = i > 0 ? Number(stops[i - 1].dataset.metres) : 0
          const m = Number(stops[i].dataset.metres)
          const f = Math.min(1, Math.max(0, (eye - prevTop) / (top - prevTop || 1)))
          metres = prevM + (m - prevM) * f
          break
        }
        metres = Number(stops[i].dataset.metres)
      }
      if (readout.current) readout.current.textContent = t('depth.metres', { m: Math.round(metres) })
      if (marker.current) marker.current.style.transform = `translateY(${(max ? metres / max : 0) * 100}cqh)`
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [games, max, t])

  return (
    <div className="gauge" ref={root} aria-hidden="true">
      <span className="gauge-label">{t('depth.gauge')}</span>
      <span className="gauge-readout" ref={readout}>
        0 m
      </span>
      <div className="gauge-track">
        <span className="gauge-marker" ref={marker}>
          <LogoMark size={22} />
        </span>
      </div>
      <span className="gauge-max">{t('depth.metres', { m: max })}</span>
    </div>
  )
}

/* ---------- List view: the same games, compact and scannable ---------- */

function ListView({ games }: { games: Game[] }) {
  const t = useT()
  return (
    <div className="container">
      <div className="lib-table-wrap">
        <table className="lib-table">
          <thead>
            <tr>
              <th scope="col">{t('library.colGame')}</th>
              <th scope="col">{t('library.colKind')}</th>
              <th scope="col">{t('library.colWays')}</th>
              <th scope="col" className="num">
                {t('library.colPlayers')}
              </th>
              <th scope="col" className="num">
                {t('library.colTime')}
              </th>
              <th scope="col">{t('library.colDepth')}</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <ListRow key={g.slug} game={g} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ListRow({ game }: { game: Game }) {
  const t = useT()
  const copy = useGameCopy(game)
  const playersLabel = usePlayersLabel()
  const Icon = GROUP_ICON[game.group]
  return (
    <tr data-built={isBuilt(game.slug) || undefined}>
      <td className="cell-game">
        <div className="cell-game-inner">
        <span className="row-ice">
          <GamePreview kind={game.preview} />
        </span>
        <span className="row-text">
          <Link to={`/games/${game.slug}`} className="row-link">
            {game.name}
          </Link>
          <span className="row-tagline">{copy.tagline}</span>
          <BuiltTag slug={game.slug} />
        </span>
        </div>
      </td>
      <td className="cell-kind">
        <span className="kind">
          <Icon aria-hidden="true" />
          {t(`groups.${game.group}`)}
        </span>
      </td>
      <td>
        <ModeIcons modes={game.modes} />
      </td>
      <td className="num">{playersLabel(playerRange(game))}</td>
      <td className="num">{t('library.minutes', { n: game.minutes })}</td>
      <td>
        <DepthMark depth={game.difficulty} />
      </td>
    </tr>
  )
}
