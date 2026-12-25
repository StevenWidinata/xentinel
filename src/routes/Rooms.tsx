import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeftRight, Check, Copy, Crown, Info, Link2, LogIn, LogOut, Plus, Share2, Shuffle, Trophy, WifiOff, X } from 'lucide-react'
import { GAMES, getGame } from '../data/games'
import { GamePreview } from '../components/GamePreview'
import { LogoMark } from '../components/Logo'
import { Pip, type PipPose } from '../components/Pip'
import { SpeechBubble } from '../components/SpeechBubble'
import { QrCode } from '../components/QrCode'
import { Choice } from '../components/ui/Controls'
import { useT, type TKey } from '../i18n'
import { useSettings, type Depth } from '../store/settings'
import { usePageTitle } from '../hooks/usePageTitle'
import { buzzDevice, play } from '../lib/sound'
import { CODE_RE, NAME_MAX, cleanName, makeCode, type Member, type RoomState, type Team } from '../rooms/protocol'
import { TWO_TEAMS_FROM, isRace, shuffleTeams, teamScore, teamsOf, type Teams } from '../rooms/teams'
import { roomsBackend } from '../rooms/transport'
import { rememberHosting, useRoom, type RoomEvent } from '../rooms/useRoom'
import { roomBoardFor as boardFor } from '../games'
import { signed } from '../lib/score'
import type { PipLine } from '../games/types'
import './Rooms.css'

const roomGames = GAMES.filter((g) => g.modes.includes('room'))

function sizesFor(slug: string) {
  const game = getGame(slug) ?? roomGames[0]
  const [min, max] = game.players.room ?? [2, 8]
  const sizes = [2, 4, 6, 8, 12, 16, 20, 30].filter((n) => n >= min && n <= max)
  if (!sizes.includes(max)) sizes.push(max)
  return { min, max, sizes }
}

export function Rooms() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const room = params.get('room')?.toUpperCase() ?? null
  const code = room && CODE_RE.test(room) ? room : null
  usePageTitle(code ? t('rooms.lobbyTitle', { code }) : t('rooms.title'))

  if (code) return <RoomGate key={code} code={code} onLeave={() => setParams({}, { replace: true })} />

  return (
    <div className="rooms container">
      <header className="rooms-head">
        <h1>{t('rooms.title')}</h1>
        <p>{t('rooms.lead')}</p>
      </header>
      {!roomsBackend && (
        <p className="room-notice rooms-off" role="status">
          <Info aria-hidden="true" />
          {t('rooms.unavailable')}
        </p>
      )}
      <div className="rooms-grid">
        <CreateRoom initialGame={params.get('game')} onOpen={(c) => setParams({ room: c })} />
        <JoinRoom initialCode={params.get('join')} onJoin={(c) => setParams({ room: c })} />
      </div>
    </div>
  )
}

/* ---------- Opening and joining ---------- */

function NameField({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error: string }) {
  const t = useT()
  return (
    <div className="field-row">
      <label htmlFor={id} className="ctl-label">
        {t('rooms.name')}
      </label>
      <input
        id={id}
        name="nickname"
        className="input"
        autoComplete="nickname"
        spellCheck={false}
        maxLength={NAME_MAX}
        placeholder={t('settings.namePlaceholder')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        value={value}
        onChange={(e) => onChange(cleanName(e.target.value))}
      />
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function useProfileName() {
  const saved = useSettings((s) => s.playerName)
  const set = useSettings((s) => s.set)
  const [name, setName] = useState(saved)
  const commit = () => {
    const clean = name.trim()
    if (clean) set('playerName', clean)
    return clean
  }
  return [name, setName, commit] as const
}

function CreateRoom({ initialGame, onOpen }: { initialGame: string | null; onOpen: (code: string) => void }) {
  const t = useT()
  const defaultDepth = useSettings((s) => s.defaultDepth)
  const language = useSettings((s) => s.language)
  const [slug, setSlug] = useState(roomGames.some((g) => g.slug === initialGame) ? initialGame! : roomGames[0].slug)
  const game = getGame(slug)!
  const { min, max, sizes } = sizesFor(slug)
  const [size, setSize] = useState(Math.min(8, max))
  const [depth, setDepth] = useState<Depth>(defaultDepth)
  const [name, setName, commitName] = useProfileName()
  const [error, setError] = useState('')
  const clamped = Math.max(min, Math.min(size, max))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!commitName()) {
      setError(t('rooms.nameNeeded'))
      document.getElementById('create-name')?.focus()
      return
    }
    const code = makeCode()
    rememberHosting(code, { game: slug, depth, size: clamped, rounds: boardFor(slug)?.defaultRounds, joinedAt: Date.now() })
    onOpen(code)
  }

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

      <form className="room-form" noValidate onSubmit={submit}>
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

        <NameField
          id="create-name"
          value={name}
          error={error}
          onChange={(v) => {
            setName(v)
            if (error) setError('')
          }}
        />

        <button type="submit" className="btn btn-primary room-submit" disabled={!roomsBackend}>
          {t('rooms.create')}
        </button>
      </form>
    </section>
  )
}

function JoinRoom({ initialCode, onJoin }: { initialCode: string | null; onJoin: (code: string) => void }) {
  const t = useT()
  const [code, setCode] = useState((initialCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
  const [name, setName, commitName] = useProfileName()
  const [codeError, setCodeError] = useState('')
  const [nameError, setNameError] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const codeOk = CODE_RE.test(code)
    const nameOk = !!name.trim()
    setCodeError(codeOk ? '' : t('rooms.codeInvalid'))
    setNameError(nameOk ? '' : t('rooms.nameNeeded'))
    if (!codeOk) return document.getElementById('join-code')?.focus()
    if (!nameOk) return document.getElementById('join-name')?.focus()
    commitName()
    onJoin(code)
  }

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

      <form className="room-form" noValidate onSubmit={submit}>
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
            placeholder="BRR4K7"
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? 'join-code-error' : 'join-code-hint'}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
              if (codeError) setCodeError('')
            }}
          />
          {codeError ? (
            <p id="join-code-error" className="field-error" role="alert">
              {codeError}
            </p>
          ) : (
            <p id="join-code-hint" className="ctl-hint">
              {t('rooms.codeHint')}
            </p>
          )}
        </div>

        <NameField
          id="join-name"
          value={name}
          error={nameError}
          onChange={(v) => {
            setName(v)
            if (nameError) setNameError('')
          }}
        />

        <button type="submit" className="btn btn-primary room-submit" disabled={!roomsBackend}>
          {t('rooms.join')}
        </button>
      </form>
    </section>
  )
}

/* ---------- Inside a room ---------- */

/** Someone who follows an invite link without a saved name is asked for one first */
function RoomGate({ code, onLeave }: { code: string; onLeave: () => void }) {
  const t = useT()
  const saved = useSettings((s) => s.playerName)
  const [name, setName, commitName] = useProfileName()
  const [error, setError] = useState('')
  if (saved.trim()) return <RoomView code={code} onLeave={onLeave} />

  return (
    <div className="rooms container">
      <section className="room-card room-gate" aria-labelledby="gate-title">
        <h1 id="gate-title">{t('rooms.lobbyTitle', { code })}</h1>
        <form
          className="room-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!commitName()) {
              setError(t('rooms.nameNeeded'))
              document.getElementById('gate-name')?.focus()
            }
          }}
        >
          <NameField id="gate-name" value={name} error={error} onChange={setName} />
          <button type="submit" className="btn btn-primary room-submit">
            {t('rooms.join')}
          </button>
        </form>
      </section>
    </div>
  )
}

const EVENT_LINE: Record<RoomEvent['kind'], TKey> = {
  join: 'rooms.pipJoin',
  leave: 'rooms.pipLeave',
  buzz: 'rooms.pipBuzz',
  right: 'rooms.pipRight',
  wrong: 'rooms.pipWrong',
  host: 'rooms.pipHostChange',
}

function RoomView({ code, onLeave }: { code: string; onLeave: () => void }) {
  const t = useT()
  const name = useSettings((s) => s.playerName)
  const scarf = useSettings((s) => s.playerScarf)
  const room = useRoom(code, { name: name.trim(), scarf })
  const { link, state, exit, event } = room
  const [announce, setAnnounce] = useState('')

  // Room events are worth hearing for everyone, screen reader users included
  const lastEvent = useRef(0)
  useEffect(() => {
    if (!event || event.id === lastEvent.current) return
    lastEvent.current = event.id
    setAnnounce(t(EVENT_LINE[event.kind], { name: event.name }))
    if (event.kind === 'buzz') {
      play('buzz')
      buzzDevice()
    } else if (event.kind === 'right') play('correct')
    else if (event.kind === 'wrong') play('wrong')
    else if (event.kind === 'join') play('tap')
  }, [event, t])

  let body
  if (link === 'unavailable') body = <RoomMessage title={t('rooms.exitTitle')} body={t('rooms.unavailable')} />
  else if (exit) {
    const msg = { kicked: t('rooms.exitKicked'), full: t('rooms.exitFull'), closed: t('rooms.exitClosed'), empty: t('rooms.exitEmpty', { code }) }[exit]
    body = <RoomMessage title={t('rooms.exitTitle')} body={msg} />
  } else if (!state) body = <RoomMessage title={t('rooms.connecting', { code })} pending />
  else if (state.phase === 'lobby' || state.phase === 'closed') body = <Lobby code={code} room={room} onLeave={onLeave} />
  else if (state.phase === 'results') body = <Results room={room} onLeave={onLeave} />
  else body = <Match room={room} onLeave={onLeave} />

  return (
    <div className="rooms container" data-room-phase={exit ? 'exit' : (state?.phase ?? 'joining')}>
      {link === 'reconnecting' && !exit && (
        <p className="room-banner" role="status">
          <WifiOff aria-hidden="true" />
          {t('rooms.reconnecting')}
        </p>
      )}
      {body}
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
    </div>
  )
}

function RoomMessage({ title, body, pending }: { title: string; body?: string; pending?: boolean }) {
  const t = useT()
  return (
    <section className="room-message" aria-labelledby="room-msg-title">
      <div className="room-message-pip">
        <Pip pose={pending ? 'think' : 'stand'} track />
      </div>
      <h1 id="room-msg-title">{title}</h1>
      {body && <p>{body}</p>}
      {!pending && (
        <Link className="btn btn-secondary" to="/rooms">
          {t('rooms.backToRooms')}
        </Link>
      )}
    </section>
  )
}

type Room = ReturnType<typeof useRoom>

/** Pip in the corner of the room, saying the latest thing that happened */
type TimedLine = PipLine & { at: number }

function RoomPip({ room, idle, pose = 'stand', game }: { room: Room; idle: string; pose?: PipPose; game?: TimedLine | null }) {
  const t = useT()
  const e = room.event
  // A game's own line and room events (joins, a new host) take turns: whichever is newer shows
  if (game && (!e || game.at >= e.at)) {
    return (
      <div className="room-pip" aria-hidden="true">
        <SpeechBubble line={game.text} lineKey={game.key} tail="down" />
        <div className="room-pip-art">
          <Pip pose={game.pose} track lean />
        </div>
      </div>
    )
  }
  const line = e ? t(EVENT_LINE[e.kind], { name: e.name }) : idle
  const shownPose: PipPose = e?.kind === 'right' ? 'cheer' : e?.kind === 'wrong' ? 'think' : e?.kind === 'join' ? 'wave' : pose
  return (
    <div className="room-pip" aria-hidden="true">
      <SpeechBubble line={line} lineKey={e?.id ?? 'idle'} tail="down" />
      <div className="room-pip-art">
        <Pip pose={shownPose} track lean />
      </div>
    </div>
  )
}

const TEAM_NAME = ['rooms.teamA', 'rooms.teamB'] as const satisfies readonly TKey[]
const TEAMS: readonly Team[] = [0, 1]

/** `teams` is given in the lobby of a team game, so the host can move people across */
function PlayerRow({ m, room, score, teams }: { m: Member; room: Room; score?: number; teams?: Teams }) {
  const t = useT()
  const isHost = m.id === room.state?.hostId
  const isMe = m.id === room.me.id
  return (
    <li className="seat" data-filled data-me={isMe || undefined}>
      <LogoMark size={32} scarf={m.scarf} />
      <span className="seat-name" translate="no">
        {m.name}
      </span>
      {isMe && <span className="seat-tag">{t('rooms.you')}</span>}
      {isHost && (
        <span className="seat-tag seat-host" title={t('rooms.host')}>
          <Crown aria-hidden="true" />
          <span className="visually-hidden">{t('rooms.host')}</span>
        </span>
      )}
      {score !== undefined && <span className="seat-score">{t(boardFor(room.state?.game ?? '')?.scoreIn === 'stars' ? 'rooms.stars' : 'rooms.points', { n: signed(score) })}</span>}
      {room.isHost && teams && (
        <button type="button" className="seat-swap" aria-label={t('rooms.toTeam', { name: m.name, team: t(TEAM_NAME[teams[m.id] ? 0 : 1]) })} onClick={() => room.actions.setTeams({ ...teams, [m.id]: teams[m.id] ? 0 : 1 })}>
          <ArrowLeftRight aria-hidden="true" />
          {t('rooms.move')}
        </button>
      )}
      {room.isHost && !isMe && room.state?.phase === 'lobby' && (
        <button type="button" className="seat-remove" aria-label={t('rooms.remove', { name: m.name })} onClick={() => room.actions.kick(m.id)}>
          <X aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

function LeaveButton({ room, onLeave }: { room: Room; onLeave: () => void }) {
  const t = useT()
  const [confirming, setConfirming] = useState(false)
  if (!room.isHost) {
    return (
      <button type="button" className="btn btn-quiet lobby-close" onClick={onLeave}>
        <LogOut aria-hidden="true" />
        {t('rooms.leaveRoom')}
      </button>
    )
  }
  return confirming ? (
    <span className="lobby-confirm">
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          room.actions.close()
          window.setTimeout(onLeave, 250)
        }}
      >
        {t('rooms.closeConfirm')}
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => setConfirming(false)}>
        {t('common.cancel')}
      </button>
    </span>
  ) : (
    <button type="button" className="btn btn-quiet lobby-close" onClick={() => setConfirming(true)}>
      <X aria-hidden="true" />
      {t('rooms.closeRoom')}
    </button>
  )
}

function Lobby({ code, room, onLeave }: { code: string; room: Room; onLeave: () => void }) {
  const t = useT()
  const state = room.state!
  const game = getGame(state.game) ?? roomGames[0]
  const board = boardFor(game.slug)
  const { sizes } = sizesFor(game.slug)
  const [copied, setCopied] = useState<null | 'code' | 'link'>(null)
  const invite = `${window.location.origin}/rooms?join=${code}`
  const seated = room.members.slice(0, state.size)
  const needs = Math.max(2, game.players.room?.[0] ?? 2)
  const teams = board?.teams ? teamsOf(seated.map((m) => m.id), state.teams) : undefined
  const split = !!teams && seated.length >= TWO_TEAMS_FROM
  const teamEmpty = split && !isRace(teams)
  const canStart = seated.length >= needs && !teamEmpty
  // A row of open seats is enough to show there is room; the count says how many
  const open = Math.max(0, Math.min(state.size - seated.length, 3))

  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? code : invite)
      setCopied(what)
      window.setTimeout(() => setCopied(null), 1800)
    } catch {
      // Clipboard can be blocked; the code and QR are on screen instead
    }
  }
  const share = async () => {
    try {
      await navigator.share({ title: 'Xentinel', text: t('rooms.shareText', { code }), url: invite })
    } catch {
      // Cancelled, or not supported
    }
  }

  return (
    <section className="lobby" aria-labelledby="lobby-title">
      <div className="lobby-head">
        <div>
          <p className="lobby-game">
            {game.name}
            <span>{t(`depth.${state.depth}`)}</span>
            {board && <span>{state.rounds === 1 ? t('rooms.roundsOne') : t('rooms.roundsCount', { n: state.rounds })}</span>}
            {board && (
              <span translate="no">{board.summary(board.readOptions(state.options), t)}</span>
            )}
          </p>
          <h1 id="lobby-title" className="visually-hidden">
            {t('rooms.lobbyTitle', { code })}
          </h1>
          <div className="code-display" aria-hidden="true" translate="no">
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
            {'share' in navigator && (
              <button type="button" className="btn btn-secondary" onClick={share}>
                <Share2 aria-hidden="true" />
                {t('rooms.share')}
              </button>
            )}
          </div>
          <span className="visually-hidden" role="status">
            {copied ? t('common.copied') : ''}
          </span>
        </div>
        <div className="lobby-qr">
          <QrCode value={invite} label={t('rooms.qrLabel', { code })} />
        </div>
      </div>

      <div className="lobby-body">
        <div className="lobby-players">
          <div className="lobby-players-head">
            <h2>{t('rooms.players')}</h2>
            <span>{t('rooms.playersCount', { n: seated.length, max: state.size })}</span>
          </div>
          {teams && !split && <p className="ctl-hint team-note">{t('rooms.oneTeam', { n: TWO_TEAMS_FROM })}</p>}
          {split &&
            TEAMS.map((k) => (
              <div key={k} className="team">
                <h3 className="team-name">{t(TEAM_NAME[k])}</h3>
                <ul className="seats">
                  {seated
                    .filter((m) => teams[m.id] === k)
                    .map((m) => (
                      <PlayerRow key={m.id} m={m} room={room} teams={teams} />
                    ))}
                </ul>
              </div>
            ))}
          {split && room.isHost && (
            <button type="button" className="btn btn-secondary team-shuffle" onClick={() => room.actions.setTeams(shuffleTeams(seated.map((m) => m.id)))}>
              <Shuffle aria-hidden="true" />
              {t('rooms.shuffleTeams')}
            </button>
          )}
          <ul className="seats">
            {!split && seated.map((m) => <PlayerRow key={m.id} m={m} room={room} />)}
            {Array.from({ length: open }, (_, i) => (
              <li key={`open-${i}`} className="seat">
                <span className="seat-empty">{t('rooms.emptySeat')}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="lobby-side">
          <RoomPip room={room} idle={room.isHost ? t('rooms.pipHost') : t('rooms.pipGuest', { name: room.host?.name ?? '' })} />

          {room.isHost ? (
            <div className="lobby-controls">
              <div className="field-row">
                <label htmlFor="lobby-game" className="ctl-label">
                  {t('rooms.game')}
                </label>
                <select id="lobby-game" className="select" value={state.game} onChange={(e) => room.actions.setGame(e.target.value, boardFor(e.target.value)?.defaultRounds)}>
                  {roomGames.map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <Choice
                legend={t('play.depth')}
                value={state.depth}
                onChange={room.actions.setDepth}
                options={[
                  { value: 'shallow', label: t('depth.shallow') },
                  { value: 'mid', label: t('depth.mid') },
                  { value: 'deep', label: t('depth.deep') },
                ]}
              />
              {board && <board.Options options={board.readOptions(state.options, state.depth)} depth={state.depth} onChange={room.actions.setOption} />}
              {board && (
                <Choice
                  legend={t('play.rounds')}
                  value={String(state.rounds)}
                  onChange={(v) => room.actions.setRounds(Number(v))}
                  options={board.rounds.map((n) => ({ value: String(n), label: String(n) }))}
                />
              )}
              <Choice
                legend={t('rooms.maxPlayers')}
                value={String(state.size)}
                onChange={(v) => room.actions.setSize(Number(v))}
                options={sizes.map((n) => ({ value: String(n), label: String(n), disabled: n < seated.length }))}
              />
            </div>
          ) : null}
        </div>

        <div className="lobby-actions">
          {room.isHost ? (
            <>
              <button type="button" className="btn btn-primary" disabled={!canStart} aria-describedby={canStart ? undefined : 'start-needs'} onClick={() => room.actions.start(board ? board.firstBoard() : undefined, board?.startScore, teams)}>
                {t('rooms.startGame')}
              </button>
              {!canStart && (
                <p id="start-needs" className="ctl-hint">
                  {teamEmpty ? t('rooms.teamEmpty') : t('rooms.startNeeds', { n: needs })}
                </p>
              )}
            </>
          ) : (
            <p className="lobby-wait">{t('rooms.waitingHost', { name: room.host?.name ?? '' })}</p>
          )}
          <LeaveButton room={room} onLeave={onLeave} />
        </div>
      </div>

    </section>
  )
}

function Scoreboard({ room, state }: { room: Room; state: RoomState }) {
  const t = useT()
  const ranked = room.members
    .filter((m) => m.id in state.scores)
    .sort((a, b) => (state.scores[b.id] ?? 0) - (state.scores[a.id] ?? 0))
  const race = !!boardFor(state.game)?.teams && isRace(state.teams)
  return (
    <div className="lobby-players room-scores">
      <div className="lobby-players-head">
        <h2>{t('rooms.scores')}</h2>
      </div>
      {race ? (
        TEAMS.map((k) => (
          <div key={k} className="team">
            <h3 className="team-name">
              {t(TEAM_NAME[k])}
              <span className="seat-score">{t('rooms.points', { n: signed(teamScore(k, state.teams!, state.scores)) })}</span>
            </h3>
            <ul className="seats">
              {ranked
                .filter((m) => state.teams![m.id] === k)
                .map((m) => (
                  <PlayerRow key={m.id} m={m} room={room} />
                ))}
            </ul>
          </div>
        ))
      ) : (
        <ol className="seats">
          {ranked.map((m) => (
            <PlayerRow key={m.id} m={m} room={room} score={state.scores[m.id] ?? 0} />
          ))}
        </ol>
      )}
    </div>
  )
}

function Countdown({ from }: { from: number }) {
  const t = useT()
  const [now, setNow] = useState(from)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(id)
  }, [])
  const left = Math.max(1, 3 - Math.floor((now - from) / 1000))
  return (
    <div className="room-countdown" role="status">
      <span className="visually-hidden">{t('rooms.countdown', { n: left })}</span>
      <span aria-hidden="true" key={left}>
        {left}
      </span>
    </div>
  )
}

function Match({ room, onLeave }: { room: Room; onLeave: () => void }) {
  const t = useT()
  const state = room.state!
  const game = getGame(state.game) ?? roomGames[0]
  const board = boardFor(game.slug)
  const playing = state.phase === 'playing'
  const iAmIn = room.me.id in state.scores
  const locked = state.lockedOut.includes(room.me.id)
  const buzzer = room.members.find((m) => m.id === state.buzzed)
  const canBuzz = !board && playing && iAmIn && !state.buzzed && !locked
  const [pip, setPip] = useState<TimedLine | null>(null)
  const onPip = useCallback((l: PipLine) => setPip((p) => (p?.key === l.key && p.text === l.text ? p : { ...l, at: Date.now() })), [])
  const lastQuestion = state.round >= state.rounds

  // The lobby or a long reveal may leave a phone scrolled past the board, with the clock
  // already running: a match and each of its rounds start with the board in view
  const stageRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = stageRef.current
    if (el && el.getBoundingClientRect().top < parseFloat(getComputedStyle(el).scrollMarginTop)) el.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [playing, state.round])

  // Space buzzes, unless focus is in a field or on another control
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      const el = e.target as HTMLElement
      if (el.closest('input, select, textarea, button, a')) return
      e.preventDefault()
      if (canBuzz) room.actions.buzz()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canBuzz, room.actions])

  let status = t('rooms.waitingBuzz')
  if (buzzer) status = buzzer.id === room.me.id ? t('rooms.youBuzzed') : t('rooms.buzzedFirst', { name: buzzer.name })
  else if (locked) status = t('rooms.lockedOut')

  return (
    <section className="match" aria-labelledby="match-title">
      <header className="match-head">
        <div>
          <h1 id="match-title">{game.name}</h1>
          <p>{t('rooms.round', { n: state.round, total: state.rounds })}</p>
        </div>
        <LeaveButton room={room} onLeave={onLeave} />
      </header>

      <div className="match-grid">
        <div ref={stageRef} className="match-stage">
          {state.phase === 'countdown' && room.countdownFrom && <Countdown from={room.countdownFrom} />}
          {board ? (
            <>
              <board.Room room={room} onPip={onPip} />
              {room.isHost && (
                <div className="judge" role="group" aria-label={t('rooms.judge')}>
                  <button type="button" className="btn btn-quiet" onClick={room.actions.end}>
                    {t('rooms.endGame')}
                  </button>
                </div>
              )}
            </>
          ) : (
          <>
          <p className="match-note">{t('rooms.buzzerNote', { game: game.name })}</p>

          <p className="match-status" data-state={buzzer ? 'buzzed' : locked ? 'locked' : 'open'}>
            {status}
          </p>

          {iAmIn && (
            <button
              type="button"
              className="buzzer"
              disabled={!canBuzz}
              data-mine={buzzer?.id === room.me.id || undefined}
              onPointerDown={(e) => {
                // Pointer down, not click: on a phone every millisecond counts
                if (!canBuzz) return
                e.preventDefault()
                room.actions.buzz()
              }}
              onClick={(e) => {
                // Keyboard activation still works through click
                if (e.detail === 0 && canBuzz) room.actions.buzz()
              }}
            >
              {t('rooms.buzz')}
            </button>
          )}
          {iAmIn && <p className="ctl-hint buzzer-hint">{t('rooms.buzzKey')}</p>}

          {room.isHost && (
            <div className="judge" role="group" aria-label={t('rooms.judge')}>
              <button type="button" className="btn btn-secondary judge-right" disabled={!state.buzzed} onClick={() => room.actions.judge(true)}>
                <Check aria-hidden="true" />
                {t('rooms.right')}
              </button>
              <button type="button" className="btn btn-secondary judge-wrong" disabled={!state.buzzed} onClick={() => room.actions.judge(false)}>
                <X aria-hidden="true" />
                {t('rooms.wrong')}
              </button>
              <button type="button" className="btn btn-quiet" disabled={!playing} onClick={room.actions.nextRound}>
                {lastQuestion ? t('rooms.showResults') : t('rooms.nextQuestion')}
              </button>
              <button type="button" className="btn btn-quiet" onClick={room.actions.end}>
                {t('rooms.endGame')}
              </button>
            </div>
          )}
          </>
          )}
        </div>

        <div className="match-side">
          <RoomPip room={room} idle={t('rooms.waitingBuzz')} game={board ? pip : null} />
          <Scoreboard room={room} state={state} />
        </div>
      </div>
    </section>
  )
}

function Results({ room, onLeave }: { room: Room; onLeave: () => void }) {
  const t = useT()
  const state = room.state!
  const ranked = room.members.filter((m) => m.id in state.scores).sort((a, b) => (state.scores[b.id] ?? 0) - (state.scores[a.id] ?? 0))
  const top = ranked[0] ? (state.scores[ranked[0].id] ?? 0) : 0
  const winners = ranked.filter((m) => (state.scores[m.id] ?? 0) === top)
  let headline = winners.length === 1 ? t('rooms.winner', { name: winners[0].name }) : t('rooms.tie')
  if (boardFor(state.game)?.teams) {
    const [a, b] = TEAMS.map((k) => teamScore(k, state.teams ?? {}, state.scores))
    if (!isRace(state.teams)) headline = t('rooms.teamTotal', { n: a })
    else headline = a === b ? t('rooms.teamTie') : t('rooms.teamWins', { team: t(TEAM_NAME[a > b ? 0 : 1]) })
  }

  return (
    <section className="match results-room" aria-labelledby="results-title">
      <header className="match-head">
        <div>
          <p>{t('rooms.resultsTitle')}</p>
          <h1 id="results-title">
            <Trophy aria-hidden="true" />
            {headline}
          </h1>
        </div>
        <LeaveButton room={room} onLeave={onLeave} />
      </header>
      <div className="match-grid">
        <Scoreboard room={room} state={state} />
        <div className="match-side">
          <RoomPip room={room} idle={headline} pose="cheer" />
          {room.isHost ? (
            <button type="button" className="btn btn-primary" onClick={room.actions.backToLobby}>
              {t('rooms.backToLobby')}
            </button>
          ) : (
            <p className="lobby-wait">{t('rooms.waitingAgain', { name: room.host?.name ?? '' })}</p>
          )}
        </div>
      </div>
    </section>
  )
}
