import { useEffect, useRef, useState } from 'react'
import { Check, Minus, Plus, Volume2 } from 'lucide-react'
import { useT } from '../i18n'
import { SCARF_COLORS, useSettings, type LocalPlayer } from '../store/settings'
import { countBest, useScores } from '../store/scores'
import { play } from '../lib/sound'
import { Choice, Dialog, Keycap, SliderRow, SwitchRow } from '../components/ui/Controls'
import { LogoMark } from '../components/Logo'
import { usePageTitle } from '../hooks/usePageTitle'
import './Settings.css'

const SECTIONS = ['sound', 'display', 'gameplay', 'players', 'language', 'data'] as const
type Section = (typeof SECTIONS)[number]

const SCARF_NAMES = {
  en: ['Signal red', 'Ocean blue', 'Kelp green', 'Amber', 'Violet', 'Slate'],
  id: ['Merah', 'Biru laut', 'Hijau', 'Kuning tua', 'Ungu', 'Abu-abu'],
}

export function Settings() {
  const t = useT()
  const s = useSettings()
  usePageTitle(t('settings.title'))
  const best = useScores((x) => x.best)
  const clearScores = useScores((x) => x.clear)
  const [active, setActive] = useState<Section>('sound')
  const [confirm, setConfirm] = useState<null | 'reset' | 'scores'>(null)
  const [notice, setNotice] = useState('')

  // Highlight the section in view
  useEffect(() => {
    const els = SECTIONS.map((id) => document.getElementById(`s-${id}`)).filter(Boolean) as HTMLElement[]
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id.slice(2) as Section)
      },
      { rootMargin: '-30% 0px -60% 0px' },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  const say = (msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice(''), 3000)
  }

  const scarfOptions = (selected: string, onPick: (c: string) => void, label: string) => (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {SCARF_COLORS.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={selected === c}
          aria-label={SCARF_NAMES[s.language][i]}
          className="swatch"
          style={{ '--swatch': c } as React.CSSProperties}
          onClick={() => onPick(c)}
          onKeyDown={(e) => {
            const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
            if (!dir) return
            e.preventDefault()
            const next = SCARF_COLORS[(i + dir + SCARF_COLORS.length) % SCARF_COLORS.length]
            onPick(next)
            const group = e.currentTarget.parentElement
            ;(group?.children[(i + dir + SCARF_COLORS.length) % SCARF_COLORS.length] as HTMLElement)?.focus()
          }}
          tabIndex={selected === c ? 0 : -1}
        >
          {selected === c && <Check aria-hidden="true" />}
        </button>
      ))}
    </div>
  )

  const updatePlayer = (id: string, patch: Partial<LocalPlayer>) =>
    s.set(
      'localPlayers',
      s.localPlayers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    )

  const addPlayer = () => {
    if (s.localPlayers.length >= 4) return
    const used = new Set(s.localPlayers.map((p) => p.key))
    const key = ['A', 'L', 'Q', 'P', 'Z', 'M'].find((k) => !used.has(k)) ?? 'X'
    const scarf = SCARF_COLORS.find((c) => !s.localPlayers.some((p) => p.scarf === c)) ?? SCARF_COLORS[0]
    const n = s.localPlayers.length + 1
    s.set('localPlayers', [...s.localPlayers, { id: `p${Date.now()}`, name: `${s.language === 'id' ? 'Pemain' : 'Player'} ${n}`, scarf, key }])
  }

  return (
    <div className="settings container">
      <header className="settings-head">
        <h1>{t('settings.title')}</h1>
        <p>
          <Check aria-hidden="true" />
          {t('settings.lead')}
        </p>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.sections')}>
          <ul>
            {SECTIONS.map((id) => (
              <li key={id}>
                <a href={`#s-${id}`} aria-current={active === id ? 'true' : undefined}>
                  {t(`settings.${id}`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="settings-panels">
          <section id="s-sound" className="panel" aria-labelledby="h-sound">
            <h2 id="h-sound">{t('settings.sound')}</h2>
            <SwitchRow label={t('settings.mute')} hint={t('settings.muteHint')} checked={s.muted} onChange={(v) => s.set('muted', v)} />
            <SliderRow label={t('settings.master')} value={s.masterVolume} disabled={s.muted} onChange={(v) => s.set('masterVolume', v)} />
            <SliderRow label={t('settings.music')} value={s.musicVolume} disabled={s.muted} onChange={(v) => s.set('musicVolume', v)} />
            <SliderRow label={t('settings.effects')} value={s.effectsVolume} disabled={s.muted} onChange={(v) => s.set('effectsVolume', v)} />
            <SliderRow
              label={t('settings.voice')}
              hint={t('settings.voiceHint')}
              value={s.voiceVolume}
              disabled={s.muted}
              onChange={(v) => s.set('voiceVolume', v)}
            />
            <div className="panel-foot">
              <button type="button" className="btn btn-secondary" onClick={() => play('correct')} disabled={s.muted}>
                <Volume2 aria-hidden="true" />
                {t('settings.test')}
              </button>
            </div>
          </section>

          <section id="s-display" className="panel" aria-labelledby="h-display">
            <h2 id="h-display">{t('settings.display')}</h2>
            <Choice
              legend={t('settings.theme')}
              variant="cards"
              value={s.theme}
              onChange={(v) => s.set('theme', v)}
              options={[
                { value: 'deep', label: t('settings.themeDeep'), hint: t('settings.themeDeepHint'), icon: <span className="theme-dot" data-theme-dot="deep" /> },
                { value: 'ice', label: t('settings.themeIce'), hint: t('settings.themeIceHint'), icon: <span className="theme-dot" data-theme-dot="ice" /> },
                { value: 'system', label: t('settings.themeSystem'), hint: t('settings.themeSystemHint'), icon: <span className="theme-dot" data-theme-dot="system" /> },
              ]}
            />
            <Choice
              legend={t('settings.textSize')}
              value={s.textSize}
              onChange={(v) => s.set('textSize', v)}
              options={[
                { value: 'sm', label: t('settings.textSm') },
                { value: 'md', label: t('settings.textMd') },
                { value: 'lg', label: t('settings.textLg') },
              ]}
            />
            <Choice
              legend={t('settings.motion')}
              value={s.motion}
              onChange={(v) => s.set('motion', v)}
              options={[
                { value: 'system', label: t('settings.motionSystem') },
                { value: 'full', label: t('settings.motionFull') },
                { value: 'reduced', label: t('settings.motionReduced') },
              ]}
            />
            <SwitchRow label={t('settings.ocean')} hint={t('settings.oceanHint')} checked={s.ambientOcean} onChange={(v) => s.set('ambientOcean', v)} />
            <SwitchRow label={t('settings.contrast')} hint={t('settings.contrastHint')} checked={s.highContrast} onChange={(v) => s.set('highContrast', v)} />
          </section>

          <section id="s-gameplay" className="panel" aria-labelledby="h-gameplay">
            <h2 id="h-gameplay">{t('settings.gameplay')}</h2>
            <Choice
              legend={t('settings.defaultDepth')}
              hint={t('settings.defaultDepthHint')}
              variant="cards"
              value={s.defaultDepth}
              onChange={(v) => s.set('defaultDepth', v)}
              options={[
                { value: 'shallow', label: t('depth.shallow'), hint: t('settings.shallowHint') },
                { value: 'mid', label: t('depth.mid'), hint: t('settings.midHint') },
                { value: 'deep', label: t('depth.deep'), hint: t('settings.deepHint') },
              ]}
            />
            <SwitchRow label={t('settings.timer')} hint={t('settings.timerHint')} checked={s.showTimer} onChange={(v) => s.set('showTimer', v)} />
            <SwitchRow label={t('settings.countdown')} checked={s.countdown} onChange={(v) => s.set('countdown', v)} />
            <SwitchRow label={t('settings.hints')} checked={s.hints} onChange={(v) => s.set('hints', v)} />
            <SwitchRow label={t('settings.confirmQuit')} checked={s.confirmQuit} onChange={(v) => s.set('confirmQuit', v)} />
            <SwitchRow label={t('settings.colorAssist')} hint={t('settings.colorAssistHint')} checked={s.colorAssist} onChange={(v) => s.set('colorAssist', v)} />
            <SwitchRow label={t('settings.haptics')} hint={t('settings.hapticsHint')} checked={s.haptics} onChange={(v) => s.set('haptics', v)} />
          </section>

          <section id="s-players" className="panel" aria-labelledby="h-players">
            <h2 id="h-players">{t('settings.players')}</h2>
            <div className="field">
              <label htmlFor="player-name" className="ctl-label">
                {t('settings.yourName')}
              </label>
              <span className="ctl-hint" id="player-name-hint">
                {t('settings.yourNameHint')}
              </span>
              <div className="you-row">
                <LogoMark size={40} scarf={s.playerScarf} />
                <input
                  id="player-name"
                  className="input"
                  name="nickname"
                  autoComplete="nickname"
                  spellCheck={false}
                  maxLength={16}
                  placeholder={t('settings.namePlaceholder')}
                  aria-describedby="player-name-hint"
                  value={s.playerName}
                  onChange={(e) => s.set('playerName', e.target.value.replace(/[<>]/g, '').slice(0, 16))}
                />
              </div>
            </div>
            <div className="field">
              <span className="ctl-label" id="your-scarf">
                {t('settings.yourScarf')}
              </span>
              {scarfOptions(s.playerScarf, (c) => s.set('playerScarf', c), t('settings.yourScarf'))}
            </div>

            <div className="field">
              <h3 className="ctl-label">{t('settings.devicePlayers')}</h3>
              <span className="ctl-hint">{t('settings.devicePlayersHint')}</span>
              <ul className="device-players">
                {s.localPlayers.map((p, i) => (
                  <li key={p.id} className="device-player">
                    <LogoMark size={32} scarf={p.scarf} />
                    <input
                      className="input"
                      aria-label={t('settings.playerName', { n: i + 1 })}
                      name={`player-${i + 1}`}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={16}
                      value={p.name}
                      onChange={(e) => updatePlayer(p.id, { name: e.target.value.replace(/[<>]/g, '').slice(0, 16) })}
                    />
                    <KeyCapture player={p} players={s.localPlayers} onChange={(key) => updatePlayer(p.id, { key })} />
                    <div className="device-player-scarf">
                      {scarfOptions(p.scarf, (c) => updatePlayer(p.id, { scarf: c }), t('settings.scarf', { n: i + 1 }))}
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('settings.removePlayer', { name: p.name || t('settings.playerName', { n: i + 1 }) })}
                      disabled={s.localPlayers.length <= 2}
                      onClick={() => s.set('localPlayers', s.localPlayers.filter((x) => x.id !== p.id))}
                    >
                      <Minus aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="panel-foot">
                <button type="button" className="btn btn-secondary" onClick={addPlayer} disabled={s.localPlayers.length >= 4}>
                  <Plus aria-hidden="true" />
                  {t('settings.addPlayer')}
                </button>
                {s.localPlayers.length >= 4 && <span className="ctl-hint">{t('settings.maxPlayers')}</span>}
              </div>
            </div>
          </section>

          <section id="s-language" className="panel" aria-labelledby="h-language">
            <h2 id="h-language">{t('settings.language')}</h2>
            <Choice
              legend={t('settings.language')}
              hideLegend
              value={s.language}
              onChange={(v) => s.set('language', v)}
              options={[
                { value: 'en', label: 'English' },
                { value: 'id', label: 'Bahasa Indonesia' },
              ]}
            />
          </section>

          <section id="s-data" className="panel" aria-labelledby="h-data">
            <h2 id="h-data">{t('settings.data')}</h2>
            <div className="ctl-row">
              <div className="ctl-text">
                <span className="ctl-label">{t('settings.clearScores')}</span>
                <span className="ctl-hint">
                  {t('settings.clearScoresHint')} {t('settings.scoresSaved', { n: countBest(best) })}
                </span>
              </div>
              <button type="button" className="btn btn-danger" disabled={countBest(best) === 0} onClick={() => setConfirm('scores')}>
                {t('settings.clearScores')}
              </button>
            </div>
            <div className="ctl-row">
              <div className="ctl-text">
                <span className="ctl-label">{t('settings.resetSettings')}</span>
                <span className="ctl-hint">{t('settings.resetSettingsHint')}</span>
              </div>
              <button type="button" className="btn btn-danger" onClick={() => setConfirm('reset')}>
                {t('settings.resetSettings')}
              </button>
            </div>
            <p className="settings-notice" role="status" aria-live="polite">
              {notice}
            </p>
          </section>
        </div>
      </div>

      <Dialog
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        title={t('settings.resetConfirmTitle')}
        actions={
          <>
            <button type="button" className="btn btn-secondary" data-autofocus onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                s.reset()
                setConfirm(null)
                say(t('settings.resetDone'))
              }}
            >
              {t('settings.resetConfirm')}
            </button>
          </>
        }
      >
        {t('settings.resetConfirmBody')}
      </Dialog>

      <Dialog
        open={confirm === 'scores'}
        onClose={() => setConfirm(null)}
        title={t('settings.clearConfirmTitle')}
        actions={
          <>
            <button type="button" className="btn btn-secondary" data-autofocus onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                clearScores()
                setConfirm(null)
                say(t('settings.clearDone'))
              }}
            >
              {t('settings.clearConfirm')}
            </button>
          </>
        }
      >
        {t('settings.clearConfirmBody')}
      </Dialog>
    </div>
  )
}

/** Click, then press a letter or number to set a player's buzzer key */
function KeyCapture({ player, players, onChange }: { player: LocalPlayer; players: LocalPlayer[]; onChange: (key: string) => void }) {
  const t = useT()
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!listening) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' || e.key === 'Tab') {
        setListening(false)
        return
      }
      const key = e.key.length === 1 ? e.key.toUpperCase() : ''
      if (!/^[A-Z0-9]$/.test(key)) {
        setError(t('settings.keyInvalid'))
        return
      }
      const owner = players.find((p) => p.key === key && p.id !== player.id)
      if (owner) {
        setError(t('settings.keyTaken', { key, name: owner.name }))
        return
      }
      setError('')
      onChange(key)
      setListening(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [listening, players, player.id, onChange, t])

  return (
    <div className="key-capture">
      <button
        ref={ref}
        type="button"
        className="key-btn"
        data-listening={listening || undefined}
        aria-label={`${t('settings.buzzerKey')}: ${player.key}`}
        onClick={() => {
          setError('')
          setListening((l) => !l)
        }}
        onBlur={() => setListening(false)}
      >
        {listening ? <span className="key-wait">{t('settings.pressKey')}</span> : <Keycap>{player.key}</Keycap>}
      </button>
      {error && (
        <span className="key-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
