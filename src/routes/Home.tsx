import { useCallback, useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { PipHost, type PipHostHandle } from '../components/PipHost'
import { HeroScene } from '../components/HeroScene'
import { Iceberg } from '../components/Iceberg'
import { useT } from '../i18n'
import { GAMES, GROUP_ORDER } from '../data/games'
import { GROUP_ICON, MODES, MODE_ICON } from '../lib/gameMeta'
import { usePageTitle } from '../hooks/usePageTitle'
import './Home.css'

/** A sine-like swell across 2880 units; the period divides 1440 so a -50% slide loops seamlessly */
function wave(length: number, amp: number, base: number, filled: boolean) {
  const half = length / 2
  let d = `M0 ${base} q${half / 2} ${-amp} ${half} 0`
  for (let x = half; x < 2880; x += half) d += ` t${half} 0`
  return filled ? `${d} V24 H0 Z` : d
}

export function Home() {
  const t = useT()
  usePageTitle(undefined)
  const heroRef = useRef<HTMLElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const host = useRef<PipHostHandle | null>(null)
  const onHostReady = useCallback((h: PipHostHandle) => {
    host.current = h
  }, [])

  // Pointer parallax: far floes drift one way, the berg the other, so the scene reads in depth
  useEffect(() => {
    const hero = heroRef.current
    if (!hero || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    let frame = 0
    let px = 0
    const update = () => {
      frame = 0
      hero.style.setProperty('--px', px.toFixed(3))
    }
    const onMove = (e: PointerEvent) => {
      px = (e.clientX / window.innerWidth) * 2 - 1
      if (!frame) frame = requestAnimationFrame(update)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <>
    {/* One entrance, in CSS: the berg surfaces, Pip lands on it, the words settle on the sky */}
    <section ref={heroRef} className="hero" aria-labelledby="hero-title">
      {/* The same scene in plain CSS: shown until the WebGL frame lands, and kept without WebGL */}
      <div className="hero-backdrop" aria-hidden="true">
        <div className="hero-sky" />
        <div ref={surfaceRef} className="hero-surface" />
        <div className="hero-sea" />
      </div>
      <HeroScene surfaceRef={surfaceRef} />

      <svg className="hero-far" viewBox="0 0 1440 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M60 40V30l18-6 26-2 10-8h40l12 9 30 3 10 4v10Z" />
        <path d="M520 40v-6l16-6h44l10 5 22 2 6 5Z" />
        <path d="M880 40V28l22-8 30-1 12-9h52l14 10 38 4 12 6v10Z" />
        <path d="M1300 40v-5l14-5h40l12 5 20 2v3Z" />
      </svg>

      <svg className="hero-waves" viewBox="0 0 2880 24" preserveAspectRatio="none" aria-hidden="true">
        <path className="wave-back" d={wave(480, 5, 10, true)} />
        <path className="wave-front" d={wave(360, 3.5, 13, true)} />
        <path className="wave-crest" d={wave(360, 3.5, 13, false)} />
      </svg>

      <div className="hero-berg">
        <Iceberg />
        <PipHost onReady={onHostReady} />
      </div>

      <div className="hero-copy-wrap container">
        <div className="hero-copy on-sky">
          <h1 id="hero-title">{t('home.title')}</h1>
          <p className="hero-lead">{t('home.lead')}</p>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/games" onPointerEnter={() => host.current?.remark('pip.hoverGames')}>
              {t('home.pickGame')}
            </Link>
            <Link className="btn btn-secondary" to="/rooms" onPointerEnter={() => host.current?.remark('pip.hoverRoom')}>
              {t('home.startRoom')}
            </Link>
          </div>
        </div>
      </div>
    </section>

    <section className="home-ways container" aria-labelledby="ways-title">
      <h2 id="ways-title">{t('home.waysTitle')}</h2>
      <p className="home-ways-lead">{t('home.waysLead')}</p>
      <ul className="home-ways-list">
        {MODES.map((m) => {
          const Icon = MODE_ICON[m]
          return (
            <li key={m}>
              <span className="home-ways-icon">
                <Icon aria-hidden="true" />
              </span>
              <div>
                <h3>{t(`modes.${m}`)}</h3>
                <p>{t(m === 'solo' ? 'home.soloBody' : m === 'device' ? 'home.deviceBody' : 'home.roomBody')}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>

    <section className="zones container" aria-labelledby="zones-title">
      <h2 id="zones-title">{t('home.zonesTitle')}</h2>
      <p className="zones-lead">{t('home.zonesLead')}</p>
      <ol className="strata">
        {GROUP_ORDER.map((g, i) => {
          const Icon = GROUP_ICON[g]
          const games = GAMES.filter((x) => x.group === g)
          return (
            <li key={g} style={{ '--layer': i } as React.CSSProperties}>
              <Link to={`/games?group=${g}`} className="stratum">
                <span className="stratum-name">
                  <Icon aria-hidden="true" />
                  {t(`groups.${g}`)}
                </span>
                <span className="stratum-count">{t('home.zoneCount', { n: games.length })}</span>
                <span className="stratum-blurb">{t(`groupBlurb.${g}`)}</span>
                <span className="stratum-games" translate="no">
                  {games.slice(0, 3).map((x) => x.name).join(', ')}
                </span>
                <ArrowRight className="stratum-arrow" aria-hidden="true" />
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
    </>
  )
}
