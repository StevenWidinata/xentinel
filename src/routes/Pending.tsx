import { Link } from 'react-router'
import { Pip, type PipPose } from '../components/Pip'
import { useT, type TKey } from '../i18n'
import { usePageTitle } from '../hooks/usePageTitle'
import './Pending.css'

interface PendingProps {
  title: TKey
  body: TKey
  pose?: PipPose
}

/** A calm placeholder for pages that arrive in later phases, and for 404 */
export function Pending({ title, body, pose = 'think' }: PendingProps) {
  const t = useT()
  usePageTitle(t(title))
  return (
    <section className="pending-page container" aria-labelledby="pending-title">
      <div className="pending-card">
        <div className="pending-pip">
          <Pip pose={pose} track />
          <svg className="pending-floe" viewBox="0 0 200 40" aria-hidden="true">
            <path d="M8 14 40 4h112l40 12-10 14H22Z" fill="var(--ice-hi)" />
            <path d="M22 30h160l-14 8H40Z" fill="var(--ice-low)" />
            <path d="M152 4l40 12-10 14-40-12Z" fill="var(--ice-mid)" />
          </svg>
        </div>
        <div className="pending-copy">
          <h1 id="pending-title">{t(title)}</h1>
          <p>{t(body)}</p>
          <Link className="btn btn-secondary" to="/">
            {t('pending.back')}
          </Link>
        </div>
      </div>
    </section>
  )
}
