import { useRef } from 'react'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Pip } from '../components/Pip'
import { Iceberg } from '../components/Iceberg'
import { useT } from '../i18n'
import { useReducedMotion } from '../hooks/usePreferences'
import { GAMES, GROUP_ORDER } from '../data/games'
import { GROUP_ICON, MODES, MODE_ICON } from '../lib/gameMeta'
import './Home.css'

gsap.registerPlugin(useGSAP)

/** A sine-like swell across 2880 units; the period divides 1440 so a -50% slide loops seamlessly */
function wave(length: number, amp: number, base: number, filled: boolean) {
  const half = length / 2
  let d = `M0 ${base} q${half / 2} ${-amp} ${half} 0`
  for (let x = half; x < 2880; x += half) d += ` t${half} 0`
  return filled ? `${d} V24 H0 Z` : d
}

export function Home() {
  const t = useT()
  const scope = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()

  // One entrance: the berg surfaces, Pip lands on it, the words settle on the sky
  useGSAP(
    () => {
      if (reduced) return
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      tl.from('.hero-berg', { y: 40, opacity: 0, duration: 0.9 })
        .from('.hero-pip', { y: -60, opacity: 0, duration: 0.5, ease: 'power2.in' }, 0.35)
        .to('.hero-pip', { scaleY: 0.92, scaleX: 1.05, duration: 0.09, transformOrigin: '50% 100%' })
        .to('.hero-pip', { scaleY: 1, scaleX: 1, duration: 0.35, ease: 'back.out(3)' })
        .from('.hero-copy > *', { y: 12, opacity: 0, duration: 0.5, stagger: 0.06 }, 0.2)
    },
    { scope, dependencies: [reduced] },
  )

  return (
    <>
    <section ref={scope} className="hero" aria-labelledby="hero-title">
      <div className="hero-sky" aria-hidden="true">
        <svg className="hero-far" viewBox="0 0 1440 120" preserveAspectRatio="none">
          <path d="M0 120V92l60-6 40-22h120l30 26 90 4 30-14h70l40 18v22Z" />
          <path d="M760 120V96l40-18 70-4 30-20h90l40 26h80l26 16v24Z" />
          <path d="M1180 120v-18l50-22h110l40 20 60 4v16Z" />
        </svg>
      </div>

      <div className="hero-sea" aria-hidden="true" />
      <svg className="hero-waves" viewBox="0 0 2880 24" preserveAspectRatio="none" aria-hidden="true">
        <path className="wave-back" d={wave(480, 5, 10, true)} />
        <path className="wave-front" d={wave(360, 3.5, 13, true)} />
        <path className="wave-crest" d={wave(360, 3.5, 13, false)} />
      </svg>

      <div className="hero-berg">
        <Iceberg />
        <div className="hero-pip">
          <Pip track label={t('home.pipHello')} />
        </div>
      </div>

      <div className="hero-copy-wrap container">
        <div className="hero-copy on-sky">
          <h1 id="hero-title">{t('home.title')}</h1>
          <p className="hero-lead">{t('home.lead')}</p>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/games">
              {t('home.pickGame')}
            </Link>
            <Link className="btn btn-secondary" to="/rooms">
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
              <Link to={`/games?group=${g}`} className="stratum" aria-label={t('home.zoneSeeAll', { group: t(`groups.${g}`) })}>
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
