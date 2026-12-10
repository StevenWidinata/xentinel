import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, Check, CircleHelp, Pause, Play as PlayIcon, RotateCcw, Timer, Trophy, Volume2, VolumeX, X } from 'lucide-react'
import { getGame, type Game, type Mode } from '../data/games'
import { GamePreview } from '../components/GamePreview'
import { Pip } from '../components/Pip'
import { SpeechBubble } from '../components/SpeechBubble'
import { LogoMark } from '../components/Logo'
import { Choice, Dialog, Keycap } from '../components/ui/Controls'
import { MODE_ICON, useGameCopy } from '../lib/gameMeta'
import { useT, type TKey } from '../i18n'
import { useSettings, type Depth } from '../store/settings'
import { useScores } from '../store/scores'
import { useReducedMotion } from '../hooks/usePreferences'
import { buzzDevice, play } from '../lib/sound'
import { Pending } from './Pending'
import { usePageTitle } from '../hooks/usePageTitle'
import { boardFor, type BoardInfo, type GameOptions } from '../games'
import './Play.css'

const ROUNDS = 5
const ROUND_SECONDS: Record<Depth, number> = { shallow: 60, mid: 45, deep: 30 }
const SEEN_KEY = 'xentinel-seen-howto'

/** Games whose how-to has been shown; a missing, blocked or malformed entry counts as none seen */
function readSeen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

interface Player {
  id: string
  name: string
  scarf: string
  key?: string
}

/** A score as it reads, with a real minus sign when a game takes points away */
const signed = (n: number) => (n < 0 ? `−${-n}` : String(n))

/* ---------- Game state ---------- */

interface MatchState {
  round: number
  timeLeft: number
  scores: Record<string, number>
  correct: number
  wrong: number
  buzzed: string | null
  lockedOut: string[]
  flash: { id: string; kind: 'right' | 'wrong' } | null
  elapsed: number
  /** Right answers in a row, per player; a miss or a round won by someone else ends a run */
  streak: Record<string, number>
  bestStreak: number
  /** Who scored this round, so everyone else's run ends when it moves on */
  scored: string | null
}

type Action =
  | { type: 'reset'; players: Player[]; seconds: number }
  | { type: 'tick'; seconds: number }
  | { type: 'buzz'; id: string }
  | { type: 'point'; id: string; amount?: number }
  | { type: 'wrong'; id: string; penalty?: number }
  | { type: 'hold'; id: string }
  | { type: 'nextRound'; seconds: number }
  | { type: 'clearFlash' }

function reducer(s: MatchState, a: Action): MatchState {
  switch (a.type) {
    case 'reset':
      return {
        round: 1,
        timeLeft: a.seconds,
        scores: Object.fromEntries(a.players.map((p) => [p.id, 0])),
        correct: 0,
        wrong: 0,
        buzzed: null,
        lockedOut: [],
        flash: null,
        elapsed: 0,
        streak: {},
        bestStreak: 0,
        scored: null,
      }
    case 'tick':
      return { ...s, timeLeft: Math.max(0, s.timeLeft - 1), elapsed: s.elapsed + 1 }
    case 'buzz':
      if (s.buzzed || s.lockedOut.includes(a.id)) return s
      return { ...s, buzzed: a.id }
    case 'point': {
      const run = (s.streak[a.id] ?? 0) + 1
      return {
        ...s,
        streak: { ...s.streak, [a.id]: run },
        bestStreak: Math.max(s.bestStreak, run),
        scored: a.id,
        scores: { ...s.scores, [a.id]: (s.scores[a.id] ?? 0) + (a.amount ?? 100) },
        correct: s.correct + 1,
        buzzed: null,
        lockedOut: [],
        flash: { id: a.id, kind: 'right' },
      }
    }
    case 'wrong':
      return {
        ...s,
        streak: { ...s.streak, [a.id]: 0 },
        wrong: s.wrong + 1,
        scores: a.penalty ? { ...s.scores, [a.id]: (s.scores[a.id] ?? 0) + a.penalty } : s.scores,
        buzzed: null,
        lockedOut: [...s.lockedOut, a.id],
        flash: { id: a.id, kind: 'wrong' },
      }
    case 'hold':
      return { ...s, buzzed: null, lockedOut: [...s.lockedOut, a.id] }
    case 'nextRound':
      return {
        ...s,
        round: s.round + 1,
        timeLeft: a.seconds,
        buzzed: null,
        lockedOut: [],
        elapsed: s.elapsed + 1,
        streak: s.scored ? { [s.scored]: s.streak[s.scored] ?? 0 } : {},
        scored: null,
      }
    case 'clearFlash':
      return { ...s, flash: null }
  }
}

/* ---------- Route ---------- */

export function Play() {
  const { slug } = useParams()
  const game = getGame(slug)
  if (!game) return <Pending title="notFound.title" body="notFound.body" pose="stand" />
  return <PlayGame key={game.slug} game={game} />
}

type Phase = 'setup' | 'countdown' | 'playing' | 'results'

function PlayGame({ game }: { game: Game }) {
  const t = useT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const settings = useSettings()
  const reduced = useReducedMotion()
  const submitScore = useScores((s) => s.submit)
  const board = boardFor(game.slug)

  // Setup choices, kept in the URL so "Change setup" and reloads keep them
  const playable = game.modes.filter((m) => m !== 'room')
  const modeParam = params.get('mode') as Mode | null
  const mode: Mode = modeParam && game.modes.includes(modeParam) ? modeParam : (playable[0] ?? 'room')
  const depthParam = params.get('depth') as Depth | null
  const depth: Depth = depthParam && ['shallow', 'mid', 'deep'].includes(depthParam) ? depthParam : settings.defaultDepth

  // Games with their own board let players pick the match length
  const roundsParam = Number(params.get('rounds'))
  const rounds = board ? (board.rounds.includes(roundsParam) ? roundsParam : board.defaultRounds) : ROUNDS
  // A game's own choices, such as Iceberg Sum's operations
  const optionsKey = board ? board.optionIds.map((id) => `${id}=${params.get(id) ?? ''}`).join('&') : ''
  const options: GameOptions = useMemo(
    () => (board ? board.readOptions(Object.fromEntries(board.optionIds.map((id) => [id, params.get(id)])), depth) : {}),
    // optionsKey stands in for the params it was built from
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board, optionsKey, depth],
  )
  // Best scores for those games are kept per match length and per choice, so a long match never beats a short one unfairly
  const scoreKey = board ? [game.slug, rounds, board.scoreTag(options)].filter(Boolean).join('/') : game.slug
  const best = useScores((s) => s.best[scoreKey])

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    next.set(k, v)
    setParams(next, { replace: true })
  }

  const players: Player[] = useMemo(() => {
    if (mode === 'device') {
      const max = game.players.device?.[1] ?? 4
      return settings.localPlayers.slice(0, max)
    }
    return [{ id: 'you', name: settings.playerName || t('play.you'), scarf: settings.playerScarf }]
  }, [mode, game.players.device, settings.localPlayers, settings.playerName, settings.playerScarf, t])

  const [phase, setPhase] = useState<Phase>('setup')
  usePageTitle(phase === 'results' ? `${t('play.resultsTitle')}, ${game.name}` : phase === 'setup' ? t('play.setupTitle', { game: game.name }) : game.name)
  const [paused, setPaused] = useState(false)
  const [howTo, setHowTo] = useState<null | 'setup' | 'start' | 'pause'>(null)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [count, setCount] = useState(3)
  // A fresh id per match, so a restarted match deals new rounds
  const [matchId, setMatchId] = useState(0)
  // On a shared device, buzzer keys and name taps only count while the board says so
  const [buzzOpen, setBuzzOpen] = useState(false)
  const [result, setResult] = useState<{ newBest: boolean; previousBest?: number } | null>(null)
  const [match, dispatch] = useReducer(reducer, undefined, () =>
    reducer({} as MatchState, { type: 'reset', players, seconds: ROUND_SECONDS[depth] }),
  )
  const seconds = ROUND_SECONDS[depth]
  // Timers read the latest match through this ref instead of re-subscribing every second
  const matchRef = useRef(match)
  useEffect(() => {
    matchRef.current = match
  }, [match])

  /* Start: first time on this game shows how to play, then the countdown */
  const begin = () => {
    if (mode === 'room') {
      navigate(`/rooms?game=${game.slug}`)
      return
    }
    const seen = readSeen()
    if (settings.hints && !seen.includes(game.slug)) {
      setHowTo('start')
      return
    }
    launch()
  }

  const launch = () => {
    dispatch({ type: 'reset', players, seconds })
    setMatchId((n) => n + 1)
    // The arena opens at the top, even when Start sat further down the setup page
    window.scrollTo({ top: 0 })
    setResult(null)
    setPaused(false)
    if (settings.countdown) {
      setCount(3)
      setPhase('countdown')
    } else {
      play('go')
      setPhase('playing')
    }
  }

  const closeHowTo = () => {
    const from = howTo
    setHowTo(null)
    const seen = readSeen()
    if (!seen.includes(game.slug)) {
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, game.slug].slice(-50)))
      } catch {
        // Storage full or blocked: the how-to simply shows again next time
      }
    }
    if (from === 'start') launch()
  }

  /* Countdown 3, 2, 1, go */
  useEffect(() => {
    if (phase !== 'countdown') return
    if (count === 0) {
      play('go')
      buzzDevice(60)
      const id = window.setTimeout(() => setPhase('playing'), reduced ? 200 : 450)
      return () => window.clearTimeout(id)
    }
    play('tick')
    const id = window.setTimeout(() => setCount((c) => c - 1), 800)
    return () => window.clearTimeout(id)
  }, [phase, count, reduced])

  const finish = useCallback(() => {
    setPhase('results')
    play('win')
    if (mode === 'solo') {
      const score = matchRef.current.scores.you ?? 0
      const previousBest = best?.[depth]
      const newBest = submitScore(scoreKey, depth, score)
      setResult({ newBest, previousBest })
    } else {
      setResult({ newBest: false })
    }
  }, [mode, best, depth, submitScore, scoreKey])

  /* Round clock: when a round runs out, move on or finish */
  useEffect(() => {
    if (phase !== 'playing' || paused || howTo || confirmQuit) return
    const id = window.setInterval(() => {
      const m = matchRef.current
      // A game with its own board runs its own rounds; the clock only counts time played
      if (board) dispatch({ type: 'tick', seconds })
      else if (m.timeLeft > 1) dispatch({ type: 'tick', seconds })
      else if (m.round >= ROUNDS) {
        dispatch({ type: 'tick', seconds })
        finish()
      } else dispatch({ type: 'nextRound', seconds })
    }, 1000)
    return () => window.clearInterval(id)
  }, [phase, paused, howTo, confirmQuit, seconds, finish, board])

  useEffect(() => {
    if (!match.flash) return
    const id = window.setTimeout(() => dispatch({ type: 'clearFlash' }), 700)
    return () => window.clearTimeout(id)
  }, [match.flash])

  const buzz = (id: string) => {
    if (match.buzzed || match.lockedOut.includes(id)) return
    dispatch({ type: 'buzz', id })
    play('buzz')
    buzzDevice(40)
  }

  /* Keyboard: buzzer keys, P or Escape to pause, ? for how to play */
  useEffect(() => {
    if (phase !== 'playing') return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, dialog')) return
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        e.preventDefault()
        setPaused(true)
        return
      }
      if (e.key === '?') {
        setHowTo('pause')
        return
      }
      if (mode === 'device' && !paused && (!board || buzzOpen)) {
        const p = players.find((x) => x.key === e.key.toUpperCase())
        if (p) {
          // The buzz is the whole keypress: the letter must not land in the answer field that opens
          e.preventDefault()
          buzz(p.id)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const award = (id: string, amount?: number) => {
    dispatch({ type: 'point', id, amount })
    play('correct')
    buzzDevice(25)
  }
  const miss = (id: string) => {
    dispatch({ type: 'wrong', id })
    play('wrong')
    buzzDevice(80)
  }

  const quit = () => {
    setConfirmQuit(false)
    setPaused(false)
    setPhase('setup')
  }
  const requestQuit = () => (settings.confirmQuit ? setConfirmQuit(true) : quit())

  /* ---------- Render ---------- */

  return (
    <div className="play" data-phase={phase}>
      {phase === 'setup' && (
        <Setup
          game={game}
          mode={mode}
          depth={depth}
          players={players}
          onMode={(m) => setParam('mode', m)}
          onDepth={(d) => setParam('depth', d)}
          roundChoices={board?.rounds}
          rounds={rounds}
          onRounds={(n) => setParam('rounds', String(n))}
          board={board}
          options={options}
          onOption={setParam}
          onStart={begin}
          onHowTo={() => setHowTo('setup')}
        />
      )}

      {(phase === 'countdown' || phase === 'playing') && (
        <Arena
          game={game}
          mode={mode}
          players={players}
          match={match}
          seconds={seconds}
          rounds={rounds}
          onChip={mode === 'device' && buzzOpen ? buzz : undefined}
          board={
            board && (
              <board.Local
                key={`${matchId}-${match.round}`}
                mode={mode === 'device' ? 'device' : 'solo'}
                depth={depth}
                options={options}
                streaks={match.streak}
                last={match.round >= rounds}
                players={players}
                buzzed={match.buzzed}
                lockedOut={match.lockedOut}
                paused={paused || !!howTo || confirmQuit || phase !== 'playing'}
                onBuzzOpen={setBuzzOpen}
                onPoint={award}
                onWrong={(id, penalty) => dispatch({ type: 'wrong', id, penalty })}
                onHold={(id) => dispatch({ type: 'hold', id })}
                onNext={() => {
                  if (match.round >= rounds) return finish()
                  dispatch({ type: 'nextRound', seconds })
                  // The next round starts at the top: Next often sits low on a phone, under a tall reveal
                  window.scrollTo({ top: 0 })
                }}
              />
            )
          }
          onPause={() => setPaused(true)}
          onHowTo={() => setHowTo('pause')}
          onPoint={award}
          onWrong={miss}
          onNextRound={() => (match.round >= rounds ? finish() : dispatch({ type: 'nextRound', seconds }))}
          onEnd={finish}
          inert={phase === 'countdown'}
        />
      )}

      {phase === 'countdown' && (
        <div className="countdown" role="status" aria-live="assertive">
          <span key={count} className="countdown-n">
            {count > 0 ? count : t('play.go')}
          </span>
          <span className="visually-hidden">{count > 0 ? t('play.countdownLabel', { n: count }) : t('play.go')}</span>
        </div>
      )}

      {phase === 'results' && (
        <Results
          game={game}
          mode={mode}
          depth={depth}
          players={players}
          match={match}
          result={result}
          rounds={board ? rounds : undefined}
          totalRounds={rounds}
          summary={board ? board.summary(options, t) : undefined}
          onAgain={launch}
          onSetup={() => setPhase('setup')}
        />
      )}

      <HowToDialog game={game} open={howTo !== null} onClose={closeHowTo} />

      <Dialog open={paused && !howTo && !confirmQuit} onClose={() => setPaused(false)} title={t('play.paused')}>
        <div className="pause-menu">
          <button type="button" className="btn btn-primary" data-autofocus onClick={() => setPaused(false)}>
            <PlayIcon aria-hidden="true" />
            {t('play.resume')}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setHowTo('pause')}>
            <CircleHelp aria-hidden="true" />
            {t('play.howToPlay')}
          </button>
          <div className="pause-toggles">
            <button
              type="button"
              className="pause-toggle"
              aria-pressed={!settings.muted}
              onClick={() => settings.set('muted', !settings.muted)}
            >
              {settings.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
              {t('play.soundOn')}
            </button>
            <button
              type="button"
              className="pause-toggle"
              aria-pressed={settings.showTimer}
              onClick={() => settings.set('showTimer', !settings.showTimer)}
            >
              <Timer aria-hidden="true" />
              {t('play.timerShown')}
            </button>
          </div>
          <div className="pause-row">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setPaused(false)
                launch()
              }}
            >
              <RotateCcw aria-hidden="true" />
              {t('play.restart')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={requestQuit}>
              <X aria-hidden="true" />
              {t('play.quit')}
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={confirmQuit}
        onClose={() => setConfirmQuit(false)}
        title={t('play.quitConfirmTitle')}
        actions={
          <>
            <button type="button" className="btn btn-secondary" data-autofocus onClick={() => setConfirmQuit(false)}>
              {t('play.keepPlaying')}
            </button>
            <button type="button" className="btn btn-primary" onClick={quit}>
              {t('play.quitConfirm')}
            </button>
          </>
        }
      >
        {t('play.quitConfirmBody')}
      </Dialog>
    </div>
  )
}

/* ---------- Setup ---------- */

interface SetupProps {
  game: Game
  mode: Mode
  depth: Depth
  players: Player[]
  onMode: (m: Mode) => void
  onDepth: (d: Depth) => void
  /** Match lengths to pick from, for games that have them */
  roundChoices?: readonly number[]
  rounds: number
  onRounds: (n: number) => void
  /** The game's own board, whose own choices show under the depth */
  board: BoardInfo | null
  options: GameOptions
  onOption: (id: string, value: string) => void
  onStart: () => void
  onHowTo: () => void
}

const MODE_LINE = { solo: 'pip.setupSolo', device: 'pip.setupDevice', room: 'pip.setupRoom' } as const
const DEPTH_LINE = { shallow: 'pip.setupShallow', mid: 'pip.setupMid', deep: 'pip.setupDeep' } as const

function Setup({ game, mode, depth, players, onMode, onDepth, roundChoices, rounds, onRounds, board, options, onOption, onStart, onHowTo }: SetupProps) {
  const t = useT()
  const copy = useGameCopy(game)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Pip comments on whatever was changed last: the way to play or the depth
  const [said, setSaid] = useState<{ key: TKey; id: number }>({ key: MODE_LINE[mode], id: 0 })
  const lastChoice = useRef({ mode, depth })
  useEffect(() => {
    const prev = lastChoice.current
    lastChoice.current = { mode, depth }
    if (prev.mode !== mode) setSaid((s) => ({ key: MODE_LINE[mode], id: s.id + 1 }))
    else if (prev.depth !== depth) setSaid((s) => ({ key: DEPTH_LINE[depth], id: s.id + 1 }))
  }, [mode, depth])
  // Coming back from a game (quit or change setup) puts focus at the top of the form
  useEffect(() => {
    if (document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section className="setup container" aria-labelledby="setup-title">
      <Link to={`/games/${game.slug}`} className="detail-back">
        <ArrowLeft aria-hidden="true" />
        {t('play.back', { game: game.name })}
      </Link>

      <div className="setup-grid">
        <div className="setup-card">
          <h1 id="setup-title" ref={headingRef} tabIndex={-1}>
            {t('play.setupTitle', { game: game.name })}
          </h1>
          <p className="setup-lead">{copy.tagline}</p>

          <Choice
            legend={t('play.way')}
            variant="cards"
            value={mode}
            onChange={onMode}
            options={(['solo', 'device', 'room'] as Mode[]).map((m) => {
              const Icon = MODE_ICON[m]
              const range = m === 'device' ? game.players.device : m === 'room' ? game.players.room : undefined
              return {
                value: m,
                label: t(`modes.${m}`),
                // A mode the game leaves out says so, rather than a player count it doesn't have
                hint: !game.modes.includes(m)
                  ? t('game.unavailable')
                  : m === 'room'
                    ? t('play.roomNote')
                    : range
                      ? t('library.players', { a: range[0], b: range[1] })
                      : t('library.soloOnly'),
                icon: <Icon aria-hidden="true" />,
                disabled: !game.modes.includes(m),
              }
            })}
          />

          <Choice
            legend={t('play.depth')}
            value={depth}
            onChange={onDepth}
            options={[
              { value: 'shallow', label: t('depth.shallow') },
              { value: 'mid', label: t('depth.mid') },
              { value: 'deep', label: t('depth.deep') },
            ]}
          />

          {board && mode !== 'room' && <board.Options options={options} depth={depth} onChange={onOption} />}

          {roundChoices && mode !== 'room' && (
            <Choice
              legend={t('play.rounds')}
              value={String(rounds)}
              onChange={(v) => onRounds(Number(v))}
              options={roundChoices.map((n) => ({ value: String(n), label: String(n) }))}
            />
          )}

          {mode === 'device' && (
            <div className="setup-players">
              <span className="ctl-label">{t('play.whoPlays')}</span>
              <ul>
                {players.map((p) => (
                  <li key={p.id}>
                    <LogoMark size={28} scarf={p.scarf} />
                    <span className="setup-player-name">{p.name}</span>
                    {p.key && <Keycap>{p.key}</Keycap>}
                  </li>
                ))}
              </ul>
              <Link to="/settings#s-players" className="text-link">
                {t('play.editPlayers')}
              </Link>
            </div>
          )}

          <div className="setup-actions">
            <button type="button" className="btn btn-primary" onClick={onStart}>
              {t('play.start')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onHowTo}>
              {t('play.howToPlay')}
            </button>
          </div>
        </div>

        <div className="setup-stage" aria-hidden="true">
          <div className="detail-slab">
            <GamePreview kind={game.preview} />
          </div>
          <SpeechBubble className="setup-speech" line={t(said.key)} lineKey={said.id} tail="left" />
          <div className="setup-pip">
            <Pip pose={depth === 'deep' ? 'cheer' : 'wave'} track lean />
          </div>
        </div>
      </div>
    </section>
  )
}

/* ---------- Arena: the HUD around where a game board will go ---------- */

interface ArenaProps {
  game: Game
  mode: Mode
  players: Player[]
  match: MatchState
  seconds: number
  rounds: number
  /** The game's own board; without one the arena shows the placeholder board and preview controls */
  board?: ReactNode
  /** When set, tapping a player's chip buzzes for them */
  onChip?: (id: string) => void
  inert: boolean
  onPause: () => void
  onHowTo: () => void
  onPoint: (id: string) => void
  onWrong: (id: string) => void
  onNextRound: () => void
  onEnd: () => void
}

function Arena({ game, mode, players, match, seconds, rounds, board, onChip, inert, onPause, onHowTo, onPoint, onWrong, onNextRound, onEnd }: ArenaProps) {
  const t = useT()
  const showTimer = useSettings((s) => s.showTimer)
  const colorAssist = useSettings((s) => s.colorAssist)
  const low = match.timeLeft <= 10
  const headingRef = useRef<HTMLHeadingElement>(null)
  // When play starts, focus lands on the game so the next Tab reaches its controls
  useEffect(() => {
    if (!inert) headingRef.current?.focus({ preventScroll: true })
  }, [inert])
  const target = match.buzzed ?? players[0].id
  const targetName = players.find((p) => p.id === target)?.name ?? ''

  return (
    <section className="arena" aria-label={game.name} inert={inert || undefined}>
      <header className="hud">
        <div className="hud-inner container">
          <div className="hud-title">
            <h1 ref={headingRef} className="hud-game" tabIndex={-1}>
              {game.name}
            </h1>
            <span className="hud-round">{t('play.round', { n: Math.min(match.round, rounds), total: rounds })}</span>
          </div>

          {showTimer && !board && (
            <div className="hud-timer" data-low={low || undefined} role="timer" aria-label={t('play.timeLeft')}>
              <svg viewBox="0 0 36 36" aria-hidden="true">
                <circle cx="18" cy="18" r="15" className="hud-timer-track" />
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  className="hud-timer-fill"
                  style={{ strokeDashoffset: `${94.25 * (1 - match.timeLeft / seconds)}` }}
                />
              </svg>
              <span>{match.timeLeft}</span>
            </div>
          )}

          <div className="hud-actions">
            <button type="button" className="hud-btn" onClick={onHowTo} aria-label={t('play.howToPlay')}>
              <CircleHelp aria-hidden="true" />
            </button>
            <button type="button" className="hud-btn" onClick={onPause} aria-label={t('play.pause')}>
              <Pause aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="container arena-body">
        <ol className="scoreboard" aria-label={t('play.score')}>
          {players.map((p) => {
            const flash = match.flash?.id === p.id ? match.flash.kind : undefined
            return (
              <li
                key={p.id}
                className="score-chip"
                style={{ '--scarf': p.scarf } as React.CSSProperties}
                data-buzzed={match.buzzed === p.id || undefined}
                data-locked={match.lockedOut.includes(p.id) || undefined}
                data-flash={flash}
              >
                <LogoMark size={32} scarf={p.scarf} />
                <span className="score-name">{p.name}</span>
                {mode === 'device' && p.key && <Keycap>{p.key}</Keycap>}
                <span className="score-value">{signed(match.scores[p.id] ?? 0)}</span>
                {flash && colorAssist && (
                  <span className="score-mark" aria-hidden="true">
                    {flash === 'right' ? <Check /> : <X />}
                  </span>
                )}
                {onChip && !match.lockedOut.includes(p.id) && (
                  <button type="button" className="score-press" onPointerDown={(e) => {
                    // Pointer down, not click: on a shared tablet every millisecond counts
                    e.preventDefault()
                    onChip(p.id)
                  }} onClick={(e) => e.detail === 0 && onChip(p.id)}>
                    <span className="visually-hidden">{t('iceberg.buzzFor', { name: p.name })}</span>
                  </button>
                )}
              </li>
            )
          })}
        </ol>
        <p className="visually-hidden" aria-live="polite">
          {match.buzzed ? t('play.buzzed', { name: players.find((p) => p.id === match.buzzed)?.name ?? '' }) : ''}
        </p>

        {board ?? (
        <>
        <div className="board">
          <div className="board-slab">
            <GamePreview kind={game.preview} />
          </div>
          <div className="board-copy">
            <h2>{t('play.arenaTitle', { game: game.name })}</h2>
            <p>{t('play.arenaBody')}</p>
            {mode === 'device' && (
              <p className="board-keys">
                {t('play.buzzHint', { keys: players.map((p) => `${p.name} ${p.key}`).join(', ') })}
              </p>
            )}
          </div>
        </div>

        <div className="preview-bar" role="group" aria-label={t('play.preview')}>
          <span className="preview-label">{t('play.preview')}</span>
          <div className="preview-buttons">
            {mode === 'device' ? (
              players.map((p) => (
                <button key={p.id} type="button" className="btn btn-secondary" onClick={() => onPoint(p.id)}>
                  <span className="dot" style={{ background: p.scarf }} aria-hidden="true" />
                  {t('play.addPoint', { name: p.name })}
                </button>
              ))
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => onPoint(players[0].id)}>
                <Check aria-hidden="true" />
                {t('play.addPoint', { name: players[0].name })}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => onWrong(target)}>
              <X aria-hidden="true" />
              {t('play.wrong')}
              {mode === 'device' && <span className="preview-who">{targetName}</span>}
            </button>
            <button type="button" className="btn btn-quiet" onClick={onNextRound}>
              {t('play.nextRound')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={onEnd}>
              {t('play.endGame')}
            </button>
          </div>
        </div>
        </>
        )}

        <p className="arena-keys">
          <Keycap>P</Keycap> {t('play.keyPause')}
          <Keycap>?</Keycap> {t('play.keyHelp')}
        </p>
      </div>
    </section>
  )
}

/* ---------- Results ---------- */

interface ResultsProps {
  game: Game
  mode: Mode
  depth: Depth
  players: Player[]
  match: MatchState
  result: { newBest: boolean; previousBest?: number } | null
  /** Set for games whose best scores are kept per match length */
  rounds?: number
  totalRounds: number
  /** The game's own choices, named in a few signs or words */
  summary?: string
  onAgain: () => void
  onSetup: () => void
}

function Results({ game, mode, depth, players, match, result, rounds, totalRounds, summary, onAgain, onSetup }: ResultsProps) {
  const t = useT()
  const ranked = [...players].sort((a, b) => (match.scores[b.id] ?? 0) - (match.scores[a.id] ?? 0))
  const top = match.scores[ranked[0].id] ?? 0
  const tied = ranked.filter((p) => (match.scores[p.id] ?? 0) === top).length > 1
  const solo = mode === 'solo'
  const soloScore = match.scores.you ?? 0
  const attempts = match.correct + match.wrong
  const accuracy = attempts ? Math.round((match.correct / attempts) * 100) : 0
  const mins = Math.floor(match.elapsed / 60)
  const secs = String(match.elapsed % 60).padStart(2, '0')
  const happy = solo ? result?.newBest || soloScore > 0 : !tied
  const againRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    againRef.current?.focus()
  }, [])

  return (
    <section className="results container" aria-labelledby="results-title">
      <div className="results-card">
        <div className="results-pip">
          <Pip pose={happy ? 'cheer' : 'think'} />
          <svg className="pending-floe" viewBox="0 0 200 40" aria-hidden="true">
            <path d="M8 14 40 4h112l40 12-10 14H22Z" fill="var(--ice-hi)" />
            <path d="M22 30h160l-14 8H40Z" fill="var(--ice-low)" />
            <path d="M152 4l40 12-10 14-40-12Z" fill="var(--ice-mid)" />
          </svg>
        </div>

        <div className="results-main">
          <p className="results-kicker">
            {game.name}, {t(`depth.${depth}`)}
            {summary && (
              <>
                , <span translate="no">{summary}</span>
              </>
            )}
          </p>
          <h1 id="results-title">
            {solo ? t('play.soloScore', { n: soloScore }) : tied ? t('play.tie') : t('play.winner', { name: ranked[0].name })}
          </h1>
          {solo && (
            <p className="results-best">
              {result?.newBest ? (
                <>
                  <Trophy aria-hidden="true" />
                  {rounds
                    ? t('play.newBestRounds', { depth: t(`depth.${depth}`), n: rounds })
                    : t('play.newBest', { depth: t(`depth.${depth}`) })}
                </>
              ) : (
                t('play.bestWas', { n: result?.previousBest ?? soloScore })
              )}
            </p>
          )}

          {!solo && (
            <ol className="ranking">
              {ranked.map((p, i) => (
                <li key={p.id} data-first={i === 0 && !tied ? true : undefined}>
                  <span className="rank-n">{i + 1}</span>
                  <LogoMark size={28} scarf={p.scarf} />
                  <span className="rank-name">{p.name}</span>
                  <span className="rank-score">{t('play.points', { n: signed(match.scores[p.id] ?? 0) })}</span>
                </li>
              ))}
            </ol>
          )}

          <dl className="results-stats">
            <div>
              <dt>{t('play.time')}</dt>
              <dd>
                {mins}:{secs}
              </dd>
            </div>
            <div>
              <dt>{t('play.rounds')}</dt>
              <dd>{Math.min(match.round, totalRounds)}</dd>
            </div>
            <div>
              <dt>{t('play.accuracy')}</dt>
              <dd>{accuracy}%</dd>
            </div>
            {rounds !== undefined && (
              <div>
                <dt>{t('play.bestRun')}</dt>
                <dd>{match.bestStreak}</dd>
              </div>
            )}
          </dl>

          <div className="results-actions">
            <button ref={againRef} type="button" className="btn btn-primary" onClick={onAgain}>
              <RotateCcw aria-hidden="true" />
              {t('play.playAgain')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onSetup}>
              {t('play.changeSetup')}
            </button>
            <Link to="/games" className="text-link">
              {t('play.otherGame')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ---------- How to play ---------- */

function HowToDialog({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const t = useT()
  const copy = useGameCopy(game)
  const [step, setStep] = useState(0)
  const total = copy.steps.length
  const last = step === total - 1

  const close = () => {
    onClose()
    setStep(0)
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      size="md"
      title={t('play.tutorialTitle', { game: game.name })}
      actions={
        <>
          {step > 0 && (
            <button type="button" className="btn btn-quiet" onClick={() => setStep((s) => s - 1)}>
              {t('play.prev')}
            </button>
          )}
          <button type="button" className="btn btn-primary" data-autofocus onClick={() => (last ? close() : setStep((s) => s + 1))}>
            {last ? t('play.gotIt') : t('play.next')}
          </button>
        </>
      }
    >
      <div
        className="howto"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' && !last) setStep((s) => s + 1)
          if (e.key === 'ArrowLeft' && step > 0) setStep((s) => s - 1)
        }}
      >
        <div className="howto-slab" aria-hidden="true">
          <GamePreview kind={game.preview} />
        </div>
        <p className="howto-step" aria-live="polite">
          <span className="howto-count">{t('play.step', { n: step + 1, total })}</span>
          <span className="howto-text">{copy.steps[step]}</span>
        </p>
        <div className="howto-dots" aria-hidden="true">
          {copy.steps.map((_, i) => (
            <span key={i} data-on={i === step || undefined} />
          ))}
        </div>
      </div>
    </Dialog>
  )
}
