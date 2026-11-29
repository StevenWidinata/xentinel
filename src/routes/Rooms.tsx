import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Check, Copy, Info, Link2, LogIn, Plus, X } from 'lucide-react'
import { GAMES, getGame } from '../data/games'
import { GamePreview } from '../components/GamePreview'
import { LogoMark } from '../components/Logo'
import { Choice } from '../components/ui/Controls'
import { useT } from '../i18n'
import { useSettings, type Depth } from '../store/settings'
import { usePageTitle } from '../hooks/usePageTitle'
import './Rooms.css'

// No 0/O or 1/I, so a code read aloud across a room is never ambiguous
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_RE = /^[A-Z0-9]{6}$/

function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

const roomGames = GAMES.filter((g) => g.modes.includes('room'))

export function Rooms() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const room = params.get('room')
  const lobby = room && CODE_RE.test(room) ? room : null
  usePageTitle(lobby ? t('rooms.lobbyTitle', { code: lobby }) : t('rooms.title'))

  return (
    <div className="rooms container">
      {lobby ? (
        <Lobby code={lobby} gameSlug={params.get('game')} size={Number(params.get('size')) || 8} depth={params.get('depth') as Depth | null} onClose={() => setParams({}, { replace: true })} />
      ) : (
        <>
          <header className="rooms-head">
            <h1>{t('rooms.title')}</h1>
            <p>{t('rooms.lead')}</p>
          </header>
          <div className="rooms-grid">
            <CreateRoom
              initialGame={params.get('game')}
              onCreate={(game, size, depth) => setParams({ room: makeCode(), game, size: String(size), depth })}
            />
            <JoinRoom initialCode={params.get('join')} />
          </div>
        </>
      )}
    </div>
  )
}

function CreateRoom({ initialGame, onCreate }: { initialGame: string | null; onCreate: (game: string, size: number, depth: Depth) => void }) {
  const t = useT()
  const defaultDepth = useSettings((s) => s.defaultDepth)
  const language = useSettings((s) => s.language)
  const [slug, setSlug] = useState(roomGames.some((g) => g.slug === initialGame) ? initialGame! : roomGames[0].slug)
  const game = getGame(slug)!
  const [min, max] = game.players.room ?? [2, 8]
  const [size, setSize] = useState(Math.min(8, max))
  const [depth, setDepth] = useState<Depth>(defaultDepth)
  const clamped = Math.max(min, Math.min(size, max))
  const sizes = [2, 4, 6, 8, 12, 16, 20, 30].filter((n) => n >= min && n <= max)
  if (!sizes.includes(max)) sizes.push(max)

  return (
    <section className="room-card" aria-labelledby="create-title">
      <div className="room-card-head">
        <span className="room-icon">
          <Plus aria-hidden="true" />
        </span>
        <div>
          <h2 id="create-title">{t('rooms.createTitle')}</h2>
          <p>{t('rooms.createLead')}</p>
        </div>
      </div>

      <form
        className="room-form"
        onSubmit={(e) => {
          e.preventDefault()
          onCreate(slug, clamped, depth)
        }}
      >
        <div className="field-row">
          <label htmlFor="room-game" className="ctl-label">
            {t('rooms.game')}
          </label>
          <div className="game-pick">
            <span className="game-pick-ice" aria-hidden="true">
              <GamePreview kind={game.preview} />
            </span>
            <select id="room-game" name="game" className="select" value={slug} onChange={(e) => setSlug(e.target.value)}>
              {roomGames.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <p className="ctl-hint">{game.copy[language].tagline}</p>
        </div>

        <Choice
          legend={t('rooms.maxPlayers')}
          value={String(clamped)}
          onChange={(v) => setSize(Number(v))}
          options={sizes.map((n) => ({ value: String(n), label: String(n) }))}
        />

        <Choice
          legend={t('play.depth')}
          value={depth}
          onChange={setDepth}
          options={[
            { value: 'shallow', label: t('depth.shallow') },
            { value: 'mid', label: t('depth.mid') },
            { value: 'deep', label: t('depth.deep') },
          ]}
        />

        <button type="submit" className="btn btn-primary room-submit">
          {t('rooms.create')}
        </button>
      </form>
    </section>
  )
}

function JoinRoom({ initialCode }: { initialCode: string | null }) {
  const t = useT()
  const savedName = useSettings((s) => s.playerName)
  const [code, setCode] = useState((initialCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
  const [name, setName] = useState(savedName)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  return (
    <section className="room-card" aria-labelledby="join-title">
      <div className="room-card-head">
        <span className="room-icon">
          <LogIn aria-hidden="true" />
        </span>
        <div>
          <h2 id="join-title">{t('rooms.joinTitle')}</h2>
          <p>{t('rooms.joinLead')}</p>
        </div>
      </div>

      <form
        className="room-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setNotice('')
          if (!CODE_RE.test(code)) {
            setError(t('rooms.codeInvalid'))
            document.getElementById('join-code')?.focus()
            return
          }
          setError('')
          setNotice(t('rooms.notConnected'))
        }}
      >
        <div className="field-row">
          <label htmlFor="join-code" className="ctl-label">
            {t('rooms.code')}
          </label>
          <input
            id="join-code"
            name="code"
            className="input code-input"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={6}
            placeholder="PIP4K7"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'join-code-error' : 'join-code-hint'}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
              if (error) setError('')
            }}
          />
          {error ? (
            <p id="join-code-error" className="field-error" role="alert">
              {error}
            </p>
          ) : (
            <p id="join-code-hint" className="ctl-hint">
              {t('rooms.codeHint')}
            </p>
          )}
        </div>

        <div className="field-row">
          <label htmlFor="join-name" className="ctl-label">
            {t('rooms.name')}
          </label>
          <input
            id="join-name"
            name="nickname"
            className="input"
            autoComplete="nickname"
            spellCheck={false}
            maxLength={16}
            placeholder={t('settings.namePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value.replace(/[<>]/g, '').slice(0, 16))}
          />
        </div>

        <button type="submit" className="btn btn-primary room-submit">
          {t('rooms.join')}
        </button>
        <p className="room-notice" role="status" aria-live="polite">
          {notice && (
            <>
              <Info aria-hidden="true" />
              {notice}
            </>
          )}
        </p>
      </form>
    </section>
  )
}

function Lobby({ code, gameSlug, size, depth, onClose }: { code: string; gameSlug: string | null; size: number; depth: Depth | null; onClose: () => void }) {
  const t = useT()
  const name = useSettings((s) => s.playerName)
  const scarf = useSettings((s) => s.playerScarf)
  const game = getGame(gameSlug ?? undefined) ?? roomGames[0]
  const max = Math.max(2, Math.min(size, game.players.room?.[1] ?? 8))
  const [copied, setCopied] = useState<null | 'code' | 'link'>(null)
  const link = `${window.location.origin}/rooms?join=${code}`

  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? code : link)
      setCopied(what)
      window.setTimeout(() => setCopied(null), 1800)
    } catch {
      // Clipboard can be blocked; the code is on screen to read out instead
    }
  }

  const seats = Array.from({ length: Math.min(max, 12) }, (_, i) => i)

  return (
    <section className="lobby" aria-labelledby="lobby-title">
      <div className="lobby-head">
        <div>
          <p className="lobby-game">
            {game.name}
            {depth && <span>{t(`depth.${depth}`)}</span>}
          </p>
          <h1 id="lobby-title" className="visually-hidden">
            {t('rooms.lobbyTitle', { code })}
          </h1>
          <div className="code-display" aria-hidden="true">
            {code.split('').map((c, i) => (
              <span key={i}>{c}</span>
            ))}
          </div>
          <p className="lobby-lead">{t('rooms.lobbyLead')}</p>
          <div className="lobby-share">
            <button type="button" className="btn btn-secondary" onClick={() => copy('code')}>
              {copied === 'code' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied === 'code' ? t('common.copied') : `${t('common.copy')} ${t('rooms.code').toLowerCase()}`}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => copy('link')}>
              {copied === 'link' ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
              {copied === 'link' ? t('common.copied') : t('rooms.shareLink')}
            </button>
          </div>
          <span className="visually-hidden" role="status">
            {copied ? t('common.copied') : ''}
          </span>
        </div>
        <div className="lobby-ice" aria-hidden="true">
          <GamePreview kind={game.preview} />
        </div>
      </div>

      <div className="lobby-players">
        <div className="lobby-players-head">
          <h2>{t('rooms.waiting')}</h2>
          <span>{t('rooms.playersCount', { n: 1, max })}</span>
        </div>
        <ul className="seats">
          {seats.map((i) => (
            <li key={i} className="seat" data-filled={i === 0 || undefined}>
              {i === 0 ? (
                <>
                  <LogoMark size={36} scarf={scarf} />
                  <span className="seat-name">{name || t('play.you')}</span>
                  <span className="seat-tag">{t('rooms.host')}</span>
                </>
              ) : (
                <span className="seat-empty">{t('rooms.emptySeat')}</span>
              )}
            </li>
          ))}
        </ul>
        {max > 12 && <p className="ctl-hint">+{max - 12}</p>}
      </div>

      <div className="lobby-actions">
        <button type="button" className="btn btn-primary" disabled aria-describedby="start-needs">
          {t('rooms.startGame')}
        </button>
        <p id="start-needs" className="ctl-hint">
          {t('rooms.startNeeds')}
        </p>
        <button type="button" className="btn btn-quiet lobby-close" onClick={onClose}>
          <X aria-hidden="true" />
          {t('rooms.closeRoom')}
        </button>
      </div>
    </section>
  )
}
