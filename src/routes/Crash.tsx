import { Pip } from '../components/Pip'
import { useT } from '../i18n'
import { usePageTitle } from '../hooks/usePageTitle'
import './Pending.css'

/** Shown in place of a page that broke, or whose code could not be downloaded */
export function Crash() {
  const t = useT()
  usePageTitle(t('crash.title'))
  return (
    <section className="pending-page container" aria-labelledby="crash-title">
      <div className="pending-card">
        <div className="pending-pip">
          <Pip pose="think" />
        </div>
        <div className="pending-copy" role="alert">
          <h1 id="crash-title">{t('crash.title')}</h1>
          <p>{t('crash.body')}</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {t('crash.reload')}
          </button>
          {/* A full page load, so nothing broken is carried along */}
          <a className="btn btn-quiet" href="/">
            {t('pending.back')}
          </a>
        </div>
      </div>
    </section>
  )
}
