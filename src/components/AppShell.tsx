import { ViewTransition, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Menu, X } from 'lucide-react'
import { useT } from '../i18n'
import { useApplyPreferences } from '../hooks/usePreferences'
import { useSettings } from '../store/settings'
import { OceanBackground } from './OceanBackground'
import { LogoMark } from './Logo'
import './AppShell.css'

export function AppShell() {
  useApplyPreferences()
  const t = useT()
  const { pathname, hash } = useLocation()
  const language = useSettings((s) => s.language)
  const setSetting = useSettings((s) => s.set)
  // The menu belongs to the page it was opened on, so navigating closes it
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null)
  const menuOpen = menuOpenOn === pathname
  const setMenuOpen = (open: boolean) => setMenuOpenOn(open ? pathname : null)
  const [nearSurface, setNearSurface] = useState(true)
  const overSky = pathname === '/' && nearSurface
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  // On the home page the bar sits on the sky until you dive below the waterline
  useEffect(() => {
    const check = () => setNearSurface(window.scrollY < window.innerHeight * 0.45)
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [])

  // New page starts at the surface, unless the link points at a section. This runs as the
  // new page commits: a page transition holds back ordinary effects until its animation
  // ends, which would slide the new page in still scrolled down, then jump it to the top
  const firstPath = useRef(true)
  useLayoutEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
    if (target) target.scrollIntoView()
    else window.scrollTo({ top: 0 })
    // After an in-app navigation, keyboard and screen reader focus moves to the new page
    if (firstPath.current) firstPath.current = false
    else document.getElementById('main')?.focus({ preventScroll: true })
  }, [pathname, hash])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpenOn(null)
        menuButtonRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const links = [
    { to: '/games', label: t('nav.games') },
    { to: '/rooms', label: t('nav.rooms') },
    { to: '/settings', label: t('nav.settings') },
  ]

  return (
    <>
      <a className="skip-link" href="#main">
        {t('meta.skip')}
      </a>
      <OceanBackground />

      <header className="topbar" data-over-sky={overSky || undefined} data-menu-open={menuOpen || undefined}>
        <div className="topbar-inner container">
          <Link to="/" className="brand" aria-label={t('nav.home')}>
            <LogoMark size={30} />
            <span className="brand-name" translate="no">Xentinel</span>
          </Link>

          <nav className="topnav" id="site-nav" aria-label={t('nav.main')}>
            <ul>
              {links.map((l) => (
                <li key={l.to}>
                  <NavLink to={l.to} className="topnav-link">
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="lang" role="group" aria-label={t('meta.language')}>
              {(['en', 'id'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  className="lang-option"
                  aria-pressed={language === code}
                  lang={code}
                  onClick={() => setSetting('language', code)}
                >
                  {code === 'en' ? 'EN' : 'ID'}
                  <span className="visually-hidden">{code === 'en' ? ' English' : ' Bahasa Indonesia'}</span>
                </button>
              ))}
            </div>
          </nav>

          <button
            ref={menuButtonRef}
            type="button"
            className="menu-toggle btn btn-quiet"
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            aria-label={menuOpen ? t('nav.close') : t('nav.menu')}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Keyed by path: moving between pages fades, while filter and setup changes on one page stay still */}
      <ViewTransition key={pathname} default="none" enter="page-enter" exit="page-exit">
        <main id="main" className="main" tabIndex={-1}>
          <Outlet />
        </main>
      </ViewTransition>

      <footer className="footer">
        <div className="container footer-inner">
          <Link to="/" className="brand brand-small" aria-label={t('nav.home')}>
            <LogoMark size={22} />
            <span className="brand-name" translate="no">Xentinel</span>
          </Link>
          <p>{t('footer.saved')}</p>
          <p className="footer-disclaimer">{t('footer.disclaimer')}</p>
        </div>
      </footer>
    </>
  )
}
