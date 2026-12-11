import { Link, useParams } from 'react-router'
import { ArrowDown, ArrowLeft, ArrowUp, Clock } from 'lucide-react'
import { GAMES, getGame, metresFor, type Mode } from '../data/games'
import { GamePreview } from '../components/GamePreview'
import { BuiltTag, DepthMark } from '../components/GameMeta'
import { isBuilt } from '../games/built'
import { GROUP_ICON, MODES, MODE_ICON, playerRange, useGameCopy, usePlayersLabel } from '../lib/gameMeta'
import { Pip } from '../components/Pip'
import { useT } from '../i18n'
import { Pending } from './Pending'
import { usePageTitle } from '../hooks/usePageTitle'
import './GameDetail.css'

export function GameDetail() {
  const { slug } = useParams()
  const game = getGame(slug)
  if (!game) return <Pending title="notFound.title" body="notFound.body" pose="stand" />
  return <Detail key={game.slug} slug={game.slug} />
}

function Detail({ slug }: { slug: string }) {
  const t = useT()
  const game = getGame(slug)!
  const copy = useGameCopy(game)
  const playersLabel = usePlayersLabel()
  usePageTitle(game.name)
  const index = GAMES.indexOf(game)
  const prev = GAMES[index - 1]
  const next = GAMES[index + 1]
  const GroupIcon = GROUP_ICON[game.group]
  const canRoom = game.modes.includes('room')

  const modeDetail = (m: Mode) => {
    if (m === 'solo') return t('game.soloDetail')
    const range = game.players.room
    return t('game.roomDetail', { players: range ? playersLabel(range) : '' })
  }

  return (
    <article className="detail container" aria-labelledby="game-title">
      <Link to="/games" className="detail-back">
        <ArrowLeft aria-hidden="true" />
        {t('game.back')}
      </Link>

      <header className="detail-head">
        <div className="detail-copy">
          <p className="detail-kind">
            <GroupIcon aria-hidden="true" />
            <Link to={`/games?group=${game.group}`}>{t(`groups.${game.group}`)}</Link>
            <span className="detail-metres">{t('depth.metres', { m: metresFor(game) })}</span>
          </p>
          <h1 id="game-title">{game.name}</h1>
          <p className="detail-lead">{copy.tagline}</p>
          <p className="detail-built">
            <BuiltTag slug={game.slug} />
            {!isBuilt(game.slug) && <span>{t('game.notBuiltNote')}</span>}
          </p>
          <div className="detail-actions">
            <Link className="btn btn-primary" to={`/play/${game.slug}`}>
              {t('game.play')}
            </Link>
            {canRoom && (
              <Link className="btn btn-secondary" to={`/rooms?game=${game.slug}`}>
                {t('game.startRoom')}
              </Link>
            )}
          </div>
        </div>

        <div className="detail-stage" aria-hidden="true">
          <div className="detail-slab">
            <GamePreview kind={game.preview} />
          </div>
          <div className="detail-pip">
            <Pip pose="think" track />
          </div>
        </div>
      </header>

      <div className="detail-body">
        <section className="detail-how" aria-labelledby="how-title">
          <h2 id="how-title">{t('game.howTitle')}</h2>
          <ol className="steps">
            {copy.steps.map((s, i) => (
              <li key={i}>
                <span className="step-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
        </section>

        <aside className="detail-side">
          <section aria-labelledby="ways-title">
            <h2 id="ways-title">{t('game.waysTitle')}</h2>
            <ul className="ways">
              {MODES.map((m) => {
                const Icon = MODE_ICON[m]
                const on = game.modes.includes(m)
                return (
                  <li key={m} className="way" data-on={on || undefined}>
                    <Icon aria-hidden="true" />
                    <div>
                      <h3>{t(`modes.${m}`)}</h3>
                      <p>{on ? modeDetail(m) : t('game.unavailable')}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby="facts-title" className="facts">
            <h2 id="facts-title" className="visually-hidden">
              {t('game.factsTitle')}
            </h2>
            <dl>
              <div>
                <dt>{t('depth.label')}</dt>
                <dd>
                  <DepthMark depth={game.difficulty} />
                </dd>
              </div>
              <div>
                <dt>{t('game.time')}</dt>
                <dd>
                  <Clock aria-hidden="true" />
                  {t('library.minutes', { n: game.minutes })}
                </dd>
              </div>
              <div>
                <dt>{t('library.colPlayers')}</dt>
                <dd>{playersLabel(playerRange(game))}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>

      <nav className="detail-line" aria-label={t('library.title')}>
        {prev ? (
          <Link to={`/games/${prev.slug}`} className="line-link">
            <ArrowUp aria-hidden="true" />
            <span>
              <span className="line-dir">{t('game.upLine')}</span>
              <span className="line-name">{prev.name}</span>
            </span>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link to={`/games/${next.slug}`} className="line-link line-next">
            <span>
              <span className="line-dir">{t('game.downLine')}</span>
              <span className="line-name">{next.name}</span>
            </span>
            <ArrowDown aria-hidden="true" />
          </Link>
        )}
      </nav>
    </article>
  )
}
